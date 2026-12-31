import { clampValue, type Material, type NumericKey } from "./material.js";

export type ReactiveSource = "off" | "pointer" | "proximity" | "scroll";

export interface OpticsBinding {
  source: Exclude<ReactiveSource, "off">;
  /** Proximity radius in CSS pixels (default: 320). */
  radius?: number;
  /** Map of numeric material keys to [at0, at1] interpolated by the 0..1 signal. */
  map: Partial<Record<NumericKey, readonly [number, number]>>;
}

export interface ReactiveConfig {
  source: ReactiveSource;
  strength: number;
}

export function parseReactiveSource(value: string | null | undefined): ReactiveSource {
  if (value === "pointer" || value === "proximity" || value === "scroll") return value;
  return "off";
}

export function readReactiveConfig(element: HTMLElement, style?: CSSStyleDeclaration): ReactiveConfig {
  const cs = style ?? getComputedStyle(element);
  const rawSource = element.getAttribute("reactive") ?? (cs.getPropertyValue("--glass-reactive").trim() || undefined);
  const rawStrength = element.getAttribute("reactive-strength") ?? (cs.getPropertyValue("--glass-reactive-strength").trim() || undefined);
  const parsed = rawStrength !== undefined ? parseFloat(rawStrength) : NaN;
  return {
    source: parseReactiveSource(rawSource),
    strength: Number.isFinite(parsed) ? Math.min(1, Math.max(0, parsed)) : 0.5,
  };
}

let pointerX = 0;
let pointerY = 0;
let hasPointer = false;
const listeners = new Set<() => void>();
let globalBound = false;
let notifyRaf = 0;

function flushNotify() {
  notifyRaf = 0;
  for (const fn of listeners) fn();
}

function scheduleNotify() {
  if (notifyRaf) return;
  if (typeof requestAnimationFrame === "function") {
    notifyRaf = requestAnimationFrame(flushNotify);
  } else {
    flushNotify();
  }
}

function onGlobalPointer(event: PointerEvent) {
  pointerX = event.clientX;
  pointerY = event.clientY;
  hasPointer = true;
  scheduleNotify();
}

function onGlobalScroll() {
  scheduleNotify();
}

function subscribeGlobal(fn: () => void) {
  listeners.add(fn);
  if (!globalBound && typeof addEventListener === "function") {
    globalBound = true;
    addEventListener("pointermove", onGlobalPointer, { passive: true });
    addEventListener("scroll", onGlobalScroll, { capture: true, passive: true });
  }
  return () => {
    listeners.delete(fn);
    if (!listeners.size && globalBound && typeof removeEventListener === "function") {
      globalBound = false;
      if (notifyRaf && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(notifyRaf);
        notifyRaf = 0;
      }
      removeEventListener("pointermove", onGlobalPointer);
      removeEventListener("scroll", onGlobalScroll, { capture: true });
    }
  };
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function computeSignal(rect: DOMRect, source: Exclude<ReactiveSource, "off">, radius: number) {
  if (source === "scroll") {
    const vh = Math.max(window.innerHeight || 1, 1);
    const centerY = rect.top + rect.height * 0.5;
    // 0 when entering bottom of viewport, 1 when leaving top
    const t = clamp01(1 - centerY / vh);
    return { t, dx: 0, dy: t * 2 - 1 };
  }
  if (!hasPointer) return { t: 0, dx: 0, dy: 0 };
  const cx = rect.left + rect.width * 0.5;
  const cy = rect.top + rect.height * 0.5;
  const dx = pointerX - cx;
  const dy = pointerY - cy;
  if (source === "pointer") {
    const nx = Math.max(-1, Math.min(1, dx / Math.max(rect.width * 0.75, 120)));
    const ny = Math.max(-1, Math.min(1, dy / Math.max(rect.height * 0.75, 120)));
    const t = clamp01(1 - Math.hypot(nx, ny) * 0.5);
    return { t, dx: nx, dy: ny };
  }
  // proximity: distance to element box
  const clampedX = Math.max(rect.left, Math.min(pointerX, rect.right));
  const clampedY = Math.max(rect.top, Math.min(pointerY, rect.bottom));
  const dist = Math.hypot(pointerX - clampedX, pointerY - clampedY);
  const t = clamp01(1 - dist / Math.max(radius, 1));
  const nx = Math.max(-1, Math.min(1, dx / Math.max(radius, 1)));
  const ny = Math.max(-1, Math.min(1, dy / Math.max(radius, 1)));
  return { t, dx: nx, dy: ny };
}

export class ReactiveOpticsController {
  private config: ReactiveConfig = { source: "off", strength: 0.5 };
  private reduced = false;
  private bindings = new Set<OpticsBinding>();
  private unsubscribe: (() => void) | null = null;
  private smoothT = 0;
  private smoothDx = 0;
  private smoothDy = 0;
  private targetT = 0;
  private targetDx = 0;
  private targetDy = 0;
  private customTargets = new Map<OpticsBinding, number>();
  private customValues = new Map<OpticsBinding, number>();

  constructor(private host: HTMLElement, private onDirty: () => void) {}

  get active() {
    return this.config.source !== "off" || this.bindings.size > 0;
  }

  get moving() {
    if (!this.active) return false;
    if (Math.abs(this.targetT - this.smoothT) > 0.002 || Math.abs(this.targetDx - this.smoothDx) > 0.002 || Math.abs(this.targetDy - this.smoothDy) > 0.002) {
      return true;
    }
    for (const [b, target] of this.customTargets) {
      if (Math.abs(target - (this.customValues.get(b) ?? 0)) > 0.002) return true;
    }
    return false;
  }

  setReduced(reduced: boolean) {
    if (this.reduced === reduced) return;
    this.reduced = reduced;
    this.syncSubscription();
  }

  configure(config: ReactiveConfig) {
    this.config = config;
    this.syncSubscription();
    if (this.active && !this.reduced) this.sample();
  }

  bind(binding: OpticsBinding): () => void {
    this.bindings.add(binding);
    this.customValues.set(binding, 0);
    this.customTargets.set(binding, 0);
    this.syncSubscription();
    this.sample();
    return () => {
      this.bindings.delete(binding);
      this.customValues.delete(binding);
      this.customTargets.delete(binding);
      this.syncSubscription();
      this.onDirty();
    };
  }

  destroy() {
    this.bindings.clear();
    this.customTargets.clear();
    this.customValues.clear();
    this.config = { source: "off", strength: 0.5 };
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  private syncSubscription() {
    const shouldListen = this.active && !this.reduced;
    if (shouldListen && !this.unsubscribe) {
      this.unsubscribe = subscribeGlobal(() => this.sample());
    } else if (!shouldListen && this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
  }

  private sample() {
    let changed = false;
    const rect = this.host.getBoundingClientRect();
    if (this.config.source !== "off") {
      const s = computeSignal(rect, this.config.source, 320);
      if (Math.abs(s.t - this.targetT) > 0.001 || Math.abs(s.dx - this.targetDx) > 0.001 || Math.abs(s.dy - this.targetDy) > 0.001) {
        this.targetT = s.t;
        this.targetDx = s.dx;
        this.targetDy = s.dy;
        changed = true;
      }
    }
    for (const binding of this.bindings) {
      const s = computeSignal(rect, binding.source, binding.radius ?? 320);
      const prev = this.customTargets.get(binding) ?? 0;
      if (Math.abs(s.t - prev) > 0.001) {
        this.customTargets.set(binding, s.t);
        changed = true;
      }
    }
    if (changed) this.onDirty();
  }

  step(dt: number, reduced: boolean) {
    if (!this.active) return;
    const alpha = reduced ? 1 : 1 - Math.exp(-dt * 12);
    this.smoothT += (this.targetT - this.smoothT) * alpha;
    this.smoothDx += (this.targetDx - this.smoothDx) * alpha;
    this.smoothDy += (this.targetDy - this.smoothDy) * alpha;
    if (Math.abs(this.targetT - this.smoothT) < 0.001) this.smoothT = this.targetT;
    if (Math.abs(this.targetDx - this.smoothDx) < 0.001) this.smoothDx = this.targetDx;
    if (Math.abs(this.targetDy - this.smoothDy) < 0.001) this.smoothDy = this.targetDy;
    for (const binding of this.bindings) {
      const target = this.customTargets.get(binding) ?? 0;
      const cur = this.customValues.get(binding) ?? 0;
      const next = cur + (target - cur) * alpha;
      this.customValues.set(binding, Math.abs(target - next) < 0.001 ? target : next);
    }
  }

  apply(base: Material, reduced: boolean): Material {
    if (!this.active || reduced) return base;
    const out: Record<string, unknown> = { ...base };
    const str = this.config.strength;
    if (this.config.source === "pointer" && str > 0) {
      const mag = Math.min(1, Math.hypot(this.smoothDx, this.smoothDy));
      if (mag > 0.01) {
        const targetAngle = (Math.atan2(this.smoothDy, this.smoothDx) * 180) / Math.PI + 90;
        let delta = ((targetAngle - base.lightAngle + 540) % 360) - 180;
        out.lightAngle = base.lightAngle + delta * clamp01(str);
      }
      out.light = clampValue("light", base.light + (0.25 + 0.35 * this.smoothT) * str);
      out.glint = clampValue("glint", base.glint + (0.20 + 0.35 * this.smoothT) * str);
      out.rim = clampValue("rim", base.rim + 0.25 * this.smoothT * str);
      out.refraction = clampValue("refraction", base.refraction + this.smoothT * 0.16 * str);
    } else if (this.config.source === "proximity" && str > 0) {
      const t = this.smoothT * str;
      out.light = clampValue("light", base.light + t * 0.38);
      out.glint = clampValue("glint", base.glint + t * 0.42);
      out.envLight = clampValue("envLight", base.envLight + t * 0.48);
      out.refraction = clampValue("refraction", base.refraction + t * 0.22);
    } else if (this.config.source === "scroll" && str > 0) {
      out.lightAngle = base.lightAngle + (this.smoothT - 0.5) * 160 * str;
      out.glint = clampValue("glint", base.glint + (0.5 - Math.abs(this.smoothT - 0.5)) * 0.4 * str);
    }

    for (const binding of this.bindings) {
      const t = this.customValues.get(binding) ?? 0;
      for (const [key, range] of Object.entries(binding.map) as [NumericKey, readonly [number, number]][]) {
        if (!range) continue;
        out[key] = clampValue(key, range[0] + (range[1] - range[0]) * t);
      }
    }
    return out as unknown as Material;
  }
}

export function bindOptics(element: HTMLElement & { bindOptics?: (binding: OpticsBinding) => () => void }, binding: OpticsBinding): () => void {
  if (typeof element.bindOptics === "function") return element.bindOptics(binding);
  throw new Error("@edinstvo/glass: bindOptics() expects an <edinstvo-glass> element.");
}
