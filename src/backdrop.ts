import { captured, capturedRegion, captureVersion, rectsOverlap } from "./capture.js";
import { parseColor, prefersDark } from "./color.js";
import { type Box, type Fit, fitBox } from "./geometry.js";

export type GlassImage = HTMLImageElement | HTMLCanvasElement | HTMLVideoElement | ImageBitmap | OffscreenCanvas;
export type GlassSource = "auto" | string | GlassImage;

export interface Backdrop {
  image: GlassImage;
  width: number;
  height: number;
  map: Box;
  live: boolean;
  version?: number;
}

const viewport = (): Box => ({ x: 0, y: 0, w: innerWidth, h: innerHeight });
const images = new Map<string, HTMLImageElement>();
const solids = new Map<string, HTMLCanvasElement>();

function naturalSize(image: GlassImage): [number, number] {
  if (image instanceof HTMLImageElement) return image.complete ? [image.naturalWidth, image.naturalHeight] : [0, 0];
  if (image instanceof HTMLVideoElement) return image.readyState >= 2 ? [image.videoWidth, image.videoHeight] : [0, 0];
  return [image.width, image.height];
}

function whenReady(image: GlassImage, onReady: () => void) {
  if (image instanceof HTMLImageElement) image.addEventListener("load", onReady, { once: true });
  if (image instanceof HTMLVideoElement) image.addEventListener("loadeddata", onReady, { once: true });
}

function solid(color: string): Backdrop {
  let canvas = solids.get(color);
  if (!canvas) {
    canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d")!;
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    solids.set(color, canvas);
  }
  return { image: canvas, width: 1, height: 1, map: viewport(), live: false };
}

function fromImage(image: GlassImage, onReady: () => void): Backdrop | null {
  const [width, height] = naturalSize(image);
  if (!width || !height) {
    whenReady(image, onReady);
    return null;
  }
  let map = viewport();
  if (image instanceof Element && image.isConnected) {
    const rect = image.getBoundingClientRect();
    const fit = getComputedStyle(image).objectFit as Fit;
    if (rect.width && rect.height) map = fitBox({ x: rect.left, y: rect.top, w: rect.width, h: rect.height }, width, height, image instanceof HTMLCanvasElement && fit === "fill" ? "fill" : fit);
  }
  const live = image instanceof HTMLVideoElement ? !image.paused : image instanceof HTMLCanvasElement || image instanceof OffscreenCanvas;
  return { image, width, height, map, live };
}

function loadImage(url: string, onReady: () => void) {
  let image = images.get(url);
  if (!image) {
    image = new Image();
    image.crossOrigin = "anonymous";
    image.src = url;
    images.set(url, image);
  }
  if (!image.complete) image.addEventListener("load", onReady, { once: true });
  return image;
}

function fromCapture(element: Element, content: boolean, onReady: () => void): Backdrop | null {
  const canvas = captured(element, content, onReady);
  if (!canvas) return null;
  const rect = element.getBoundingClientRect();
  return {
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
    image: result.canvas,
    width: result.canvas.width,
    height: result.canvas.height,
    map: result.map,
    live: false,
    version: captureVersion(result.canvas),
  };
}

function hasRichHtml(element: Element, host: HTMLElement, rect: DOMRect): boolean {
  const style = getComputedStyle(element);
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

function fromBackground(element: Element, onReady: () => void): Backdrop | null | undefined {
  const style = getComputedStyle(element);
  if (style.backgroundImage.includes("gradient(")) return fromCapture(element, false, onReady);
  const url = /url\(["']?(.+?)["']?\)/.exec(style.backgroundImage)?.[1];
  if (url) {
    const image = loadImage(url, onReady);
    if (!image.complete || !image.naturalWidth) return null;
    const rect = element.getBoundingClientRect();
    const page = element === document.body || element === document.documentElement;
    const box = style.backgroundAttachment === "fixed" || page ? viewport() : { x: rect.left, y: rect.top, w: rect.width, h: rect.height };
    const fit: Fit = style.backgroundSize === "cover" ? "cover" : style.backgroundSize === "contain" ? "contain" : style.backgroundSize === "100% 100%" ? "fill" : "none";
    return { image, width: image.naturalWidth, height: image.naturalHeight, map: fitBox(box, image.naturalWidth, image.naturalHeight, fit), live: false };
  }
  if (parseColor(style.backgroundColor)[3] > 0.99) return solid(style.backgroundColor);
  return undefined;
}

function discover(host: HTMLElement, rect: DOMRect, onReady: () => void): Backdrop | null {
  const x = Math.max(0, Math.min(innerWidth - 1, rect.left + rect.width / 2));
  const y = Math.max(0, Math.min(innerHeight - 1, rect.top + rect.height / 2));
  let stack = document.elementsFromPoint(x, y);
  const hostIndex = stack.indexOf(host);
  if (hostIndex >= 0) stack = stack.slice(hostIndex + 1);
  for (const element of stack) {
    if (element === host || host.contains(element) || element.hasAttribute("data-engine")) continue;
    if (element instanceof HTMLImageElement || element instanceof HTMLCanvasElement || element instanceof HTMLVideoElement) {
      const found = fromImage(element, onReady);
      if (found) return found;
      continue;
    }
    if (hasRichHtml(element, host, rect)) {
      const found = fromRegion(host, rect, onReady);
      if (found) return found;
    }
    const found = fromBackground(element, onReady);
    if (found !== undefined) return found;
  }
  return solid(prefersDark() ? "#000" : "#fff");
}

export function resolveBackdrop(host: HTMLElement, rect: DOMRect, source: GlassSource, onReady: () => void): Backdrop | null {
  if (source === "auto") return discover(host, rect, onReady);
  if (typeof source === "string") {
    const element = document.querySelector(source);
    if (element instanceof HTMLImageElement || element instanceof HTMLCanvasElement || element instanceof HTMLVideoElement) return fromImage(element, onReady);
    if (!element) return null;
    return /url\(/.test(getComputedStyle(element).backgroundImage) && !element.childElementCount ? (fromBackground(element, onReady) ?? null) : fromCapture(element, true, onReady);
  }
  return fromImage(source, onReady);
}
