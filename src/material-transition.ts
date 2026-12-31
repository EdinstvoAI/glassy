import type { Rgb } from "./adaptation.js";
import { Spring } from "./interaction.js";
import { type Material, numericKeys, ranges } from "./material.js";

export type TransitionEasing = "ease" | "linear" | "spring";

export interface MaterialTransitionOptions {
  duration?: number;
  easing?: TransitionEasing;
}

export interface MaterialSnapshot {
  material: Material;
  tint: Rgb;
  lightColor: Rgb;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
// Interpolate colors in approximate linear energy space (gamma 2.0) to avoid muddy dark midpoints
const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [
  Math.sqrt(clamp01(mix(a[0] * a[0], b[0] * b[0], t))),
  Math.sqrt(clamp01(mix(a[1] * a[1], b[1] * b[1], t))),
  Math.sqrt(clamp01(mix(a[2] * a[2], b[2] * b[2], t))),
];

function mixAngle(a: number, b: number, t: number) {
  const delta = ((((b - a) % 360) + 540) % 360) - 180;
  let angle = a + delta * t;
  while (angle > 180) angle -= 360;
  while (angle < -180) angle += 360;
  return angle;
}

function easeInOut(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2;
}

/** Coordinates smooth, interruptible transitions between complete glass material states. */
export class MaterialTransition {
  private from: MaterialSnapshot;
  private to: MaterialSnapshot;
  private elapsed = 0;
  private duration = 320;
  private easing: TransitionEasing = "ease";
  private spring = new Spring(0, 180, 22);
  private resolvePending: (() => void) | null = null;
  value: MaterialSnapshot;
  moving = false;

  constructor(initial: MaterialSnapshot) {
    this.from = initial;
    this.to = initial;
    this.value = initial;
  }

  start(from: MaterialSnapshot, to: MaterialSnapshot, options: MaterialTransitionOptions = {}): Promise<void> {
    const wasMoving = this.moving;
    const wasSpring = this.easing === "spring";
    const prevVelocity = wasSpring ? this.spring.velocity : 0;
    const prevFrom = this.from.material;
    const prevTo = this.to.material;
    this.finishPending();
    this.from = { material: { ...from.material }, tint: [...from.tint] as Rgb, lightColor: [...from.lightColor] as Rgb };
    this.to = { material: { ...to.material }, tint: [...to.tint] as Rgb, lightColor: [...to.lightColor] as Rgb };
    const rawDuration = options.duration ?? 320;
    this.duration = Number.isFinite(rawDuration) ? Math.max(0, rawDuration) : 0;
    this.easing = options.easing ?? "ease";
    this.elapsed = 0;
    if (this.duration <= 0) {
      this.value = this.to;
      this.moving = false;
      this.spring.velocity = 0;
      return Promise.resolve();
    }
    this.moving = true;
    this.value = this.from;
    if (this.easing === "spring") {
      const stiffness = Math.max(60, Math.min(600, (320 / this.duration) ** 2 * 200));
      this.spring = new Spring(0, stiffness, Math.sqrt(stiffness) * 1.45);
      if (wasMoving && Math.abs(prevVelocity) > 1e-4) {
        let dot = 0;
        for (const key of numericKeys) {
          if (key === "lightAngle") continue;
          dot += (prevTo[key] - prevFrom[key]) * (this.to.material[key] - this.from.material[key]);
        }
        const sign = dot < 0 ? -1 : 1;
        this.spring.velocity = Math.max(-6, Math.min(6, prevVelocity * 0.65 * sign));
      }
      this.spring.target = 1;
    } else {
      this.spring.velocity = 0;
    }
    return new Promise<void>((resolve) => {
      this.resolvePending = resolve;
    });
  }

  step(dt: number): MaterialSnapshot {
    if (!this.moving) return this.value;
    let t: number;
    let done = false;
    if (this.easing === "spring") {
      this.spring.step(dt);
      t = this.spring.value;
      done = this.spring.settled;
    } else {
      this.elapsed += Math.max(0, dt) * 1000;
      const raw = Math.min(1, this.elapsed / Math.max(this.duration, 1));
      t = this.easing === "linear" ? raw : easeInOut(raw);
      done = raw >= 1;
    }
    if (done) {
      this.value = this.to;
      this.moving = false;
      this.finishPending();
      return this.value;
    }
    const nextMaterial: Material = { ...(t >= 0.5 ? this.to.material : this.from.material) };
    for (const key of numericKeys) {
      if (key === "lightAngle") {
        nextMaterial.lightAngle = mixAngle(this.from.material.lightAngle, this.to.material.lightAngle, t);
        continue;
      }
      const [lo, hi] = ranges[key];
      const rawVal = mix(this.from.material[key], this.to.material[key], t);
      nextMaterial[key] = Math.min(hi, Math.max(lo, rawVal));
    }
    this.value = {
      material: nextMaterial,
      tint: mixRgb(this.from.tint, this.to.tint, t),
      lightColor: mixRgb(this.from.lightColor, this.to.lightColor, t),
    };
    return this.value;
  }

  cancel() {
    this.moving = false;
    this.finishPending();
  }

  private finishPending() {
    this.resolvePending?.();
    this.resolvePending = null;
  }
}
