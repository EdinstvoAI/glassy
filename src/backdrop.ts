import { captured, capturedRegion, captureVersion, rectsOverlap, releaseCapture } from "./capture.js";
import { parseColor, prefersDark } from "./color.js";
import { type Box, type Fit, fitBox } from "./geometry.js";

export type GlassImage = HTMLImageElement | HTMLCanvasElement | HTMLVideoElement | ImageBitmap | OffscreenCanvas;
export type GlassSource = "auto" | string | GlassImage;

export interface Backdrop {
  kind: "canvas" | "image" | "video" | "capture" | "solid";
  image: GlassImage;
  width: number;
  height: number;
  map: Box;
  live: boolean;
  version?: number;
}

const viewport = (): Box => ({ x: 0, y: 0, w: innerWidth, h: innerHeight });
const MAX_BACKDROP_CACHE = 64;
const images = new Map<string, HTMLImageElement>();
const solids = new Map<string, HTMLCanvasElement>();
const imageVersions = new WeakMap<HTMLImageElement, number>();
let nextImageVersion = 1;
const mediaCleanups = new WeakMap<() => void, Map<EventTarget, () => void>>();
let solidDisposer: ((canvas: HTMLCanvasElement) => void) | null = null;
export function setBackdropCanvasDisposer(fn: ((canvas: HTMLCanvasElement) => void) | null) {
  solidDisposer = fn;
}

function bumpImageVersion(image: HTMLImageElement) {
  const next = nextImageVersion++;
  imageVersions.set(image, next);
  return next;
}

function watchMedia(image: GlassImage, onReady: () => void) {
  if (!(image instanceof HTMLImageElement) && !(image instanceof HTMLVideoElement)) return;
  let perTarget = mediaCleanups.get(onReady);
  if (!perTarget) {
    perTarget = new Map();
    mediaCleanups.set(onReady, perTarget);
  }
  if (perTarget.has(image)) return;
  // Detach stale listeners from previously discovered media elements to prevent listener accumulation
  for (const [prev, cleanup] of perTarget) {
    if (prev !== image) {
      cleanup();
      perTarget.delete(prev);
    }
  }
  if (image instanceof HTMLImageElement) {
    const onLoad = () => {
      bumpImageVersion(image);
      onReady();
    };
    image.addEventListener("load", onLoad);
    image.addEventListener("error", onReady);
    perTarget.set(image, () => {
      image.removeEventListener("load", onLoad);
      image.removeEventListener("error", onReady);
    });
  } else {
    const events = ["loadeddata", "play", "pause", "seeked", "ended"] as const;
    for (const type of events) image.addEventListener(type, onReady);
    perTarget.set(image, () => {
      for (const type of events) image.removeEventListener(type, onReady);
    });
  }
}

export function releaseBackdrop(onReady: () => void) {
  releaseCapture(onReady);
  const perTarget = mediaCleanups.get(onReady);
  if (!perTarget) return;
  for (const cleanup of perTarget.values()) cleanup();
  perTarget.clear();
  mediaCleanups.delete(onReady);
}

function naturalSize(image: GlassImage): [number, number] {
  if (image instanceof HTMLImageElement) return image.complete ? [image.naturalWidth, image.naturalHeight] : [0, 0];
  if (image instanceof HTMLVideoElement) return image.readyState >= 2 ? [image.videoWidth, image.videoHeight] : [0, 0];
  return [image.width, image.height];
}

function solid(color: string): Backdrop {
  let canvas = solids.get(color);
  if (canvas) {
    solids.delete(color);
    solids.set(color, canvas);
  } else {
    canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d")!;
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    solids.set(color, canvas);
    if (solids.size > MAX_BACKDROP_CACHE) {
      const oldestKey = solids.keys().next().value!;
      const evicted = solids.get(oldestKey);
      solids.delete(oldestKey);
      if (evicted) {
        solidDisposer?.(evicted);
        evicted.width = evicted.height = 0;
      }
    }
  }
  return { kind: "solid", image: canvas, width: 1, height: 1, map: viewport(), live: false };
}

function fromImage(image: GlassImage, onReady: () => void): Backdrop | null {
  watchMedia(image, onReady);
  const [width, height] = naturalSize(image);
  if (!width || !height) {
    if (image instanceof HTMLImageElement && image.complete && (image.currentSrc || image.src)) throw new Error("Backdrop image failed to load.");
    return null;
  }
  let map = viewport();
  if (image instanceof Element && image.isConnected) {
    const rect = image.getBoundingClientRect();
    const fit = getComputedStyle(image).objectFit as Fit;
    if (rect.width && rect.height) map = fitBox({ x: rect.left, y: rect.top, w: rect.width, h: rect.height }, width, height, image instanceof HTMLCanvasElement && fit === "fill" ? "fill" : fit);
  }
  const live = image instanceof HTMLVideoElement ? !image.paused : image instanceof HTMLCanvasElement || image instanceof OffscreenCanvas;
  const kind = image instanceof HTMLVideoElement ? "video" : image instanceof HTMLImageElement || (typeof ImageBitmap !== "undefined" && image instanceof ImageBitmap) ? "image" : "canvas";
  const version = image instanceof HTMLImageElement ? (imageVersions.get(image) ?? bumpImageVersion(image)) : undefined;
  return { kind, image, width, height, map, live, version };
}

function loadImage(url: string) {
  let image = images.get(url);
  if (image && image.complete && !image.naturalWidth) {
    images.delete(url);
    image = undefined;
  }
  if (image) {
    images.delete(url);
    images.set(url, image);
  } else {
    image = new Image();
    image.crossOrigin = "anonymous";
    image.src = url;
    images.set(url, image);
    if (images.size > MAX_BACKDROP_CACHE) images.delete(images.keys().next().value!);
  }
  return image;
}

function fromCapture(element: Element, content: boolean, onReady: () => void, retry: boolean): Backdrop | null {
  const canvas = captured(element, content, onReady, retry);
  if (!canvas) return null;
  const rect = element.getBoundingClientRect();
  return {
    kind: "capture",
    image: canvas,
    width: canvas.width,
    height: canvas.height,
    map: { x: rect.left, y: rect.top, w: rect.width, h: rect.height },
    live: false,
    version: captureVersion(canvas),
  };
}

function fromRegion(host: HTMLElement, rect: DOMRect, onReady: () => void): Backdrop | null {
  const margin = 48;
  const region: Box = {
    x: rect.left - margin,
    y: rect.top - margin,
    w: rect.width + margin * 2,
    h: rect.height + margin * 2,
  };
  const result = capturedRegion(host, region, onReady);
  if (!result) return null;
  return {
    kind: "capture",
    image: result.canvas,
    width: result.canvas.width,
    height: result.canvas.height,
    map: result.map,
    live: false,
    version: captureVersion(result.canvas),
  };
}

export function isSafeBackdropUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif|avif|bmp|x-icon|svg\+xml)[;,]/i.test(trimmed)) return true;
  if (/^blob:/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed, typeof location !== "undefined" ? location.href : "http://localhost/");
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function hasRichHtml(element: Element, host: HTMLElement, rect: DOMRect, style: CSSStyleDeclaration): boolean {
  if (
    parseFloat(style.borderTopWidth) > 0 ||
    parseFloat(style.borderRightWidth) > 0 ||
    parseFloat(style.borderBottomWidth) > 0 ||
    parseFloat(style.borderLeftWidth) > 0
  ) return true;
  const region: Box = { x: rect.left - 32, y: rect.top - 32, w: rect.width + 64, h: rect.height + 64 };
  for (const child of element.childNodes) {
    if (child.nodeType === Node.TEXT_NODE && child.textContent?.trim()) return true;
    if (child instanceof Element && child !== host && !host.contains(child) && !child.hasAttribute("data-engine")) {
      const r = child.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && rectsOverlap({ x: r.left, y: r.top, w: r.width, h: r.height }, region)) return true;
    }
  }
  return false;
}

function fromBackground(element: Element, onReady: () => void, retry: boolean, computed?: CSSStyleDeclaration): Backdrop | null | undefined {
  const style = computed ?? getComputedStyle(element);
  if (style.backgroundImage.includes("gradient(")) return fromCapture(element, false, onReady, retry);
  const url = /url\(["']?(.+?)["']?\)/.exec(style.backgroundImage)?.[1];
  if (url && isSafeBackdropUrl(url)) {
    const image = loadImage(url);
    const ready = fromImage(image, onReady);
    if (!ready) return null;
    const rect = element.getBoundingClientRect();
    const page = element === document.body || element === document.documentElement;
    const box = style.backgroundAttachment === "fixed" || page ? viewport() : { x: rect.left, y: rect.top, w: rect.width, h: rect.height };
    const fit: Fit = style.backgroundSize === "cover" ? "cover" : style.backgroundSize === "contain" ? "contain" : style.backgroundSize === "100% 100%" ? "fill" : "none";
    return { ...ready, map: fitBox(box, image.naturalWidth, image.naturalHeight, fit) };
  }
  if (parseColor(style.backgroundColor)[3] > 0.99) return solid(style.backgroundColor);
  return undefined;
}

function discover(host: HTMLElement, rect: DOMRect, onReady: () => void, retry: boolean): Backdrop | null {
  const x = Math.max(0, Math.min(innerWidth - 1, rect.left + rect.width / 2));
  const y = Math.max(0, Math.min(innerHeight - 1, rect.top + rect.height / 2));
  let stack = document.elementsFromPoint(x, y);
  const hostIndex = stack.indexOf(host);
  if (hostIndex >= 0) stack = stack.slice(hostIndex + 1);
  for (const element of stack) {
    if (element === host || host.contains(element) || element.hasAttribute("data-engine")) continue;
    if (element instanceof HTMLImageElement && element.complete && !element.naturalWidth) continue;
    if (element instanceof HTMLImageElement || element instanceof HTMLCanvasElement || element instanceof HTMLVideoElement) {
      const found = fromImage(element, onReady);
      if (found) return found;
      continue;
    }
    const style = getComputedStyle(element);
    if (hasRichHtml(element, host, rect, style)) {
      const found = fromRegion(host, rect, onReady);
      if (found) return found;
    }
    const found = fromBackground(element, onReady, retry, style);
    if (found !== undefined) return found;
  }
  return solid(prefersDark() ? "#000" : "#fff");
}

export function resolveBackdrop(host: HTMLElement, rect: DOMRect, source: GlassSource, onReady: () => void, retry = false): Backdrop | null {
  if (source === "auto") return discover(host, rect, onReady, retry);
  if (typeof source === "string") {
    let element: Element | null = null;
    try {
      element = document.querySelector(source);
    } catch {
      throw new Error("Invalid backdrop CSS selector.");
    }
    if (element instanceof HTMLImageElement || element instanceof HTMLCanvasElement || element instanceof HTMLVideoElement) return fromImage(element, onReady);
    if (!element) throw new Error("Backdrop selector did not match an element.");
    return /url\(/.test(getComputedStyle(element).backgroundImage) && !element.childElementCount ? (fromBackground(element, onReady, retry) ?? null) : fromCapture(element, true, onReady, retry);
  }
  return fromImage(source, onReady);
}
