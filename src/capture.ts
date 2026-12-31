import { parseColor } from "./color.js";
import { type Box, type Fit, fitBox } from "./geometry.js";

export interface ColorStop {
  color: string;
  offset: number | null;
}

export interface LinearGradientSpec {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  stops: { color: string; offset: number }[];
}

export interface RadialGradientSpec {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  stops: { color: string; offset: number }[];
}

export interface ConicGradientSpec {
  cx: number;
  cy: number;
  angle: number;
  stops: { color: string; offset: number }[];
}

export type Radii = readonly [number, number, number, number];

interface Shot {
  canvas: HTMLCanvasElement | null;
  failed: boolean;
  disposed?: boolean;
  waiting: Set<() => void>;
  watcher?: MutationObserver;
  resizer?: ResizeObserver;
  timer?: number;
  region?: Box;
  exclude?: Element;
  paintVersion: number;
  asyncNotify?: () => void;
}

let canvasDisposer: ((canvas: HTMLCanvasElement) => void) | null = null;
export function setCaptureCanvasDisposer(fn: ((canvas: HTMLCanvasElement) => void) | null) {
  canvasDisposer = fn;
}

interface ShotRef {
  map: WeakMap<Element, Shot>;
  key: Element;
  shot: Shot;
}

const shots = new WeakMap<Element, Shot>();
const regionShots = new WeakMap<Element, Shot>();
const listenerRefs = new WeakMap<() => void, Set<ShotRef>>();

function trackShot(onReady: () => void, map: WeakMap<Element, Shot>, key: Element, shot: Shot) {
  shot.waiting.add(onReady);
  let refs = listenerRefs.get(onReady);
  if (!refs) {
    refs = new Set();
    listenerRefs.set(onReady, refs);
  }
  for (const ref of refs) {
    if (ref.shot === shot) return;
  }
  refs.add({ map, key, shot });
}

export function releaseCapture(onReady: () => void) {
  const refs = listenerRefs.get(onReady);
  if (!refs) return;
  for (const { map, key, shot } of refs) {
    shot.waiting.delete(onReady);
    if (shot.waiting.size === 0) {
      shot.disposed = true;
      shot.watcher?.disconnect();
      shot.resizer?.disconnect();
      if (shot.timer !== undefined) clearTimeout(shot.timer);
      releaseCanvas(shot.canvas, shot.failed);
      shot.canvas = null;
      if (map.get(key) === shot) map.delete(key);
    }
  }
  refs.clear();
  listenerRefs.delete(onReady);
}
const canvasVersions = new WeakMap<HTMLCanvasElement, number>();
let nextCanvasVersion = 1;
const cleanImages = new WeakMap<HTMLImageElement, boolean>();

export function captureVersion(canvas: HTMLCanvasElement): number | undefined {
  return canvasVersions.get(canvas);
}
const corsImages = new Map<string, HTMLImageElement>();
const svgImages = new Map<string, HTMLImageElement>();
const canvasPool: HTMLCanvasElement[] = [];
const MAX_POOL = 12;

let probeCanvas: HTMLCanvasElement | null = null;
let probeCtx: CanvasRenderingContext2D | null = null;

const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "META", "LINK", "HEAD", "NOSCRIPT", "TEMPLATE", "TITLE", "BASE"]);

export const isGlassNode = (node: Node | null) =>
  (node instanceof Element ? node : node?.parentElement)?.closest("[data-engine]") != null;

export function rectsOverlap(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export function splitTopLevel(input: string, separator = ","): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = "";
  let start = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      if (ch === quote && input[i - 1] !== "\\") quote = "";
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "(") {
      depth++;
    } else if (ch === ")") {
      depth = Math.max(0, depth - 1);
    } else if (ch === separator && depth === 0) {
      const part = input.slice(start, i).trim();
      if (part) parts.push(part);
      start = i + 1;
    }
  }
  const tail = input.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

export function parseAngleDeg(token: string): number | null {
  const match = /^(-?(?:\d*\.\d+|\d+\.?))(deg|rad|grad|turn)$/i.exec(token.trim());
  if (!match) return null;
  const value = parseFloat(match[1]);
  const unit = match[2].toLowerCase();
  if (unit === "deg") return value;
  if (unit === "rad") return (value * 180) / Math.PI;
  if (unit === "grad") return value * 0.9;
  if (unit === "turn") return value * 360;
  return null;
}

function parseDirectionDeg(token: string): number | null {
  const lower = token.trim().toLowerCase().replace(/\s+/g, " ");
  if (!lower.startsWith("to ")) return null;
  const words = lower.slice(3).split(" ");
  let x = 0;
  let y = 0;
  for (const w of words) {
    if (w === "right") x = 1;
    else if (w === "left") x = -1;
    else if (w === "top") y = -1;
    else if (w === "bottom") y = 1;
    else return null;
  }
  if (x === 0 && y === 0) return null;
  // CSS angle: 0deg is up (0, -1), 90deg is right (1, 0), 180deg is down (0, 1)
  return ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360;
}

function parseLengthFraction(token: string, total: number): number | null {
  const trimmed = token.trim();
  if (trimmed.endsWith("%")) {
    const v = parseFloat(trimmed);
    return Number.isFinite(v) ? v / 100 : null;
  }
  if (trimmed.endsWith("px")) {
    const v = parseFloat(trimmed);
    return Number.isFinite(v) && total > 0 ? v / total : null;
  }
  if (trimmed === "0") return 0;
  return null;
}

export function parseColorStops(tokens: string[], lineLength: number): { color: string; offset: number }[] {
  const raw: ColorStop[] = [];
  for (const token of tokens) {
    const parts = splitTopLevel(token.trim(), " ");
    if (!parts.length) continue;
    // Color is first token (e.g. #f00, rgb(...), hsl(...), red); optional 1 or 2 stop positions follow.
    const color = parts[0];
    if (parts.length === 1) {
      raw.push({ color, offset: null });
    } else {
      let pushed = false;
      for (let i = 1; i < parts.length; i++) {
        const frac = parseLengthFraction(parts[i], lineLength);
        if (frac !== null) {
          raw.push({ color, offset: frac });
          pushed = true;
        }
      }
      if (!pushed) raw.push({ color, offset: null });
    }
  }
  if (!raw.length) return [];
  if (raw.length === 1) return [{ color: raw[0].color, offset: raw[0].offset ?? 0 }];
  if (raw[0].offset === null) raw[0].offset = 0;
  if (raw[raw.length - 1].offset === null) raw[raw.length - 1].offset = 1;

  // Enforce non-decreasing offsets & fill nulls linearly
  let maxSoFar = raw[0].offset!;
  for (let i = 1; i < raw.length; i++) {
    if (raw[i].offset !== null) {
      if (raw[i].offset! < maxSoFar) raw[i].offset = maxSoFar;
      else maxSoFar = raw[i].offset!;
    }
  }
  let i = 0;
  while (i < raw.length) {
    if (raw[i].offset !== null) {
      i++;
      continue;
    }
    const start = i - 1;
    let end = i + 1;
    while (end < raw.length && raw[end].offset === null) end++;
    const a = raw[start].offset!;
    const b = raw[end].offset!;
    const span = end - start;
    for (let k = 1; k < span; k++) {
      raw[start + k].offset = a + ((b - a) * k) / span;
    }
    i = end + 1;
  }
  return raw.map((s) => ({ color: s.color, offset: Math.max(0, Math.min(1, s.offset ?? 0)) }));
}

export function parseLinearGradient(
  fn: string,
  x: number,
  y: number,
  w: number,
  h: number,
): LinearGradientSpec | null {
  const match = /^(?:repeating-)?linear-gradient\((.*)\)$/i.exec(fn.trim());
  if (!match) return null;
  const args = splitTopLevel(match[1]);
  if (args.length < 2) return null;

  let angleDeg = 180;
  let stopStart = 0;
  const parsedAngle = parseAngleDeg(args[0]);
  if (parsedAngle !== null) {
    angleDeg = parsedAngle;
    stopStart = 1;
  } else {
    const dir = parseDirectionDeg(args[0]);
    if (dir !== null) {
      angleDeg = dir;
      stopStart = 1;
    }
  }

  const rad = (angleDeg * Math.PI) / 180;
  const dx = Math.sin(rad);
  const dy = -Math.cos(rad);
  const halfLen = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const stops = parseColorStops(args.slice(stopStart), halfLen * 2);
  if (stops.length < 2) return null;

  return {
    x0: cx - dx * halfLen,
    y0: cy - dy * halfLen,
    x1: cx + dx * halfLen,
    y1: cy + dy * halfLen,
    stops,
  };
}

function parsePosition(tokens: string[], x: number, y: number, w: number, h: number): [number, number] {
  let px = 0.5;
  let py = 0.5;
  const keywordX: Record<string, number> = { left: 0, center: 0.5, right: 1 };
  const keywordY: Record<string, number> = { top: 0, center: 0.5, bottom: 1 };
  if (tokens.length === 1) {
    const t = tokens[0].toLowerCase();
    if (t in keywordX) px = keywordX[t];
    else if (t in keywordY) py = keywordY[t];
    else {
      const f = parseLengthFraction(t, w);
      if (f !== null) px = f;
    }
  } else if (tokens.length >= 2) {
    const a = tokens[0].toLowerCase();
    const b = tokens[1].toLowerCase();
    if (a in keywordY && b in keywordX) {
      py = keywordY[a];
      px = keywordX[b];
    } else {
      px = a in keywordX ? keywordX[a] : (parseLengthFraction(a, w) ?? 0.5);
      py = b in keywordY ? keywordY[b] : (parseLengthFraction(b, h) ?? 0.5);
    }
  }
  return [x + px * w, y + py * h];
}

export function parseRadialGradient(
  fn: string,
  x: number,
  y: number,
  w: number,
  h: number,
): RadialGradientSpec | null {
  const match = /^(?:repeating-)?radial-gradient\((.*)\)$/i.exec(fn.trim());
  if (!match) return null;
  const args = splitTopLevel(match[1]);
  if (args.length < 2) return null;

  let stopStart = 0;
  let isCircle = false;
  let extent = "farthest-corner";
  let cx = x + w / 2;
  let cy = y + h / 2;

  const first = args[0].toLowerCase();
  const hasDescriptor =
    /\b(circle|ellipse|closest-side|farthest-side|closest-corner|farthest-corner|at)\b/.test(first);
  if (hasDescriptor) {
    stopStart = 1;
    if (/\bcircle\b/.test(first)) isCircle = true;
    const extMatch = /\b(closest-side|farthest-side|closest-corner|farthest-corner)\b/.exec(first);
    if (extMatch) extent = extMatch[1];
    const atIndex = first.indexOf(" at ");
    if (atIndex >= 0) {
      const posTokens = first.slice(atIndex + 4).trim().split(/\s+/);
      [cx, cy] = parsePosition(posTokens, x, y, w, h);
    }
  }

  const dxLeft = Math.abs(cx - x);
  const dxRight = Math.abs(x + w - cx);
  const dyTop = Math.abs(cy - y);
  const dyBottom = Math.abs(y + h - cy);
  const nearX = Math.min(dxLeft, dxRight);
  const farX = Math.max(dxLeft, dxRight);
  const nearY = Math.min(dyTop, dyBottom);
  const farY = Math.max(dyTop, dyBottom);

  let rx: number;
  let ry: number;
  if (isCircle) {
    const r =
      extent === "closest-side"
        ? Math.min(nearX, nearY)
        : extent === "farthest-side"
          ? Math.max(farX, farY)
          : extent === "closest-corner"
            ? Math.hypot(nearX, nearY)
            : Math.hypot(farX, farY);
    rx = ry = Math.max(r, 0.5);
  } else {
    if (extent === "closest-side") {
      rx = nearX;
      ry = nearY;
    } else if (extent === "farthest-side") {
      rx = farX;
      ry = farY;
    } else if (extent === "closest-corner") {
      rx = nearX * Math.SQRT2;
      ry = nearY * Math.SQRT2;
    } else {
      rx = farX * Math.SQRT2;
      ry = farY * Math.SQRT2;
    }
    rx = Math.max(rx, 0.5);
    ry = Math.max(ry, 0.5);
  }

  const stops = parseColorStops(args.slice(stopStart), Math.max(rx, ry));
  if (stops.length < 2) return null;
  return { cx, cy, rx, ry, stops };
}

export function parseConicGradient(
  fn: string,
  x: number,
  y: number,
  w: number,
  h: number,
): ConicGradientSpec | null {
  const match = /^(?:repeating-)?conic-gradient\((.*)\)$/i.exec(fn.trim());
  if (!match) return null;
  const args = splitTopLevel(match[1]);
  if (args.length < 2) return null;

  let stopStart = 0;
  let angleDeg = 0;
  let cx = x + w / 2;
  let cy = y + h / 2;
  const first = args[0].trim();
  if (/^(from\s+|at\s+)/i.test(first)) {
    stopStart = 1;
    const fromMatch = /from\s+([^\s]+)/i.exec(first);
    if (fromMatch) angleDeg = parseAngleDeg(fromMatch[1]) ?? 0;
    const atMatch = /\bat\s+(.+)$/i.exec(first);
    if (atMatch) [cx, cy] = parsePosition(atMatch[1].trim().split(/\s+/), x, y, w, h);
  }
  const stops = parseColorStops(args.slice(stopStart), 360);
  if (stops.length < 2) return null;
  return { cx, cy, angle: ((angleDeg - 90) * Math.PI) / 180, stops };
}

export function resolveRadii(
  raw: readonly [string, string, string, string],
  w: number,
  h: number,
): Radii {
  const side = Math.min(w, h);
  const parse = (v: string) => {
    const token = v.trim().split(/\s+/)[0] ?? "0";
    const num = parseFloat(token) || 0;
    return token.endsWith("%") ? (num / 100) * side : num;
  };
  let [tl, tr, br, bl] = raw.map(parse) as [number, number, number, number];
  const scale = Math.min(
    1,
    tl + tr > 0 ? w / (tl + tr) : 1,
    bl + br > 0 ? w / (bl + br) : 1,
    tl + bl > 0 ? h / (tl + bl) : 1,
    tr + br > 0 ? h / (tr + br) : 1,
  );
  tl = Math.max(0, tl * scale);
  tr = Math.max(0, tr * scale);
  br = Math.max(0, br * scale);
  bl = Math.max(0, bl * scale);
  return [tl, tr, br, bl];
}

function traceRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: Radii) {
  const [tl, tr, br, bl] = r;
  ctx.beginPath();
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  if (tr > 0) ctx.arcTo(x + w, y, x + w, y + tr, tr);
  ctx.lineTo(x + w, y + h - br);
  if (br > 0) ctx.arcTo(x + w, y + h, x + w - br, y + h, br);
  ctx.lineTo(x + bl, y + h);
  if (bl > 0) ctx.arcTo(x, y + h, x, y + h - bl, bl);
  ctx.lineTo(x, y + tl);
  if (tl > 0) ctx.arcTo(x, y, x + tl, y, tl);
  ctx.closePath();
}

function acquireCanvas(width: number, height: number): HTMLCanvasElement {
  for (let i = canvasPool.length - 1; i >= 0; i--) {
    const canvas = canvasPool[i];
    if (canvas.width === width && canvas.height === height) {
      canvasPool.splice(i, 1);
      return canvas;
    }
  }
  const canvas = canvasPool.pop() ?? document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function releaseCanvas(canvas: HTMLCanvasElement | null, tainted = false) {
  if (!canvas) return;
  if (tainted) {
    canvasDisposer?.(canvas);
    canvas.width = canvas.height = 0;
    return;
  }
  if (canvasPool.length >= MAX_POOL) {
    const evicted = canvasPool.shift();
    if (evicted) {
      canvasDisposer?.(evicted);
      evicted.width = evicted.height = 0;
    }
  }
  canvasPool.push(canvas);
}

function isImageClean(image: HTMLImageElement): boolean {
  const known = cleanImages.get(image);
  if (known !== undefined) return known;
  if (!image.complete || !image.naturalWidth) return false;
  try {
    probeCanvas ??= document.createElement("canvas");
    probeCanvas.width = probeCanvas.height = 1;
    probeCtx ??= probeCanvas.getContext("2d", { willReadFrequently: true });
    if (!probeCtx) return false;
    probeCtx.clearRect(0, 0, 1, 1);
    probeCtx.drawImage(image, 0, 0, 1, 1);
    probeCtx.getImageData(0, 0, 1, 1);
    cleanImages.set(image, true);
    return true;
  } catch {
    // Discard tainted probeCanvas immediately so subsequent clean images are not poisoned
    probeCanvas = null;
    probeCtx = null;
    cleanImages.set(image, false);
    return false;
  }
}

function loadCorsImage(url: string, onLoad: () => void): HTMLImageElement | null {
  let img = corsImages.get(url);
  if (!img) {
    img = new Image();
    img.crossOrigin = "anonymous";
    img.src = url;
    corsImages.set(url, img);
    if (corsImages.size > 64) corsImages.delete(corsImages.keys().next().value!);
  }
  if (!img.complete) {
    img.addEventListener("load", onLoad, { once: true });
    return null;
  }
  if (!img.naturalWidth) return null;
  return isImageClean(img) ? img : null;
}

export function isSafeImageUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl, location.href);
    if (parsed.protocol === "http:" || parsed.protocol === "https:" || parsed.protocol === "blob:") return parsed.href;
    if (parsed.protocol === "data:" && /^data:image\/(png|jpe?g|webp|avif|gif|bmp|svg\+xml)[;,]/i.test(parsed.href)) return parsed.href;
    return null;
  } catch {
    return null;
  }
}

function loadInlineSvg(svg: SVGSVGElement, onLoad: () => void): HTMLImageElement | null {
  const rect = svg.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  for (const bad of clone.querySelectorAll("script, foreignObject")) bad.remove();
  const stripDangerousAttrs = (node: Element) => {
    for (const attr of [...node.attributes]) {
      if (/^on/i.test(attr.name) || (/^(href|xlink:href)$/i.test(attr.name) && /^\s*javascript:/i.test(attr.value))) {
        node.removeAttribute(attr.name);
      }
    }
  };
  stripDangerousAttrs(clone);
  for (const node of clone.querySelectorAll("*")) stripDangerousAttrs(node);
  if (!clone.getAttribute("xmlns")) clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  if (!clone.getAttribute("width")) clone.setAttribute("width", String(rect.width));
  if (!clone.getAttribute("height")) clone.setAttribute("height", String(rect.height));
  const xml = new XMLSerializer().serializeToString(clone);
  if (xml.length > 256 * 1024) return null;
  let img = svgImages.get(xml);
  if (!img) {
    img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
    svgImages.set(xml, img);
    if (svgImages.size > 64) svgImages.delete(svgImages.keys().next().value!);
  }
  if (!img.complete) {
    img.addEventListener("load", onLoad, { once: true });
    return null;
  }
  if (!img.naturalWidth) return null;
  return isImageClean(img) ? img : null;
}

function applyClipPath(ctx: CanvasRenderingContext2D, clipPath: string, x: number, y: number, w: number, h: number) {
  if (!clipPath || clipPath === "none") return;
  const insetMatch = /^inset\(([^)]+)\)/i.exec(clipPath);
  if (insetMatch) {
    const [valsPart] = insetMatch[1].split(/\s+round\s+/i);
    const nums = valsPart.trim().split(/\s+/).map((t, idx) => {
      const ref = idx % 2 === 0 ? h : w;
      return (parseLengthFraction(t, ref) ?? 0) * ref;
    });
    const [t, r, b, l] =
      nums.length === 1
        ? [nums[0], nums[0], nums[0], nums[0]]
        : nums.length === 2
          ? [nums[0], nums[1], nums[0], nums[1]]
          : nums.length === 3
            ? [nums[0], nums[1], nums[2], nums[1]]
            : [nums[0] ?? 0, nums[1] ?? 0, nums[2] ?? 0, nums[3] ?? 0];
    ctx.beginPath();
    ctx.rect(x + l, y + t, Math.max(0, w - l - r), Math.max(0, h - t - b));
    ctx.clip();
    return;
  }
  const circleMatch = /^circle\(([^)]+)\)/i.exec(clipPath);
  if (circleMatch) {
    const parts = circleMatch[1].split(/\s+at\s+/i);
    const radiusToken = parts[0].trim();
    const [cx, cy] = parts[1] ? parsePosition(parts[1].trim().split(/\s+/), x, y, w, h) : [x + w / 2, y + h / 2];
    const diag = Math.hypot(w, h) / Math.SQRT2;
    const radius =
      radiusToken === "closest-side"
        ? Math.min(cx - x, x + w - cx, cy - y, y + h - cy)
        : radiusToken === "farthest-side"
          ? Math.max(cx - x, x + w - cx, cy - y, y + h - cy)
          : (parseLengthFraction(radiusToken, diag) ?? 0.5) * diag;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(0, radius), 0, Math.PI * 2);
    ctx.clip();
    return;
  }
  const polyMatch = /^polygon\(([^)]+)\)/i.exec(clipPath);
  if (polyMatch) {
    const pts = splitTopLevel(polyMatch[1]);
    if (pts.length < 3) return;
    ctx.beginPath();
    pts.forEach((pt, idx) => {
      const [pxToken, pyToken] = pt.trim().split(/\s+/);
      const px = x + (parseLengthFraction(pxToken ?? "0", w) ?? 0) * w;
      const py = y + (parseLengthFraction(pyToken ?? "0", h) ?? 0) * h;
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.clip();
  }
}

function paintBackgroundImageLayer(
  ctx: CanvasRenderingContext2D,
  layer: string,
  x: number,
  y: number,
  w: number,
  h: number,
  bgSize: string,
  onAsyncReady: () => void,
) {
  const trimmed = layer.trim();
  if (!trimmed || trimmed === "none") return;

  if (/gradient\(/i.test(trimmed)) {
    const linear = parseLinearGradient(trimmed, x, y, w, h);
    if (linear) {
      const grad = ctx.createLinearGradient(linear.x0, linear.y0, linear.x1, linear.y1);
      for (const s of linear.stops) grad.addColorStop(s.offset, s.color);
      ctx.fillStyle = grad;
      ctx.fill();
      return;
    }
    const radial = parseRadialGradient(trimmed, x, y, w, h);
    if (radial) {
      ctx.save();
      ctx.translate(radial.cx, radial.cy);
      ctx.scale(1, radial.ry / radial.rx);
      const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, radial.rx);
      for (const s of radial.stops) grad.addColorStop(s.offset, s.color);
      ctx.fillStyle = grad;
      ctx.fillRect((x - radial.cx), (y - radial.cy) * (radial.rx / radial.ry), w, h * (radial.rx / radial.ry));
      ctx.restore();
      return;
    }
    const conic = parseConicGradient(trimmed, x, y, w, h);
    if (conic && typeof ctx.createConicGradient === "function") {
      const grad = ctx.createConicGradient(conic.angle, conic.cx, conic.cy);
      for (const s of conic.stops) grad.addColorStop(s.offset, s.color);
      ctx.fillStyle = grad;
      ctx.fill();
      return;
    }
    return;
  }

  const urlMatch = /url\(["']?(.+?)["']?\)/i.exec(trimmed);
  if (urlMatch) {
    const safeUrl = isSafeImageUrl(urlMatch[1]);
    if (!safeUrl) return;
    const img = loadCorsImage(safeUrl, onAsyncReady);
    if (!img) return;
    const fit: Fit = bgSize === "cover" ? "cover" : bgSize === "contain" ? "contain" : bgSize === "100% 100%" ? "fill" : "cover";
    const dest = fitBox({ x, y, w, h }, img.naturalWidth, img.naturalHeight, fit);
    ctx.drawImage(img, dest.x, dest.y, dest.w, dest.h);
  }
}

function paintBorders(
  ctx: CanvasRenderingContext2D,
  style: CSSStyleDeclaration,
  x: number,
  y: number,
  w: number,
  h: number,
  radii: Radii,
) {
  const topW = parseFloat(style.borderTopWidth) || 0;
  const rightW = parseFloat(style.borderRightWidth) || 0;
  const bottomW = parseFloat(style.borderBottomWidth) || 0;
  const leftW = parseFloat(style.borderLeftWidth) || 0;
  if (!topW && !rightW && !bottomW && !leftW) return;

  const uniform =
    topW === rightW &&
    topW === bottomW &&
    topW === leftW &&
    style.borderTopStyle !== "none" &&
    style.borderTopColor === style.borderRightColor &&
    style.borderTopColor === style.borderBottomColor &&
    style.borderTopColor === style.borderLeftColor;

  if (uniform) {
    if (parseColor(style.borderTopColor)[3] <= 0.001) return;
    const half = topW / 2;
    const insetRadii: Radii = [
      Math.max(0, radii[0] - half),
      Math.max(0, radii[1] - half),
      Math.max(0, radii[2] - half),
      Math.max(0, radii[3] - half),
    ];
    ctx.save();
    traceRoundedRect(ctx, x + half, y + half, Math.max(0, w - topW), Math.max(0, h - topW), insetRadii);
    ctx.strokeStyle = style.borderTopColor;
    ctx.lineWidth = topW;
    ctx.stroke();
    ctx.restore();
    return;
  }

  const sides: readonly [number, string, string, number, number, number, number][] = [
    [topW, style.borderTopStyle, style.borderTopColor, x, y + topW / 2, x + w, y + topW / 2],
    [rightW, style.borderRightStyle, style.borderRightColor, x + w - rightW / 2, y, x + w - rightW / 2, y + h],
    [bottomW, style.borderBottomStyle, style.borderBottomColor, x, y + h - bottomW / 2, x + w, y + h - bottomW / 2],
    [leftW, style.borderLeftStyle, style.borderLeftColor, x + leftW / 2, y, x + leftW / 2, y + h],
  ];
  for (const [bw, bs, bc, x1, y1, x2, y2] of sides) {
    if (!bw || bs === "none" || parseColor(bc)[3] <= 0.001) continue;
    ctx.save();
    ctx.strokeStyle = bc;
    ctx.lineWidth = bw;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  }
}

function applyTextTransform(text: string, transform: string): string {
  if (transform === "uppercase") return text.toUpperCase();
  if (transform === "lowercase") return text.toLowerCase();
  if (transform === "capitalize") return text.replace(/\b\w/g, (c) => c.toUpperCase());
  return text;
}

function paintTextNode(
  ctx: CanvasRenderingContext2D,
  node: Text,
  style: CSSStyleDeclaration,
  region: Box,
) {
  const raw = node.data;
  if (!raw || !raw.trim()) return;
  const color = style.color;
  if (parseColor(color)[3] <= 0.001) return;

  const range = document.createRange();
  range.selectNodeContents(node);
  const fullRect = range.getBoundingClientRect();
  if (!fullRect.width || !fullRect.height) return;
  if (!rectsOverlap({ x: fullRect.left, y: fullRect.top, w: fullRect.width, h: fullRect.height }, region)) return;

  ctx.save();
  ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  ctx.fillStyle = color;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  if (style.letterSpacing && style.letterSpacing !== "normal" && "letterSpacing" in ctx) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = style.letterSpacing;
  }

  const clientRects = range.getClientRects();
  if (clientRects.length <= 1) {
    const r = clientRects[0] ?? fullRect;
    const text = applyTextTransform(raw.replace(/\s+/g, " ").trim(), style.textTransform);
    if (text) {
      ctx.fillText(text, r.left - region.x, r.top - region.y + r.height / 2);
      paintTextDecoration(ctx, style, r.left - region.x, r.top - region.y, r.width, r.height);
    }
    ctx.restore();
    return;
  }

  // Multi-line text: step by words so each wrapped line lands at its exact browser rect
  const wordRegex = /\S+/g;
  let match: RegExpExecArray | null;
  let lineText = "";
  let lineLeft = 0;
  let lineTop = 0;
  let lineHeight = 0;
  let lineRight = 0;

  const flush = () => {
    if (!lineText) return;
    ctx.fillText(applyTextTransform(lineText, style.textTransform), lineLeft - region.x, lineTop - region.y + lineHeight / 2);
    paintTextDecoration(ctx, style, lineLeft - region.x, lineTop - region.y, lineRight - lineLeft, lineHeight);
    lineText = "";
  };

  while ((match = wordRegex.exec(raw)) !== null) {
    range.setStart(node, match.index);
    range.setEnd(node, match.index + match[0].length);
    const wr = range.getBoundingClientRect();
    if (!wr.width || !wr.height) continue;
    if (lineText && Math.abs(wr.top - lineTop) > Math.max(2, lineHeight * 0.4)) flush();
    if (!lineText) {
      lineText = match[0];
      lineLeft = wr.left;
      lineTop = wr.top;
      lineHeight = wr.height;
      lineRight = wr.right;
    } else {
      lineText += " " + match[0];
      lineRight = Math.max(lineRight, wr.right);
    }
  }
  flush();
  ctx.restore();
}

function paintTextDecoration(
  ctx: CanvasRenderingContext2D,
  style: CSSStyleDeclaration,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const line = style.textDecorationLine;
  if (!line || line === "none") return;
  ctx.save();
  ctx.strokeStyle = style.textDecorationColor || style.color;
  ctx.lineWidth = Math.max(1, (parseFloat(style.fontSize) || 16) / 14);
  if (line.includes("underline")) {
    ctx.beginPath();
    ctx.moveTo(x, y + h - 1);
    ctx.lineTo(x + w, y + h - 1);
    ctx.stroke();
  }
  if (line.includes("line-through")) {
    ctx.beginPath();
    ctx.moveTo(x, y + h * 0.52);
    ctx.lineTo(x + w, y + h * 0.52);
    ctx.stroke();
  }
  ctx.restore();
}

function paintOrder(style: CSSStyleDeclaration): number {
  const pos = style.position;
  if (pos === "static") return 0;
  const z = parseInt(style.zIndex, 10);
  if (Number.isNaN(z)) return 0.5;
  return z < 0 ? z : z + 1;
}

function isAboveExclude(element: Element, exclude?: Element): boolean {
  if (!exclude || element === exclude) return false;
  const elStyle = getComputedStyle(element);
  const exStyle = getComputedStyle(exclude);
  const elZ = elStyle.position !== "static" ? parseInt(elStyle.zIndex, 10) || 0 : 0;
  const exZ = exStyle.position !== "static" ? parseInt(exStyle.zIndex, 10) || 0 : 0;
  if (elZ !== exZ) return elZ > exZ;
  return Boolean(exclude.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING);
}

interface PaintContext {
  ctx: CanvasRenderingContext2D;
  region: Box;
  content: boolean;
  exclude?: Element;
  root: Element;
  onAsyncReady: () => void;
}

function paintElement(element: Element, pc: PaintContext, isRoot: boolean) {
  if (!isRoot) {
    if (SKIP_TAGS.has(element.tagName)) return;
    if (element === pc.exclude || element.hasAttribute("data-engine")) return;
    if (pc.exclude && pc.root === document.body && isAboveExclude(element, pc.exclude)) return;
  }

  const style = getComputedStyle(element);
  if (style.display === "none" || style.visibility === "hidden") return;
  const opacity = parseFloat(style.opacity);
  if (opacity <= 0) return;

  const rect = element.getBoundingClientRect();
  const box: Box = { x: rect.left, y: rect.top, w: rect.width, h: rect.height };
  const clipsOverflow = style.overflowX !== "visible" || style.overflowY !== "visible";
  const overlaps = box.w > 0 && box.h > 0 && rectsOverlap(box, pc.region);

  // If element clips overflow and doesn't overlap our capture region, skip entire subtree!
  if (!isRoot && clipsOverflow && !overlaps) return;

  const x = box.x - pc.region.x;
  const y = box.y - pc.region.y;
  const radii = resolveRadii(
    [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius],
    box.w,
    box.h,
  );

  const { ctx } = pc;
  ctx.save();
  if (opacity < 1) ctx.globalAlpha *= opacity;

  if (overlaps) {
    if (style.clipPath && style.clipPath !== "none") applyClipPath(ctx, style.clipPath, x, y, box.w, box.h);

    // Background color & background images
    const bgColor = style.backgroundColor;
    const hasBgColor = bgColor && parseColor(bgColor)[3] > 0.001;
    const hasBgImage = style.backgroundImage && style.backgroundImage !== "none";
    if (hasBgColor || hasBgImage) {
      ctx.save();
      traceRoundedRect(ctx, x, y, box.w, box.h, radii);
      if (hasBgColor) {
        ctx.fillStyle = bgColor;
        ctx.fill();
      }
      if (hasBgImage) {
        ctx.clip();
        const layers = splitTopLevel(style.backgroundImage).reverse();
        const sizes = splitTopLevel(style.backgroundSize);
        for (let i = 0; i < layers.length; i++) {
          const size = sizes[sizes.length - 1 - i] ?? sizes[0] ?? "auto";
          paintBackgroundImageLayer(ctx, layers[i], x, y, box.w, box.h, size, pc.onAsyncReady);
        }
      }
      ctx.restore();
    }

    // Replaced elements
    if (element instanceof HTMLImageElement && element.complete && element.naturalWidth > 0) {
      let source: HTMLImageElement | null = isImageClean(element) ? element : null;
      if (!source && element.currentSrc) {
        const safeSrc = isSafeImageUrl(element.currentSrc);
        if (safeSrc) source = loadCorsImage(safeSrc, pc.onAsyncReady);
      }
      if (source) {
        ctx.save();
        try {
          traceRoundedRect(ctx, x, y, box.w, box.h, radii);
          ctx.clip();
          const fit = (style.objectFit || "fill") as Fit;
          const dest = fitBox({ x, y, w: box.w, h: box.h }, source.naturalWidth, source.naturalHeight, fit === ("scale-down" as Fit) ? "contain" : fit);
          ctx.drawImage(source, dest.x, dest.y, dest.w, dest.h);
        } finally {
          ctx.restore();
        }
      }
    } else if (element instanceof HTMLCanvasElement && element.width > 0 && element.height > 0) {
      ctx.save();
      try {
        traceRoundedRect(ctx, x, y, box.w, box.h, radii);
        ctx.clip();
        ctx.drawImage(element, x, y, box.w, box.h);
      } catch {
        // Ignore tainted canvas
      } finally {
        ctx.restore();
      }
    } else if (element instanceof HTMLVideoElement && element.readyState >= 2) {
      ctx.save();
      try {
        traceRoundedRect(ctx, x, y, box.w, box.h, radii);
        ctx.clip();
        const fit = (style.objectFit || "contain") as Fit;
        const dest = fitBox({ x, y, w: box.w, h: box.h }, element.videoWidth, element.videoHeight, fit);
        ctx.drawImage(element, dest.x, dest.y, dest.w, dest.h);
      } catch {
        // Ignore tainted video
      } finally {
        ctx.restore();
      }
    } else if (typeof SVGSVGElement !== "undefined" && element instanceof SVGSVGElement) {
      const svgImg = loadInlineSvg(element, pc.onAsyncReady);
      if (svgImg) {
        ctx.save();
        traceRoundedRect(ctx, x, y, box.w, box.h, radii);
        ctx.clip();
        ctx.drawImage(svgImg, x, y, box.w, box.h);
        ctx.restore();
      }
      ctx.restore();
      return;
    }

    paintBorders(ctx, style, x, y, box.w, box.h, radii);
  }

  if (pc.content) {
    if (clipsOverflow && overlaps) {
      traceRoundedRect(ctx, x, y, box.w, box.h, radii);
      ctx.clip();
    }

    const childElements: { el: Element; order: number; index: number }[] = [];
    let idx = 0;
    for (const child of element.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        paintTextNode(ctx, child as Text, style, pc.region);
      } else if (child instanceof Element) {
        childElements.push({ el: child, order: paintOrder(getComputedStyle(child)), index: idx++ });
      }
    }
    childElements.sort((a, b) => a.order - b.order || a.index - b.index);
    for (const item of childElements) {
      paintElement(item.el, pc, false);
    }
  }

  ctx.restore();
}

function paintToCanvas(
  root: Element,
  region: Box,
  content: boolean,
  existing: HTMLCanvasElement | null,
  exclude: Element | undefined,
  onAsyncReady: () => void,
): HTMLCanvasElement {
  const scale = Math.min(devicePixelRatio || 1, 2);
  const width = Math.max(Math.round(region.w * scale), 1);
  const height = Math.max(Math.round(region.h * scale), 1);
  let canvas = existing;
  if (!canvas || canvas.width !== width || canvas.height !== height) {
    releaseCanvas(canvas);
    canvas = acquireCanvas(width, height);
  }
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Unable to acquire 2D context for DOM capture.");
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, region.w, region.h);

  // If painting document.body, seed with documentElement background if body is transparent
  if (root === document.body) {
    const htmlBg = getComputedStyle(document.documentElement).backgroundColor;
    if (htmlBg && parseColor(htmlBg)[3] > 0.001) {
      ctx.fillStyle = htmlBg;
      ctx.fillRect(0, 0, region.w, region.h);
    }
  }

  paintElement(root, { ctx, region, content, exclude, root, onAsyncReady }, true);
  // Verify canvas is not tainted before handing off to WebGL; discard if tainted so canvasPool is never poisoned
  try {
    ctx.getImageData(0, 0, 1, 1);
  } catch (error) {
    releaseCanvas(canvas, true);
    throw error;
  }
  canvasVersions.set(canvas, nextCanvasVersion++);
  return canvas;
}

function refreshElement(element: Element, shot: Shot, content: boolean) {
  if (shot.disposed) return;
  try {
    const rect = element.getBoundingClientRect();
    const region: Box = { x: rect.left, y: rect.top, w: Math.max(rect.width, 1), h: Math.max(rect.height, 1) };
    shot.asyncNotify ??= () => {
      if (shot.disposed) return;
      refreshElement(element, shot, content);
    };
    shot.canvas = paintToCanvas(element, region, content, shot.canvas, undefined, shot.asyncNotify);
    shot.failed = false;
    shot.paintVersion++;
  } catch (error) {
    console.warn("@edinstvo/glass: can't capture this element.", error);
    shot.canvas = null;
    shot.failed = true;
  }
  if (!shot.disposed) for (const notify of shot.waiting) notify();
}

export function paintElementContent(ctx: CanvasRenderingContext2D, host: Element, region: Box) {
  if (!host.childNodes.length) return;
  const contentEl = (host as HTMLElement).shadowRoot?.querySelector(".content") ?? host;
  const style = getComputedStyle(contentEl);
  const pc: PaintContext = { ctx, region, content: true, root: host, onAsyncReady: () => {} };
  for (const child of host.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      paintTextNode(ctx, child as Text, style, region);
    } else if (child instanceof Element && !child.hasAttribute("data-engine")) {
      paintElement(child, pc, false);
    }
  }
}

export function captured(element: Element, content: boolean, onReady: () => void, retry = false): HTMLCanvasElement | null {
  let shot = shots.get(element);
  if (!shot) {
    const created: Shot = { canvas: null, failed: false, waiting: new Set(), paintVersion: 0 };
    shot = created;
    shots.set(element, created);
    const later = () => {
      if (created.timer !== undefined) clearTimeout(created.timer);
      created.timer = window.setTimeout(() => {
        created.timer = undefined;
        refreshElement(element, created, content);
      }, 80);
    };
    created.watcher = new MutationObserver((changes) => {
      if (!changes.every((change) => isGlassNode(change.target))) later();
    });
    created.watcher.observe(element, { subtree: true, childList: true, characterData: true, attributes: true });
    created.resizer = new ResizeObserver(later);
    created.resizer.observe(element);
    refreshElement(element, created, content);
  }
  trackShot(onReady, shots, element, shot);
  if (shot.failed) {
    if (!retry) throw new Error("This browser can't capture this element.");
    shot.canvas = null;
    shot.failed = false;
    refreshElement(element, shot, content);
  }
  return shot.canvas;
}

export function capturedRegion(
  host: Element,
  region: Box,
  onReady: () => void,
): { canvas: HTMLCanvasElement; map: Box } | null {
  let shot = regionShots.get(host);
  const overscan = 128;
  const padded: Box = {
    x: Math.floor(region.x - overscan),
    y: Math.floor(region.y - overscan),
    w: Math.max(Math.ceil(region.w + overscan * 2), 1),
    h: Math.max(Math.ceil(region.h + overscan * 2), 1),
  };

  const repaint = () => {
    if (!shot || shot.disposed) return;
    try {
      const targetRegion = shot.region ?? padded;
      shot.asyncNotify ??= () => {
        if (!shot || shot.disposed) return;
        repaint();
        for (const notify of shot.waiting) notify();
      };
      shot.canvas = paintToCanvas(document.body, targetRegion, true, shot.canvas, host, shot.asyncNotify);
      shot.failed = false;
      shot.paintVersion++;
    } catch (error) {
      console.warn("@edinstvo/glass: can't capture this region.", error);
      shot.canvas = null;
      shot.failed = true;
    }
  };

  // Reuse cached overscan tile while the glass moves inside it (zero DOM walks & zero texture uploads during drag)
  const outsideTile =
    !shot?.region ||
    region.x < shot.region.x + 8 ||
    region.y < shot.region.y + 8 ||
    region.x + region.w > shot.region.x + shot.region.w - 8 ||
    region.y + region.h > shot.region.y + shot.region.h - 8;

  if (!shot) {
    shot = { canvas: null, failed: false, waiting: new Set(), region: padded, exclude: host, paintVersion: 0 };
    regionShots.set(host, shot);
    const later = () => {
      if (shot!.timer !== undefined) clearTimeout(shot!.timer);
      shot!.timer = window.setTimeout(() => {
        shot!.timer = undefined;
        repaint();
        for (const notify of shot!.waiting) notify();
      }, 80);
    };
    shot.watcher = new MutationObserver((changes) => {
      if (!changes.every((change) => isGlassNode(change.target))) later();
    });
    shot.watcher.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    repaint();
  } else if (outsideTile) {
    shot.region = padded;
    repaint();
  }

  trackShot(onReady, regionShots, host, shot);
  if (shot.failed) throw new Error("This browser can't capture this region.");
  if (!shot.canvas || !shot.region) return null;
  return { canvas: shot.canvas, map: shot.region };
}
