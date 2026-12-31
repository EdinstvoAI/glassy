import { type Radii } from "./capture.js";
import { geometryDefaults, type Geometry } from "./geometry.js";

export type MotionTempo = "default" | "quick";

let globalTempo: MotionTempo = "default";
export function setMotionTempo(tempo: MotionTempo) {
  globalTempo = tempo === "quick" ? "quick" : "default";
}
export function getMotionTempo(): MotionTempo {
  return globalTempo;
}

export interface Motion {
  follow: number;
  press: number;
  jelly: number;
  glow: number;
  morph: number;
  merge: number;
  pull: number;
  ripple: number;
}

export const motionRanges: Record<keyof Motion, readonly [number, number]> = {
  follow: [0, 1],
  press: [0, 1],
  jelly: [0, 1],
  glow: [0, 1],
  morph: [0, 1],
  merge: [0, 64],
  pull: [0, 1],
  ripple: [0, 1],
};

export const motionKeys = Object.keys(motionRanges) as (keyof Motion)[];
export const motionDefaults: Motion = { follow: 0.5, press: 0.5, jelly: 0.6, glow: 0.5, morph: 0.6, merge: 0, pull: 0.35, ripple: 0 };
export const still: Motion = { follow: 0, press: 0, jelly: 0, glow: 0, morph: 0, merge: 0, pull: 0, ripple: 0 };

export function resolveMotion(...layers: (Partial<Motion> | undefined)[]): Motion {
  const result = { ...motionDefaults };
  for (const layer of layers) {
    for (const key of motionKeys) {
      const value = layer?.[key];
      if (typeof value === "number" && Number.isFinite(value)) result[key] = Math.min(motionRanges[key][1], Math.max(motionRanges[key][0], value));
    }
  }
  return result;
}

export class Spring {
  value: number;
  target: number;
  velocity = 0;

  constructor(value = 0, private stiffness = 260, private damping = 20) {
    this.value = this.target = value;
  }

  /** Closed-form analytical damped harmonic oscillator (frame-rate independent). */
  step(dt: number, tempoScale = 1) {
    if (dt <= 0) return;
    if (this.settled) {
      this.snap(this.target);
      return;
    }
    const k = this.stiffness * tempoScale * tempoScale;
    const c = this.damping * tempoScale;
    const omega = Math.sqrt(Math.max(k, 1e-6));
    const zeta = c / (2 * omega);
    const x0 = this.value - this.target;
    const v0 = this.velocity;

    let x: number;
    let v: number;
    if (zeta < 0.9995) {
      const wd = omega * Math.sqrt(1 - zeta * zeta);
      const decay = Math.exp(-zeta * omega * dt);
      const cos = Math.cos(wd * dt);
      const sin = Math.sin(wd * dt);
      const b = (v0 + zeta * omega * x0) / wd;
      x = decay * (x0 * cos + b * sin);
      v = decay * ((b * wd - x0 * zeta * omega) * cos - (x0 * wd + b * zeta * omega) * sin);
    } else if (zeta <= 1.0005) {
      const decay = Math.exp(-omega * dt);
      const a = x0;
      const b = v0 + omega * x0;
      x = decay * (a + b * dt);
      v = decay * (b - omega * (a + b * dt));
    } else {
      const root = Math.sqrt(zeta * zeta - 1);
      const r1 = -omega * (zeta - root);
      const r2 = -omega * (zeta + root);
      const c2 = (v0 - r1 * x0) / (r2 - r1);
      const c1 = x0 - c2;
      const e1 = Math.exp(r1 * dt);
      const e2 = Math.exp(r2 * dt);
      x = c1 * e1 + c2 * e2;
      v = c1 * r1 * e1 + c2 * r2 * e2;
    }

    this.value = this.target + x;
    this.velocity = v;
    if (this.settled) this.snap(this.target);
  }

  tune(stiffness: number) {
    this.stiffness = stiffness;
    this.damping = Math.sqrt(stiffness) * 1.1;
  }

  snap(value: number) {
    this.value = this.target = value;
    this.velocity = 0;
  }

  shift(delta: number) {
    this.value += delta;
    this.target += delta;
  }

  get settled() {
    const scale = Math.max(1, Math.abs(this.target));
    return Math.abs(this.target - this.value) < 5e-4 * scale && Math.abs(this.velocity) < 5e-3 * scale;
  }
}

const liquid = () => new Spring(0, 190, 15);
const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));
const rubberBand = (delta: number, limit: number) => (limit * delta) / (limit + Math.abs(delta));

export interface ShapeBox {
  x: number;
  y: number;
  halfW: number;
  halfH: number;
  radius: number;
  radii: Radii;
  join: number;
  geometry: Geometry;
  aspect: number;
  tint?: readonly [number, number, number];
  glow: number;
}

export class Shape {
  x = liquid();
  y = liquid();
  w = liquid();
  h = liquid();
  pointerX = new Spring();
  pointerY = new Spring();
  held = new Spring(0, 320, 22);
  glow = new Spring(0, 60, 14);
  // Out-of-phase liquid wobble springs for tactile hover/press
  hoverX = new Spring(0, 289, 14.3);
  hoverY = new Spring(0, 144, 8.2);
  // Dedicated underdamped velocity-driven jelly spring for juicy liquid bounce on flicks & stops
  jellySpring = new Spring(0, 240, 10.5);
  dragX = new Spring(0, 260, 18);
  dragY = new Spring(0, 260, 18);
  touchX = 0;
  touchY = 0;
  rippleX = 0;
  rippleY = 0;
  rippleTime = -1;
  rippleStrength = 0;
  private activePointerId: number | null = null;
  private downX = 0;
  private downY = 0;
  private downRectX = 0;
  private downRectY = 0;
  radius = 0;
  radii: Radii = [0, 0, 0, 0];
  tint?: readonly [number, number, number];
  tempo: MotionTempo | null = null;
  geometry: Geometry = geometryDefaults;
  aspect = 1;
  placed = false;
  motion: Motion = motionDefaults;
  private springs = [this.x, this.y, this.w, this.h, this.pointerX, this.pointerY, this.held, this.glow, this.hoverX, this.hoverY, this.jellySpring, this.dragX, this.dragY];
  private cleanup: (() => void) | null = null;
  private lastMorph = -1;
  private lastScale = "";

  constructor(readonly element: HTMLElement, private wake: () => void) {}

  get moving() {
    if (this.rippleTime >= 0) return true;
    for (let i = 0; i < this.springs.length; i++) if (!this.springs[i].settled) return true;
    return false;
  }

  get pressed() {
    return this.held.target === 1;
  }

  attach() {
    const { element } = this;
    const aim = (event: PointerEvent) => {
      if (this.pressed && this.activePointerId !== null && event.pointerId !== this.activePointerId) return;
      const rect = element.getBoundingClientRect();
      this.pointerX.target = clamp(((event.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1, 1);
      this.pointerY.target = clamp(((event.clientY - rect.top) / Math.max(rect.height, 1)) * 2 - 1, 1);
      this.touchX = event.clientX;
      this.touchY = event.clientY;
      if (this.pressed && this.motion.pull > 0) {
        // Only apply rubber-band pull when the element is stationary (not being dragged across the page)
        const elMoved = Math.hypot(rect.left - this.downRectX, rect.top - this.downRectY);
        if (elMoved > 4) {
          this.dragX.target = 0;
          this.dragY.target = 0;
        } else {
          const limit = 12 * this.motion.pull;
          this.dragX.target = rubberBand(event.clientX - this.downX, limit);
          this.dragY.target = rubberBand(event.clientY - this.downY, limit);
        }
      }
      this.wake();
    };
    const enter = () => {
      if (this.motion.jelly > 0) {
        this.hoverX.target = 1;
        this.hoverY.target = 1;
        this.wake();
      }
    };
    const leave = () => {
      if (this.pressed) return;
      this.pointerX.target = this.pointerY.target = 0;
      this.hoverX.target = this.hoverY.target = 0;
      this.wake();
    };
    const release = () => {
      if (!this.pressed && this.activePointerId === null) return;
      this.activePointerId = null;
      removeEventListener("pointermove", aim);
      this.held.target = this.glow.target = 0;
      this.pointerX.target = this.pointerY.target = 0;
      this.hoverX.target = this.hoverY.target = 0;
      this.dragX.target = this.dragY.target = 0;
      this.wake();
    };
    const down = (event: PointerEvent) => {
      if (!event.isPrimary) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      const rect = element.getBoundingClientRect();
      this.activePointerId = event.pointerId;
      this.downX = event.clientX;
      this.downY = event.clientY;
      this.downRectX = rect.left;
      this.downRectY = rect.top;
      this.held.target = 1;
      this.glow.target = 1;
      this.hoverX.target = 1;
      this.hoverY.target = 1;
      if (this.motion.ripple > 0) {
        this.rippleX = event.clientX;
        this.rippleY = event.clientY;
        this.rippleTime = 0;
        this.rippleStrength = this.motion.ripple;
      }
      aim(event);
      addEventListener("pointermove", aim);
    };
    const up = (event: PointerEvent) => {
      if (this.activePointerId !== null && event.pointerId !== this.activePointerId) return;
      release();
    };
    element.addEventListener("pointerenter", enter);
    element.addEventListener("pointermove", aim);
    element.addEventListener("pointerleave", leave);
    element.addEventListener("pointerdown", down);
    element.addEventListener("contextmenu", release);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
    addEventListener("blur", release);
    this.cleanup = () => {
      this.activePointerId = null;
      element.removeEventListener("pointerenter", enter);
      element.removeEventListener("pointermove", aim);
      element.removeEventListener("pointerleave", leave);
      element.removeEventListener("pointerdown", down);
      element.removeEventListener("contextmenu", release);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
      removeEventListener("blur", release);
      removeEventListener("pointermove", aim);
    };
  }

  detach() {
    this.cleanup?.();
    this.cleanup = null;
    this.lastScale = "";
    this.element.style.removeProperty("--glass-scale");
  }

  read(rect: DOMRect, scrolled: boolean, grow: boolean) {
    const animate = this.motion.morph > 0;
    const { x, y, w, h } = this;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    if (!this.placed || !animate) {
      x.snap(cx);
      y.snap(cy);
      if (this.placed || !grow || !animate) {
        w.snap(rect.width);
        h.snap(rect.height);
      } else {
        w.target = rect.width;
        h.target = rect.height;
      }
      this.placed = true;
      return;
    }
    if (scrolled) {
      x.shift(cx - x.target);
      y.shift(cy - y.target);
    }
    x.target = cx;
    y.target = cy;
    w.target = rect.width;
    h.target = rect.height;
  }

  step(dt: number) {
    const tempo = this.tempo ?? globalTempo;
    const tempoScale = tempo === "quick" ? 1.45 : 1;
    if (this.motion.morph !== this.lastMorph) {
      this.lastMorph = this.motion.morph;
      const posStiffness = 460 - 220 * this.motion.morph;
      const sizeStiffness = 380 - 240 * this.motion.morph;
      this.x.tune(posStiffness);
      this.y.tune(posStiffness);
      this.w.tune(sizeStiffness);
      this.h.tune(sizeStiffness);
    }
    const speedX = clamp(this.x.velocity / 2400, 0.22);
    const speedY = clamp(this.y.velocity / 2400, 0.22);
    this.jellySpring.target = (Math.abs(speedX) - Math.abs(speedY)) * this.motion.jelly * 1.15;
    for (let i = 0; i < this.springs.length; i++) this.springs[i].step(dt, tempoScale);
    if (this.rippleTime >= 0) {
      this.rippleTime += dt * tempoScale;
      if (this.rippleTime > 0.75) {
        this.rippleTime = -1;
        this.rippleStrength = 0;
      }
    }
  }

  box(scale: number): ShapeBox {
    const { press, jelly, merge, pull: pullWeight, glow: glowWeight } = this.motion;
    const swell = 1 + this.held.value * press * 0.11;
    const wobbleX = this.hoverX.value * jelly * 0.032;
    const wobbleY = this.hoverY.value * jelly * 0.032;
    const pullBias = this.held.value * jelly * 0.075 * (Math.abs(this.pointerX.value) - Math.abs(this.pointerY.value));
    const squash = clamp(this.jellySpring.value, 0.18);
    // Volume-preserving rubber-band stretch
    const kx = Math.abs(this.dragX.value) / 140 * pullWeight;
    const ky = Math.abs(this.dragY.value) / 140 * pullWeight;
    const stretchX = (1 + kx) / Math.sqrt(1 + ky);
    const stretchY = (1 + ky) / Math.sqrt(1 + kx);
    const deform = 1 + pullBias + squash;
    const halfW = Math.max(this.w.value, 0) / 2 * swell * (1 + wobbleX) * deform * stretchX * scale;
    const halfH = Math.max(this.h.value, 0) / 2 * swell * (1 + wobbleY) / deform * stretchY * scale;
    const scaleStr = swell.toFixed(4);
    if (scaleStr !== this.lastScale) {
      this.lastScale = scaleStr;
      this.element.style.setProperty("--glass-scale", scaleStr);
    }
    const cap = Math.min(halfW, halfH);
    const radii: Radii = [
      Math.min(this.radii[0] * scale, cap),
      Math.min(this.radii[1] * scale, cap),
      Math.min(this.radii[2] * scale, cap),
      Math.min(this.radii[3] * scale, cap),
    ];
    return {
      x: this.x.value + this.dragX.value,
      y: this.y.value + this.dragY.value,
      halfW,
      halfH,
      radius: Math.min(this.radius * scale, cap),
      radii,
      join: merge * scale,
      geometry: this.geometry,
      aspect: this.aspect,
      tint: this.tint,
      glow: this.glow.value * glowWeight,
    };
  }
}
