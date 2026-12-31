import { resolveTint } from "./color.js";

export type ClickEffectKind = "off" | "freeze" | "melt" | "defrost" | "crack" | "prism" | "ripple";
export type ClickEffectMode = "toggle" | "hold" | "pulse" | "once";

export interface ClickEffectConfig {
  effect: ClickEffectKind;
  mode: ClickEffectMode;
  strength: number;
  duration: number;
  grain: number;
  width: number;
  spread: number;
  tint: string;
}

export interface ClickEffectUniforms {
  /** originX, originY (viewport px), progress (0..1), strength (0..1) */
  originX: number;
  originY: number;
  progress: number;
  strength: number;
  /** 0=off, 1=freeze, 2=melt, 3=crack, 4=prism, 5=defrost */
  kind: number;
  grain: number;
  width: number;
  spread: number;
  tint: readonly [number, number, number, number];
}

export const clickEffectCodes: Record<Exclude<ClickEffectKind, "ripple">, number> = {
  off: 0,
  freeze: 1,
  melt: 2,
  crack: 3,
  prism: 4,
  defrost: 5,
};

export const clickEffectDefaults: ClickEffectConfig = {
  effect: "off",
  mode: "toggle",
  strength: 0.75,
  duration: 650,
  grain: 0.35,
  width: 1,
  spread: 1,
  tint: "auto",
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function parseClickEffect(value: string | null | undefined): ClickEffectKind {
  if (value === "freeze" || value === "melt" || value === "defrost" || value === "crack" || value === "prism" || value === "ripple") return value;
  return "off";
}

export function parseClickMode(value: string | null | undefined, effect: ClickEffectKind): ClickEffectMode {
  if (value === "toggle" || value === "hold" || value === "pulse" || value === "once") return value;
  return effect === "prism" || effect === "ripple" ? "pulse" : "toggle";
}

export function readClickEffect(element: HTMLElement, explicit?: Partial<ClickEffectConfig>, style?: CSSStyleDeclaration): ClickEffectConfig {
  const cs = style ?? getComputedStyle(element);
  const freezeAttr = element.getAttribute("freeze");
  const rawEffect = element.getAttribute("click-effect")
    ?? (freezeAttr !== null && freezeAttr !== "off" && freezeAttr !== "false" ? "freeze" : null)
    ?? (cs.getPropertyValue("--glass-click-effect").trim() || undefined);

  const effect = explicit?.effect ?? parseClickEffect(rawEffect);
  const rawMode = element.getAttribute("click-mode")
    ?? (freezeAttr === "toggle" || freezeAttr === "hold" || freezeAttr === "pulse" || freezeAttr === "once" ? freezeAttr : null)
    ?? (cs.getPropertyValue("--glass-click-mode").trim() || undefined);
  const mode = explicit?.mode ?? parseClickMode(rawMode, effect);

  const rawStrength = element.getAttribute("effect-strength")
    ?? element.getAttribute("freeze-frost")
    ?? (cs.getPropertyValue("--glass-effect-strength").trim() || undefined);
  const rawDuration = element.getAttribute("effect-duration")
    ?? element.getAttribute("freeze-duration")
    ?? (cs.getPropertyValue("--glass-effect-duration").trim() || undefined);
  const rawGrain = element.getAttribute("effect-grain")
    ?? element.getAttribute("freeze-grain")
    ?? (cs.getPropertyValue("--glass-effect-grain").trim() || undefined);
  const rawWidth = element.getAttribute("effect-width")
    ?? (cs.getPropertyValue("--glass-effect-width").trim() || undefined);
  const rawSpread = element.getAttribute("effect-spread")
    ?? (cs.getPropertyValue("--glass-effect-spread").trim() || undefined);
  const rawTint = element.getAttribute("effect-tint")
    ?? element.getAttribute("freeze-tint")
    ?? (cs.getPropertyValue("--glass-effect-tint").trim() || undefined);

  const parseNum = (raw: string | undefined, fallback: number, lo: number, hi: number) => {
    if (raw === undefined) return fallback;
    const n = parseFloat(raw);
    return Number.isFinite(n) ? clamp(n, lo, hi) : fallback;
  };

  return {
    effect,
    mode,
    strength: explicit?.strength !== undefined ? clamp(explicit.strength, 0, 1) : parseNum(rawStrength, clickEffectDefaults.strength, 0, 1),
    duration: explicit?.duration !== undefined
      ? clamp(explicit.duration, 100, 4000)
      : parseNum(rawDuration, effect === "melt" || effect === "defrost" ? 1300 : clickEffectDefaults.duration, 100, 4000),
    grain: explicit?.grain !== undefined ? clamp(explicit.grain, 0, 1) : parseNum(rawGrain, clickEffectDefaults.grain, 0, 1),
    width: explicit?.width !== undefined ? clamp(explicit.width, 0.2, 2.5) : parseNum(rawWidth, clickEffectDefaults.width, 0.2, 2.5),
    spread: explicit?.spread !== undefined ? clamp(explicit.spread, 0, 2.5) : parseNum(rawSpread, clickEffectDefaults.spread, 0, 2.5),
    tint: explicit?.tint ?? rawTint ?? clickEffectDefaults.tint,
  };
}

function resolveEffectTint(effect: ClickEffectKind, tint: string): readonly [number, number, number, number] {
  if (tint === "none" || tint === "transparent") return [0, 0, 0, 0];
  if (tint === "auto") {
    if (effect === "freeze") return [0.36, 0.80, 0.96, 0.22];
    if (effect === "crack") return [0.95, 0.98, 1.0, 0.35];
    return [1.0, 1.0, 1.0, 0.0];
  }
  const [r, g, b] = resolveTint(tint);
  return [r, g, b, effect === "freeze" ? 0.32 : effect === "prism" || effect === "ripple" ? 0.92 : 0.45];
}

export class ClickEffectController {
  config: ClickEffectConfig = { ...clickEffectDefaults };
  private originX = 0;
  private originY = 0;
  private raw = 0;
  private target = 0;
  private pulsing = false;
  private pulseTime = 0;
  private activeEffect: ClickEffectKind = "off";
  private resolvedTint: readonly [number, number, number, number] = [0.87, 0.95, 1.0, 0.24];

  configure(config: ClickEffectConfig) {
    this.config = config;
    const effective = config.effect === "off" ? this.activeEffect : config.effect;
    this.resolvedTint = resolveEffectTint(effective, config.tint);
    if (config.effect !== "off" && config.effect !== "ripple") {
      this.activeEffect = config.effect;
    }
  }

  get active() {
    return this.target > 0 || this.pulsing;
  }

  get moving() {
    if (this.pulsing) return true;
    return Math.abs(this.target - this.raw) > 0.0005;
  }

  get visible() {
    return this.raw > 0.0005 || this.pulsing;
  }

  get effectKind(): ClickEffectKind {
    return this.activeEffect;
  }

  trigger(x: number, y: number, kind?: ClickEffectKind, reduced = false) {
    const effect = kind ?? this.config.effect;
    if (effect === "off" || effect === "ripple") return false;
    this.activeEffect = effect;
    this.resolvedTint = resolveEffectTint(effect, this.config.tint);
    this.originX = x;
    this.originY = y;
    if (this.config.mode === "pulse" || effect === "prism") {
      if (reduced) {
        this.pulsing = false;
        this.pulseTime = 0;
        this.raw = 0;
        this.target = 0;
        return false;
      }
      this.pulsing = true;
      this.pulseTime = 0;
      this.raw = 0.001;
      this.target = 0;
      return true;
    }
    this.pulsing = false;
    this.target = 1;
    if (reduced) this.raw = 1;
    return true;
  }

  clear(reduced = false) {
    this.pulsing = false;
    this.target = 0;
    if (reduced) this.raw = 0;
  }

  toggle(x: number, y: number, kind?: ClickEffectKind, reduced = false) {
    if (this.target > 0 && (!kind || kind === this.activeEffect)) {
      this.clear(reduced);
      return false;
    }
    return this.trigger(x, y, kind, reduced);
  }

  onPointerDown(x: number, y: number, reduced = false): "triggered" | "cleared" | "ripple" | "none" {
    const { effect, mode } = this.config;
    if (effect === "off") return "none";
    if (effect === "ripple") return "ripple";
    if (mode === "toggle") {
      return this.toggle(x, y, effect, reduced) ? "triggered" : "cleared";
    }
    if (mode === "hold" || mode === "once" || mode === "pulse") {
      return this.trigger(x, y, effect, reduced) ? "triggered" : "none";
    }
    return "none";
  }

  onPointerUp(reduced = false): boolean {
    if (this.config.mode === "hold" && this.target > 0) {
      this.clear(reduced);
      return true;
    }
    return false;
  }

  step(dt: number) {
    const sec = Math.max(this.config.duration / 1000, 0.1);
    if (this.pulsing) {
      this.pulseTime += dt / sec;
      if (this.pulseTime >= 1) {
        this.pulsing = false;
        this.pulseTime = 0;
        this.raw = 0;
      } else {
        this.raw = this.pulseTime;
      }
      return;
    }
    if (this.raw === this.target) return;
    const rate = dt / sec;
    if (this.target > this.raw) {
      this.raw = Math.min(this.target, this.raw + rate);
    } else {
      this.raw = Math.max(this.target, this.raw - rate * 1.15);
    }
  }

  rippleTint(): readonly [number, number, number, number] {
    return resolveEffectTint("ripple", this.config.tint);
  }

  uniforms(): ClickEffectUniforms | null {
    if (!this.visible || this.activeEffect === "off" || this.activeEffect === "ripple") return null;
    const t = this.raw;
    // Ease-out cubic for state transitions; raw linear 0..1 for expanding pulse waves (prism)
    const progress = this.pulsing ? t : 1 - Math.pow(1 - t, 3);
    return {
      originX: this.originX,
      originY: this.originY,
      progress,
      strength: this.config.strength,
      kind: clickEffectCodes[this.activeEffect],
      grain: this.config.grain,
      width: this.config.width,
      spread: this.config.spread,
      tint: this.resolvedTint,
    };
  }
}
