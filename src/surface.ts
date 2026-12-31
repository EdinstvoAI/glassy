import { type Backdrop, type GlassSource, releaseBackdrop, resolveBackdrop, setBackdropCanvasDisposer } from "./backdrop.js";
import { paintElementContent, resolveRadii, setCaptureCanvasDisposer } from "./capture.js";
import { resolveTint, prefersDark } from "./color.js";
import { BackdropAnalyzer, adaptiveMaterial, type BackdropAnalysis, type Rgb } from "./adaptation.js";
import { AdaptiveTransition, type AdaptiveAppearance } from "./adaptive-transition.js";
import { ClickEffectController, type ClickEffectConfig, type ClickEffectKind, readClickEffect } from "./effects.js";
import { cornerRadius, lightVector, softPeak, uvTransform, readGeometry, shapeCodes, type GeometryLayer } from "./geometry.js";
import { GeometryAtlas } from "./distance-field.js";
import { type Motion, type MotionTempo, Shape, type ShapeBox, Spring, motionKeys, resolveMotion, still } from "./interaction.js";
import { type GlassVariant, type Material, type MaterialLayer, type SceneLight, computeCssFallbackVars, numericCssVars, parseVariant, readValue, resolveMaterial, sceneLayer, stackLayers, variantPresets } from "./material.js";
import { MaterialTransition, type MaterialTransitionOptions } from "./material-transition.js";
import { type GlassQuality, QualityMonitor, type ResolvedQuality, onGlassQualityChange, parseQuality, qualityToNumber, resolveQuality } from "./quality.js";
import { type OpticsBinding, ReactiveOpticsController, readReactiveConfig } from "./reactive.js";
import { Renderer, maxShapes } from "./renderer.js";
import { getGlassTheme, getGlobalGlassThemeLayer, onGlassThemeChange } from "./themes.js";

export type DebugMode = "off" | "normals" | "displacement" | "bevel" | "fresnel";

export interface GlassInspection {
  engine: "webgl" | "css";
  ready: boolean;
  fallbackReason: string | null;
  quality: ResolvedQuality;
  debug: DebugMode;
  layer: number;
  backdrop: { kind: Backdrop["kind"]; width: number; height: number; live: boolean } | null;
  backdropImage: Backdrop["image"] | null;
  material: Material;
  materialSources: Partial<Record<keyof Material, "scene" | "css" | "local">>;
  skippedEffects: string[];
  issues: string[];
  lastFrameMs: number;
  overlaps: number;
}

const debugCodes: Record<DebugMode, 0 | 1 | 2 | 3 | 4> = {
  off: 0,
  normals: 1,
  displacement: 2,
  bevel: 3,
  fresnel: 4,
};

export function parseDebugMode(value: string | null | undefined): DebugMode {
  if (value === "normals" || value === "displacement" || value === "bevel" || value === "fresnel") return value;
  return "off";
}

export type GlassEngineMode = "auto" | "webgl" | "css";

export function parseEngineMode(value: string | null | undefined): GlassEngineMode | undefined {
  if (value === "auto" || value === "webgl" || value === "css") return value;
  return undefined;
}

export interface GlassOptions {
  material?: MaterialLayer;
  theme?: string;
  variant?: GlassVariant;
  engine?: GlassEngineMode;
  motion?: Partial<Motion>;
  source?: GlassSource;
  live?: boolean;
  appear?: boolean;
  geometry?: GeometryLayer;
  quality?: GlassQuality;
  debug?: DebugMode;
  clickEffect?: Partial<ClickEffectConfig>;
}

const pad = 32;
function appearanceRamp(value: number, end: number) {
  const phase = Math.max(0, Math.min(1, value / end));
  return phase * phase * (3 - 2 * phase);
}

const surfaces = new Set<GlassSurface>();
let scene: MaterialLayer = {};
let sceneMaterial: MaterialLayer = {};
export function getSceneMaterial() { return resolveMaterial(sceneMaterial, scene); }

export function setSceneMaterial(material: MaterialLayer | null) {
  sceneMaterial = material ? { ...material } : {};
  for (const surface of surfaces) surface.restyle();
}

export function setSceneLight(light: SceneLight | null) {
  scene = light ? stackLayers(scene, sceneLayer(light)) : {};
  for (const surface of surfaces) {
    surface.restyle();
    surface.invalidate();
  }
}
let pending = 0;
let lastTick = 0;
let listening = false;
let mqReducedMotion: MediaQueryList | null = null;
let mqMoreContrast: MediaQueryList | null = null;
let mqReducedTransparency: MediaQueryList | null = null;
let mqForcedColors: MediaQueryList | null = null;
const qualityMonitor = new QualityMonitor();
let qualityIdleTimer: ReturnType<typeof setTimeout> | null = null;

function clearQualityIdleTimer() {
  if (qualityIdleTimer !== null) {
    clearTimeout(qualityIdleTimer);
    qualityIdleTimer = null;
  }
}

function scheduleQualityIdleRecovery() {
  if (qualityMonitor.tier === "high" || qualityIdleTimer !== null) return;
  qualityIdleTimer = setTimeout(() => {
    qualityIdleTimer = null;
    if (qualityMonitor.tier === "high") return;
    qualityMonitor.reset();
    for (const surface of surfaces) surface.syncQuality(true);
  }, 1500);
}

function wake() {
  pending ||= requestAnimationFrame(tick);
}

function tick(now: number) {
  pending = 0;
  const rawMs = lastTick > 0 ? now - lastTick : 0;
  const dt = Math.min(rawMs / 1000, 1 / 30);
  lastTick = now;
  const workStart = performance.now();
  Renderer.shared?.nextFrame();
  // Batch all DOM geometry reads before any canvas/style writes to eliminate layout thrashing
  for (const surface of surfaces) surface.measure();
  let again = false;
  for (const surface of surfaces) again = surface.update(dt) || again;
  if (again) {
    clearQualityIdleTimer();
    let transitioningQuality = false;
    for (const surface of surfaces) {
      if (surface.isTransitioningQuality) { transitioningQuality = true; break; }
    }
    if (!transitioningQuality && qualityMonitor.sample(performance.now() - workStart)) {
      const recovering = qualityMonitor.tier === "high";
      for (const surface of surfaces) surface.syncQuality(recovering);
    }
    wake();
  } else if (qualityMonitor.tier !== "high") {
    scheduleQualityIdleRecovery();
  }
}

const motionCssVars = motionKeys.map((key) => [key, `--glass-${key}`] as const);

export function readMotion(element: HTMLElement, style?: CSSStyleDeclaration) {
  const cs = style ?? getComputedStyle(element);
  const motion: Partial<Motion> = {};
  for (let i = 0; i < motionCssVars.length; i++) {
    const [key, cssVar] = motionCssVars[i];
    const attr = element.getAttribute(key);
    const raw = attr !== null ? (attr === "" && key === "ripple" ? "1" : attr) : cs.getPropertyValue(cssVar).trim();
    if (raw) motion[key] = parseFloat(raw);
  }
  return motion;
}

interface Frame { left: number; top: number; right: number; bottom: number }

const overlap = (a: Frame, b: Frame) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

function nudgeAll() {
  for (const surface of surfaces) surface.nudge();
}

function onScroll(event: Event) {
  const target = event.target;
  if (!target || target === document || target === document.documentElement || target === document.body) {
    nudgeAll();
    return;
  }
  if (target instanceof Element) {
    const r = target.getBoundingClientRect();
    const box: Frame = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    for (const surface of surfaces) {
      if (surface.affectedByScroll(target, box)) surface.nudge();
    }
  }
}

function restyleAll() {
  for (const surface of surfaces) surface.restyle();
}

function listen() {
  if (listening) return;
  listening = true;
  addEventListener("scroll", onScroll, { capture: true, passive: true });
  addEventListener("resize", nudgeAll, { passive: true });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", restyleAll);
  mqReducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  mqMoreContrast = matchMedia("(prefers-contrast: more)");
  mqReducedTransparency = matchMedia("(prefers-reduced-transparency: reduce)");
  mqForcedColors = matchMedia("(forced-colors: active)");
  for (const mq of [mqReducedMotion, mqMoreContrast, mqReducedTransparency, mqForcedColors]) mq.addEventListener("change", restyleAll);
  const themeObserver = new MutationObserver(restyleAll);
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });
  if (document.body) themeObserver.observe(document.body, { attributes: true, attributeFilter: ["data-theme", "class"] });
  onGlassQualityChange(restyleAll);
  onGlassThemeChange(restyleAll);
  const disposeCanvasTexture = (canvas: HTMLCanvasElement) => Renderer.shared?.releaseTexture(canvas);
  setCaptureCanvasDisposer(disposeCanvasTexture);
  setBackdropCanvasDisposer(disposeCanvasTexture);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    clearQualityIdleTimer();
    if (qualityMonitor.tier !== "high") {
      qualityMonitor.reset();
      for (const surface of surfaces) surface.syncQuality(true);
    }
    for (const surface of surfaces) surface.onPageVisible();
  });
  Renderer.onContextChange = () => {
    for (const surface of surfaces) {
      surface.markUnready();
      surface.recover(true);
    }
  };
}

export class GlassSurface {
  private context: CanvasRenderingContext2D;
  private shapes = new Map<HTMLElement, Shape>();
  private resize = new ResizeObserver(() => this.restyle());
  private visibility = new IntersectionObserver((entries) => {
    const entry = entries[entries.length - 1];
    if (!entry) return;
    this.visible = entry.isIntersecting;
    if (this.visible) {
      if (this.failed && !this.forcedColors && !this.forceCssEngine) this.recover(true);
      else this.invalidate();
    } else {
      this.clearRecoveryTimer();
      this.finishAppearance();
      if (this.materialTransition?.moving) {
        this.materialTransition.cancel();
        this.materialTransition = null;
        delete this.host.dataset.glassTransitioning;
      }
    }
  });
  private visible = true;
  private forced = true;
  private moved = false;
  private live = false;
  private connected = false;
  private failed = false;
  private fallbackKind: "none" | "waiting" | "transient" | "forced-colors" | "css" | "no-webgl" = "none";
  private recoveryTimer: ReturnType<typeof setTimeout> | null = null;
  private recoveryAttempts = 0;
  private lastRecoveryNudgeAt = 0;
  private retryCapture = false;
  private cachedBackdrop: Backdrop | null = null;
  private cachedBackdropRectKey = "";
  private backdropDirty = true;
  private readonly backdropReady = () => {
    if (this.forcedColors || this.forceCssEngine) return;
    this.clearRecoveryTimer();
    this.failed = false;
    this.backdropDirty = true;
    this.cachedBackdrop = null;
    this.invalidate();
  };
  private signature = "";
  private material = resolveMaterial();
  private lightColor: readonly [number, number, number] = [1, 1, 1];
  private reduced = false;
  private frame: Frame | null = null;
  private bounds: Frame | null = null;
  private stack: HTMLCanvasElement | null = null;
  private tint: readonly [number, number, number] = [1, 1, 1];
  private appear = new Spring(1, 120, 15);
  private settle: (() => void) | null = null;
  private boxes = new Float32Array(maxShapes * 4);
  private forms = new Float32Array(maxShapes * 4);
  private radii = new Float32Array(maxShapes * 4);
  private tints = new Float32Array(maxShapes * 4);
  private geometryAtlas: GeometryAtlas | null = null;
  private layer = 0;
  private analyzer: BackdropAnalyzer | null = null;
  private moreContrast = false;
  private reduceTransparency = false;
  private forcedColors = false;
  private forceCssEngine = false;
  private disabled = false;
  private writingInternalStyle = false;
  private stateObserver: MutationObserver | null = null;
  private readySettled: "webgl" | "css" | null = null;
  private readyResolvers: ((engine: "webgl" | "css") => void)[] = [];
  private lastDispatchedEngine: "webgl" | "css" | null = null;
  private adaptationTransition: AdaptiveTransition | null = null;
  private adaptationTarget: { base: Material; analysis: BackdropAnalysis; value: ReturnType<typeof adaptiveMaterial> } | null = null;
  private materialTransition: MaterialTransition | null = null;
  private naturalForeground: Rgb | null = null;
  private effectiveKey = "";
  private qualityTier: ResolvedQuality = "high";
  private renderQualityTier: ResolvedQuality = "high";
  private qualityMix = 1;
  private qualityAnim = 0;
  private qualityFrom = 1;
  private qualityTo = 1;
  private lastFrameMs = 0;
  private lastBackdrop: GlassInspection["backdrop"] = null;
  private lastBackdropImage: Backdrop["image"] | null = null;
  private lastOverlaps = 0;
  private lastFallbackReason: string | null = null;
  private lastCssTokens: MaterialLayer = {};
  private cssTokenSignature = "";
  private measuredHostRect: DOMRect | null = null;
  private measuredShapeRects = new Map<Shape, DOMRect>();
  private canvasStyleKey = "";
  private shadeEl: HTMLElement | null | undefined = undefined;
  private shadeStyleKey = "";
  private lastForeground = "";
  private touchBuf: [number, number, number] = [0, 0, 0];
  private rippleBuf: [number, number, number, number] = [0, 0, 0, 0];
  private effectBuf: [number, number, number, number] = [0, 0, 0, 0];
  private effectParamsBuf: [number, number, number, number] = [0, 0, 0, 0];
  private lightDirBuf: [number, number] = [0, 0];
  private readonly checkCssTokens = () => {
    if (!this.connected || this.writingInternalStyle) return;
    const isDisabled = this.host.hasAttribute("disabled") || this.host.getAttribute("aria-disabled") === "true";
    const sig = this.readCssTokenSignature();
    if (sig !== this.cssTokenSignature || isDisabled !== this.disabled) this.restyle();
  };
  private clickEffect = new ClickEffectController();
  private reactiveOptics: ReactiveOpticsController;
  private readonly onEffectDown = (event: PointerEvent) => {
    if (!this.connected || this.failed || this.forcedColors || this.disabled || !event.isPrimary) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const res = this.clickEffect.onPointerDown(event.clientX, event.clientY, this.reduced);
    if (res === "ripple") {
      if (this.reduced) return;
      const shape = this.shapes.get(this.host) ?? this.active();
      if (shape) {
        shape.rippleX = event.clientX;
        shape.rippleY = event.clientY;
        shape.rippleTime = 0;
        shape.rippleStrength = this.clickEffect.config.strength;
      }
      this.invalidate();
      return;
    }
    if (res === "triggered" || res === "cleared") {
      this.syncEffectState();
      this.invalidate();
    }
  };
  private readonly onEffectUp = () => {
    if (!this.connected || this.failed || this.forcedColors || this.disabled) return;
    if (this.clickEffect.onPointerUp(this.reduced)) {
      this.syncEffectState();
      this.invalidate();
    }
  };

  constructor(private host: HTMLElement, private canvas: HTMLCanvasElement, private options: GlassOptions = {}, private group = false) {
    this.context = canvas.getContext("2d")!;
    this.context.globalCompositeOperation = "copy";
    this.reactiveOptics = new ReactiveOpticsController(host, () => this.invalidate());
  }

  connect() {
    listen();
    this.connected = true;
    this.diagnostic("glassFallback", "Waiting for the first frame.");
    this.setEngine("css");
    this.failed = false;
    surfaces.add(this);
    this.visibility.observe(this.host);
    this.stateObserver = new MutationObserver(this.checkCssTokens);
    this.stateObserver.observe(this.host, {
      attributes: true,
      attributeFilter: ["class", "style", "disabled", "aria-disabled", "aria-selected", "aria-expanded", "aria-pressed", "aria-current", "data-state", "data-active"],
    });
    for (const type of ["pointerenter", "pointerleave", "pointerdown", "pointerup", "focusin", "focusout"] as const) {
      this.host.addEventListener(type, this.checkCssTokens);
    }
    this.host.addEventListener("pointerdown", this.onEffectDown);
    addEventListener("pointerup", this.onEffectUp);
    addEventListener("pointercancel", this.onEffectUp);
    addEventListener("blur", this.onEffectUp);
    if (!this.group) this.track(this.host);
    if (this.options.appear && this.appear.target === 1) {
      this.appear.snap(0);
      this.appear.target = 1;
    }
    this.restyle();
  }

  disconnect() {
    this.clearRecoveryTimer();
    this.recoveryAttempts = 0;
    this.fallbackKind = "none";
    this.visible = true;
    this.qualityAnim = 0;
    this.lastForeground = "";
    this.clickEffect.clear(true);
    this.cachedBackdrop = null;
    this.cachedBackdropRectKey = "";
    this.backdropDirty = true;
    this.adaptationTransition = null; this.adaptationTarget = null; this.naturalForeground = null;
    this.materialTransition?.cancel(); this.materialTransition = null;
    delete this.host.dataset.glassAdapting;
    delete this.host.dataset.glassTransitioning;
    delete this.host.dataset.glassReady;
    delete this.host.dataset.glassTone;
    delete this.host.dataset.glassQuality;
    delete this.host.dataset.glassQualityTransition;
    delete this.host.dataset.glassDisabled;
    delete this.host.dataset.glassEffectActive;
    delete this.host.dataset.glassFrozen;
    this.stateObserver?.disconnect();
    this.stateObserver = null;
    this.readySettled = null;
    this.lastDispatchedEngine = null;
    this.reactiveOptics.destroy();
    this.host.removeEventListener("pointerdown", this.onEffectDown);
    removeEventListener("pointerup", this.onEffectUp);
    removeEventListener("pointercancel", this.onEffectUp);
    removeEventListener("blur", this.onEffectUp);
    this.analyzer?.destroy(); this.analyzer = null;
    this.host.style.removeProperty("--glass-foreground");
    this.host.style.removeProperty("--glass-ink");
    this.clearCssFallbackVars();
    delete this.host.dataset.glassContrast;
    releaseBackdrop(this.backdropReady);
    if (this.stack) {
      Renderer.shared?.releaseTexture(this.stack);
      this.stack.width = this.stack.height = 0;
      this.stack = null;
    }
    if (this.geometryAtlas) {
      Renderer.shared?.releasePath(this.geometryAtlas.current);
      this.geometryAtlas = null;
    }
    for (const type of ["pointerenter", "pointerleave", "pointerdown", "pointerup", "focusin", "focusout"] as const) {
      this.host.removeEventListener(type, this.checkCssTokens);
    }
    this.connected = false;
    this.finishAppearance();
    this.clearFrame();
    this.lastBackdrop = null;
    this.lastBackdropImage = null;
    surfaces.delete(this);
    this.resize.disconnect();
    this.visibility.disconnect();
    for (const shape of this.shapes.values()) shape.detach();
    this.shapes.clear();
  }

  markUnready() {
    delete this.host.dataset.glassReady;
    for (const element of this.shapes.keys()) delete element.dataset.glassReady;
  }

  affectedByScroll(target: Element, box: Frame) {
    if (target.contains(this.host)) return true;
    return Boolean(this.frame && overlap(this.frame, box));
  }

  track(element: HTMLElement): boolean {
    if (this.shapes.has(element)) return true;
    if (this.shapes.size >= maxShapes) return false;
    const shape = new Shape(element, wake);
    shape.attach();
    this.shapes.set(element, shape);
    this.resize.observe(element);
    element.dataset.engine = this.host.dataset.engine ?? "webgl";
    if (this.connected) this.restyle();
    return true;
  }

  untrack(element: HTMLElement) {
    this.shapes.get(element)?.detach();
    this.shapes.delete(element);
    this.resize.unobserve(element);
    this.invalidate();
  }

  set(options: GlassOptions) {
    if ("source" in options && options.source !== this.options.source) {
      releaseBackdrop(this.backdropReady);
      this.retry();
    }
    this.options = { ...this.options, ...options };
    if (this.connected) this.restyle();
  }

  whenReady(): Promise<"webgl" | "css"> {
    if (this.readySettled) return Promise.resolve(this.readySettled);
    return new Promise<"webgl" | "css">((resolve) => {
      this.readyResolvers.push(resolve);
    });
  }

  private resolveReady(engine: "webgl" | "css") {
    this.readySettled = engine;
    if (!this.readyResolvers.length) return;
    const list = this.readyResolvers.splice(0);
    for (let i = 0; i < list.length; i++) list[i](engine);
  }

  show() {
    return this.transitionTo(1);
  }

  hide() {
    return this.transitionTo(0);
  }

  private effectOrigin(options?: { x?: number; y?: number }) {
    const rect = this.host.getBoundingClientRect();
    return {
      x: options?.x ?? rect.left + rect.width * 0.5,
      y: options?.y ?? rect.top + rect.height * 0.5,
    };
  }

  private syncEffectState() {
    const active = this.clickEffect.active;
    const kind = this.clickEffect.effectKind;
    this.host.toggleAttribute("data-glass-effect-active", active);
    this.host.toggleAttribute("data-glass-frozen", active && kind === "freeze");
    this.host.dispatchEvent(new CustomEvent("glass-effect", { detail: { effect: kind, active }, bubbles: true }));
  }

  triggerEffect(options?: { x?: number; y?: number; effect?: ClickEffectKind }) {
    if (this.disabled) return false;
    const { x, y } = this.effectOrigin(options);
    const kind = options?.effect ?? this.clickEffect.config.effect;
    if (kind === "ripple") {
      if (this.reduced) return false;
      const shape = this.shapes.get(this.host) ?? this.active();
      if (shape) {
        shape.rippleX = x;
        shape.rippleY = y;
        shape.rippleTime = 0;
        shape.rippleStrength = this.clickEffect.config.strength;
      }
      this.invalidate();
      return true;
    }
    const ok = this.clickEffect.trigger(x, y, kind, this.reduced);
    if (ok) {
      this.syncEffectState();
      this.invalidate();
    }
    return ok;
  }

  clearEffect() {
    this.clickEffect.clear(this.reduced);
    this.syncEffectState();
    this.invalidate();
  }

  toggleEffect(options?: { x?: number; y?: number; effect?: ClickEffectKind }) {
    if (this.disabled) return false;
    const { x, y } = this.effectOrigin(options);
    const active = this.clickEffect.toggle(x, y, options?.effect, this.reduced);
    this.syncEffectState();
    this.invalidate();
    return active;
  }

  freeze(options?: { x?: number; y?: number }) {
    return this.triggerEffect({ ...options, effect: "freeze" });
  }

  unfreeze() {
    this.clearEffect();
  }

  toggleFreeze(options?: { x?: number; y?: number }) {
    return this.toggleEffect({ ...options, effect: "freeze" });
  }

  bindOptics(binding: OpticsBinding) {
    return this.reactiveOptics.bind(binding);
  }

  transitionMaterial(target: string | MaterialLayer, options: MaterialTransitionOptions = {}) {
    const layer = typeof target === "string" ? getGlassTheme(target) : target;
    const from = this.materialTransition?.moving
      ? this.materialTransition.value
      : { material: this.material, tint: this.tint, lightColor: this.lightColor };
    this.options = { ...this.options, material: layer ? { ...layer } : {} };
    if (this.connected) this.restyle();
    if (this.material.adaptation === "off" || !this.material.adaptationStrength) {
      this.adaptationTransition = null;
      this.adaptationTarget = null;
      this.naturalForeground = null;
      delete this.host.dataset.glassAdapting;
      delete this.host.dataset.glassTone;
      delete this.host.dataset.glassContrast;
      if (this.material.foreground === "auto") {
        this.host.style.removeProperty("--glass-foreground");
        this.host.style.removeProperty("--glass-ink");
      }
    }
    const to = { material: this.material, tint: this.tint, lightColor: this.lightColor };
    if (this.reduced || this.forcedColors || this.failed || !this.connected || !this.visible || (options.duration ?? 320) <= 0) {
      this.materialTransition?.cancel();
      this.materialTransition = null;
      delete this.host.dataset.glassTransitioning;
      this.invalidate();
      return Promise.resolve();
    }
    this.materialTransition ??= new MaterialTransition(from);
    const promise = this.materialTransition.start(from, to, options);
    this.host.toggleAttribute("data-glass-transitioning", this.materialTransition.moving);
    this.invalidate();
    return promise;
  }

  private transitionTo(target: number) {
    this.resolveAppearance();
    this.appear.target = target;
    if (this.reduced || this.forcedColors || this.failed || !this.connected || !this.visible || this.appear.settled) {
      this.finishAppearance();
      this.invalidate();
      return Promise.resolve();
    }
    this.invalidate();
    return new Promise<void>((resolve) => { this.settle = resolve; });
  }

  private resolveAppearance() {
    this.settle?.();
    this.settle = null;
  }

  private setHostStyle(prop: string, value: string) {
    if (this.host.style.getPropertyValue(prop) === value) return;
    this.writingInternalStyle = true;
    this.host.style.setProperty(prop, value);
    this.writingInternalStyle = false;
  }

  private removeHostStyle(prop: string) {
    if (!this.host.style.getPropertyValue(prop)) return;
    this.writingInternalStyle = true;
    this.host.style.removeProperty(prop);
    this.writingInternalStyle = false;
  }

  private applyAppearance() {
    const hidden = this.appear.settled && this.appear.target === 0;
    this.host.toggleAttribute("data-glass-hidden", hidden);
    const visibility = appearanceRamp(this.appear.value, 0.24).toFixed(3);
    this.setHostStyle("--glass-visibility", visibility);
  }

  private finishAppearance() {
    this.appear.snap(this.appear.target);
    this.applyAppearance();
    this.resolveAppearance();
  }

  invalidate() {
    this.forced = true;
    if (this.connected) wake();
  }

  private clearRecoveryTimer() {
    if (this.recoveryTimer !== null) {
      clearTimeout(this.recoveryTimer);
      this.recoveryTimer = null;
    }
  }

  private scheduleRecovery(kind: "transient" | "no-webgl") {
    if (!this.connected || !this.visible || this.forcedColors) return;
    const maxAttempts = kind === "no-webgl" ? 3 : 6;
    if (this.recoveryAttempts >= maxAttempts) return;
    if (this.recoveryTimer !== null) return;
    const baseMs = kind === "no-webgl" ? 2000 : 250;
    const delay = Math.min(8000, baseMs * (1 << this.recoveryAttempts));
    this.recoveryAttempts++;
    this.recoveryTimer = setTimeout(() => {
      this.recoveryTimer = null;
      if (!this.connected || !this.visible || this.forcedColors) return;
      this.failed = false;
      this.retryCapture = true;
      this.invalidate();
    }, delay);
  }

  recover(forceCapture = false) {
    if (!this.connected || this.forcedColors || this.forceCssEngine) return;
    this.clearRecoveryTimer();
    this.recoveryAttempts = 0;
    this.failed = false;
    this.backdropDirty = true;
    this.cachedBackdrop = null;
    if (forceCapture) this.retryCapture = true;
    this.invalidate();
  }

  onPageVisible() {
    if (this.failed && !this.forcedColors && !this.forceCssEngine && this.visible) this.recover(true);
  }

  retry() {
    if (this.forcedColors || this.forceCssEngine) return;
    this.clearRecoveryTimer();
    this.recoveryAttempts = 0;
    this.retryCapture = true;
    this.backdropReady();
  }

  nudge() {
    if (this.forcedColors || this.forceCssEngine) return;
    this.backdropDirty = true;
    if (this.failed) {
      if (this.fallbackKind === "no-webgl" || this.fallbackKind === "forced-colors" || this.fallbackKind === "css") return;
      const now = performance.now();
      if (now - this.lastRecoveryNudgeAt < 300) return;
      this.lastRecoveryNudgeAt = now;
      this.clearRecoveryTimer();
      this.failed = false;
      this.moved = true;
      wake();
      return;
    }
    this.moved = true;
    wake();
  }

  get isTransitioningQuality() {
    return this.qualityAnim > 0;
  }

  private applyQualityTarget(next: ResolvedQuality) {
    const prev = this.qualityTier;
    this.qualityTier = next;
    if (this.host.dataset.glassQuality !== next) this.host.dataset.glassQuality = next;
    const targetMix = qualityToNumber(next);
    if (prev === next) {
      if (this.qualityAnim === 0) {
        this.renderQualityTier = next;
        this.qualityMix = targetMix;
      }
      return;
    }
    this.host.dispatchEvent(new CustomEvent("glass-quality", { detail: { quality: next, previous: prev }, bubbles: true }));
    if (!this.connected || !this.visible || this.reduced || this.signature === "") {
      this.renderQualityTier = next;
      this.qualityMix = targetMix;
      this.qualityAnim = 0;
      delete this.host.dataset.glassQualityTransition;
      return;
    }
    this.qualityFrom = this.qualityMix;
    this.qualityTo = targetMix;
    this.qualityAnim = 0.0001;
    this.host.dataset.glassQualityTransition = next;
  }

  syncQuality(allowIdle = false) {
    if (!this.connected || (!allowIdle && !this.moving && !this.live)) return;
    const raw = this.options.quality ?? parseQuality(getComputedStyle(this.host).getPropertyValue("--glass-quality").trim());
    const next = resolveQuality(raw, qualityMonitor.tier);
    if (next !== this.qualityTier) {
      this.applyQualityTarget(next);
      this.invalidate();
    }
  }

  private readCssTokenSignature(style = getComputedStyle(this.host)) {
    let sig = `${style.getPropertyValue("--glass-theme")}|${style.getPropertyValue("--glass-variant")}|${style.getPropertyValue("--glass-engine")}|${style.getPropertyValue("--glass-material")}|${style.getPropertyValue("--glass-quality")}|${style.getPropertyValue("--glass-tint")}|${style.getPropertyValue("--glass-light-color")}|${style.getPropertyValue("--glass-text-color")}|${style.getPropertyValue("--glass-adaptation")}|${style.getPropertyValue("--glass-dispersion-mode")}`;
    for (let i = 0; i < numericCssVars.length; i++) sig += `|${style.getPropertyValue(numericCssVars[i][1])}`;
    for (let i = 0; i < motionCssVars.length; i++) sig += `|${style.getPropertyValue(motionCssVars[i][1])}`;
    return sig;
  }

  restyle() {
    this.backdropDirty = true;
    const style = getComputedStyle(this.host);
    this.cssTokenSignature = this.readCssTokenSignature(style);
    const tokens: Record<string, unknown> = {};
    for (let i = 0; i < numericCssVars.length; i++) {
      const [key, cssVar] = numericCssVars[i];
      const value = style.getPropertyValue(cssVar);
      if (value) tokens[key] = readValue(key, value);
    }
    const variant = this.options.variant ?? parseVariant(this.host.getAttribute("variant") ?? style.getPropertyValue("--glass-variant").trim());
    const variantPreset = variant ? variantPresets[variant] : undefined;
    const themeName = style.getPropertyValue("--glass-theme").trim() || style.getPropertyValue("--glass-material").trim();
    const cssPreset = getGlassTheme(themeName);
    this.disabled = this.host.hasAttribute("disabled") || this.host.getAttribute("aria-disabled") === "true";
    this.host.toggleAttribute("data-glass-disabled", this.disabled);
    this.reduced = mqReducedMotion ? mqReducedMotion.matches : matchMedia("(prefers-reduced-motion: reduce)").matches;
    const cssQuality = parseQuality(style.getPropertyValue("--glass-quality").trim());
    this.applyQualityTarget(resolveQuality(this.options.quality ?? cssQuality, qualityMonitor.tier));
    const tint = style.getPropertyValue("--glass-tint").trim();
    if (tint) tokens.tint = tint;
    const lightColor = style.getPropertyValue("--glass-light-color").trim();
    if (lightColor) tokens.lightColor = lightColor;
    const foreground = style.getPropertyValue("--glass-text-color").trim();
    const adaptation = style.getPropertyValue("--glass-adaptation").trim();
    const dispersionMode = style.getPropertyValue("--glass-dispersion-mode").trim();
    if (foreground) tokens.foreground = foreground;
    if (adaptation) tokens.adaptation = adaptation;
    if (dispersionMode) tokens.dispersionMode = dispersionMode;
    this.lastCssTokens = stackLayers(cssPreset, tokens as MaterialLayer);
    const optionTheme = this.options.theme ? getGlassTheme(this.options.theme) : undefined;
    const baseMaterial = resolveMaterial(stackLayers(variantPreset?.material, getGlobalGlassThemeLayer(), sceneMaterial, scene, this.lastCssTokens, optionTheme, this.options.material));
    this.material = this.disabled
      ? { ...baseMaterial, glint: baseMaterial.glint * 0.55, light: baseMaterial.light * 0.65 }
      : baseMaterial;
    this.moreContrast = mqMoreContrast ? mqMoreContrast.matches : matchMedia("(prefers-contrast: more)").matches;
    this.reduceTransparency = mqReducedTransparency ? mqReducedTransparency.matches : matchMedia("(prefers-reduced-transparency: reduce)").matches;
    const forcedColors = mqForcedColors ? mqForcedColors.matches : matchMedia("(forced-colors: active)").matches;
    const engineMode = this.options.engine ?? parseEngineMode(this.host.getAttribute("engine") ?? style.getPropertyValue("--glass-engine").trim()) ?? "auto";
    const forceCss = engineMode === "css";
    if (forcedColors !== this.forcedColors || forceCss !== this.forceCssEngine) {
      this.clearRecoveryTimer();
      this.recoveryAttempts = 0;
      this.failed = false;
    }
    this.forcedColors = forcedColors;
    this.forceCssEngine = forceCss;
    if (forcedColors) this.fallBack("Forced colors are active.", "forced-colors");
    else if (forceCss) this.fallBack("CSS engine requested.", "css");
    else if (this.failed && this.fallbackKind === "transient") {
      this.clearRecoveryTimer();
      this.recoveryAttempts = 0;
      this.failed = false;
    }
    if (this.material.adaptation === "off" || !this.material.adaptationStrength) {
      this.analyzer?.destroy(); this.analyzer = null;
      delete this.host.dataset.glassContrast;
      delete this.host.dataset.glassTone;
      this.adaptationTarget = null;
      if (!this.adaptationTransition && this.material.foreground === "auto") {
        this.host.style.removeProperty("--glass-foreground");
        this.host.style.removeProperty("--glass-ink");
      }
    }
    if (!this.adaptationTransition) {
      if (this.material.foreground !== "auto") {
        this.host.style.setProperty("--glass-foreground", this.material.foreground);
        this.host.style.setProperty("--glass-ink", this.material.foreground);
      } else if (this.material.adaptation === "tint") {
        this.host.style.removeProperty("--glass-foreground");
        this.host.style.removeProperty("--glass-ink");
      }
    }
    this.layer = parseInt(style.zIndex) || 0;
    this.clickEffect.configure(readClickEffect(this.host, this.options.clickEffect, style));
    if (this.disabled) this.clickEffect.clear(true);
    this.reactiveOptics.setReduced(this.reduced || this.disabled);
    this.reactiveOptics.configure(readReactiveConfig(this.host, style));
    this.tint = resolveTint(this.material.tint);
    this.lightColor = resolveTint(this.material.lightColor);
    const base = resolveMotion(variantPreset?.motion, this.options.motion, readMotion(this.host, style));
    const hostTempo = this.host.getAttribute("tempo") as MotionTempo | null;
    for (const shape of this.shapes.values()) {
      const { element } = shape;
      const cs = element === this.host ? style : getComputedStyle(element);
      const motion = element === this.host ? base : resolveMotion(base, readMotion(element, cs));
      shape.motion = (this.reduced || this.disabled) ? { ...still, merge: motion.merge } : motion;
      shape.radius = cornerRadius(cs.borderTopLeftRadius, element.offsetWidth, element.offsetHeight);
      shape.radii = resolveRadii(
        [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius],
        element.offsetWidth,
        element.offsetHeight,
      );
      const childTint = element !== this.host ? (element.getAttribute("tint") ?? cs.getPropertyValue("--glass-tint").trim()) : "";
      shape.tint = childTint ? resolveTint(childTint) : undefined;
      shape.tempo = (element.getAttribute("tempo") as MotionTempo | null) ?? hostTempo;
      shape.geometry = readGeometry(element, this.options.geometry);
      shape.aspect = element.offsetWidth / Math.max(1, element.offsetHeight);
    }
    if (this.host.dataset.engine !== "webgl") this.syncCssFallbackVars();
    this.invalidate();
  }

  private get moving() {
    if (this.qualityAnim > 0) return true;
    if (this.materialTransition?.moving) return true;
    if (this.adaptationTransition?.moving) return true;
    if (this.clickEffect.moving) return true;
    if (this.reactiveOptics.moving) return true;
    if (!this.appear.settled) return true;
    for (const shape of this.shapes.values()) if (shape.moving || shape.pressed) return true;
    return false;
  }

  measure() {
    this.measuredHostRect = null;
    this.measuredShapeRects.clear();
    if (!this.visible || this.forcedColors || this.forceCssEngine || this.failed) return;
    if (!this.forced && !this.moved && !this.live && !this.moving) return;
    const hostRect = this.host.getBoundingClientRect();
    this.measuredHostRect = hostRect;
    for (const shape of this.shapes.values()) {
      this.measuredShapeRects.set(shape, shape.element === this.host ? hostRect : shape.element.getBoundingClientRect());
    }
  }

  update(dt: number) {
    if (!this.visible || this.forcedColors || this.forceCssEngine || this.failed) return false;
    if (!this.forced && !this.moved && !this.live && !this.moving) return false;

    if (!Renderer.shared) {
      this.fallBack("WebGL 2 is unavailable.", "no-webgl");
      return false;
    }
    if (Renderer.shared.isLost) {
      this.fallBack("WebGL context is lost — waiting for restore.", "waiting");
      return false;
    }
    const rect = this.measuredHostRect ?? this.host.getBoundingClientRect();
    const grow = this.signature !== "";
    for (const shape of this.shapes.values()) {
      const sRect = this.measuredShapeRects.get(shape) ?? (shape.element === this.host ? rect : shape.element.getBoundingClientRect());
      shape.read(sRect, this.moved, grow);
      shape.step(dt);
    }
    const wasEffectActive = this.clickEffect.active;
    this.clickEffect.step(dt);
    if (wasEffectActive !== this.clickEffect.active) this.syncEffectState();
    this.reactiveOptics.step(dt, this.reduced);
    if (this.qualityAnim > 0) {
      this.qualityAnim += dt / 0.36;
      if (this.qualityAnim >= 0.5 && this.renderQualityTier !== this.qualityTier) {
        this.renderQualityTier = this.qualityTier;
      }
      if (this.qualityAnim >= 1) {
        this.qualityAnim = 0;
        this.qualityMix = this.qualityTo;
        this.renderQualityTier = this.qualityTier;
        delete this.host.dataset.glassQualityTransition;
      } else {
        const t = this.qualityAnim;
        const eased = t * t * (3 - 2 * t);
        this.qualityMix = this.qualityFrom + (this.qualityTo - this.qualityFrom) * eased;
      }
    }
    const previousAppearance = this.appear.value;
    if (this.reduced) this.appear.snap(this.appear.target);
    else this.appear.step(dt);
    this.applyAppearance();
    const appearanceChanged = previousAppearance !== this.appear.value;

    const list = this.layout();
    if (!list.length) {
      this.finishAppearance();
      if (this.qualityAnim > 0) {
        this.qualityAnim = 0;
        this.qualityMix = this.qualityTo;
        this.renderQualityTier = this.qualityTier;
        delete this.host.dataset.glassQualityTransition;
      }
      return false;
    }
    const forced = this.forced;
    this.forced = false;
    let backdrop: Backdrop | null = null;
    const retryCapture = this.retryCapture;
    this.retryCapture = false;
    try {
      const rectKey = `${rect.left},${rect.top},${rect.width},${rect.height}`;
      const cached = this.cachedBackdrop;
      const canReuseBackdrop = Boolean(
        cached &&
        !this.backdropDirty &&
        !retryCapture &&
        !this.moved &&
        rectKey === this.cachedBackdropRectKey &&
        (!(cached.image instanceof Element) || cached.image.isConnected)
      );
      if (canReuseBackdrop) {
        backdrop = cached;
      } else {
        backdrop = resolveBackdrop(this.host, rect, this.options.source ?? "auto", this.backdropReady, retryCapture);
        this.cachedBackdrop = backdrop;
        this.cachedBackdropRectKey = rectKey;
        this.backdropDirty = false;
        this.diagnostic("glassBackdrop", backdrop ? `${backdrop.kind} ${backdrop.width}×${backdrop.height}` : "");
      }
      if (!backdrop) {
        this.fallBack("Waiting for the backdrop to load.", "waiting");
        return false;
      }
      this.live = this.options.live ?? (backdrop.live && backdrop.image instanceof HTMLVideoElement);
      const moving = this.moving;
      const signature = `${rect.left},${rect.top},${rect.width},${rect.height},${backdrop.map.x},${backdrop.map.y},${backdrop.map.w},${backdrop.map.h},${backdrop.version ?? ""}`;
      this.moved = false;
      if (!forced && !appearanceChanged && !moving && !this.live && signature === this.signature) return false;
      this.paint(backdrop, rect, list, dt, forced);
      this.signature = signature;
      this.clearRecoveryTimer();
      this.recoveryAttempts = 0;
      this.fallbackKind = "none";
      if (this.host.dataset.glassQuality !== this.qualityTier) this.host.dataset.glassQuality = this.qualityTier;
      delete this.host.dataset.glassFallback;
      this.setEngine("webgl");
      if (this.lastDispatchedEngine !== "webgl") {
        this.lastDispatchedEngine = "webgl";
        this.resolveReady("webgl");
        this.host.dispatchEvent(new CustomEvent("glass-ready", { detail: { engine: "webgl" }, bubbles: true }));
      }
      if (this.appear.settled) this.resolveAppearance();
    } catch (error) {
      if (!backdrop) this.diagnostic("glassBackdrop", "");
      this.fallBack(error instanceof Error ? error.message : String(error), "transient");
      return false;
    }
    return this.moving || this.live;
  }

  private layout() {
    const scale = 0.72 + 0.28 * Math.max(0, this.appear.value);
    const list: ShapeBox[] = [];
    for (const shape of this.shapes.values()) {
      const box = shape.box(scale);
      if (box.halfW > 0.5 && box.halfH > 0.5) list.push(box);
    }
    return list;
  }

  private active() {
    let best: Shape | null = null;
    for (const shape of this.shapes.values()) {
      if (!best || Math.abs(shape.pointerX.value) + Math.abs(shape.pointerY.value) + shape.glow.value > Math.abs(best.pointerX.value) + Math.abs(best.pointerY.value) + best.glow.value) best = shape;
    }
    return best;
  }

  private above(other: GlassSurface) {
    if (this.layer !== other.layer) return this.layer > other.layer;
    return Boolean(other.host.compareDocumentPosition(this.host) & Node.DOCUMENT_POSITION_FOLLOWING);
  }

  private layered(backdrop: Backdrop, frame: Frame, bounds: Frame, dpr: number): Backdrop {
    if (surfaces.size <= 1) {
      this.lastOverlaps = 0;
      return backdrop;
    }
    let under: GlassSurface[] | null = null;
    for (const other of surfaces) {
      if (other !== this && other.frame && other.bounds && overlap(other.bounds, bounds) && this.above(other)) {
        (under ??= []).push(other);
      }
    }
    this.lastOverlaps = under ? under.length : 0;
    if (!under) return backdrop;
    if (under.length > 1) under.sort((a, b) => (a.above(b) ? 1 : -1));
    const width = Math.round((frame.right - frame.left) * dpr);
    const height = Math.round((frame.bottom - frame.top) * dpr);
    this.stack ??= document.createElement("canvas");
    if (this.stack.width !== width || this.stack.height !== height) {
      this.stack.width = width;
      this.stack.height = height;
    }
    const context = this.stack.getContext("2d")!;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, frame.right - frame.left, frame.bottom - frame.top);
    const { map } = backdrop;
    context.drawImage(backdrop.image, map.x - frame.left, map.y - frame.top, map.w, map.h);
    const region = { x: frame.left, y: frame.top, w: frame.right - frame.left, h: frame.bottom - frame.top };
    for (const other of under) {
      const f = other.frame!;
      context.drawImage(other.canvas, f.left - frame.left, f.top - frame.top, f.right - f.left, f.bottom - f.top);
      paintElementContent(context, other.host, region);
    }
    return { kind: backdrop.kind, image: this.stack, width, height, live: true, map: region };
  }

  private paint(source: Backdrop, rect: DOMRect, list: ShapeBox[], dt: number, forced = false) {
    const paintStart = performance.now();
    this.lastBackdrop = { kind: source.kind, width: source.width, height: source.height, live: source.live };
    this.lastBackdropImage = source.image;
    const dprCap = this.renderQualityTier === "low" ? 1 : this.renderQualityTier === "medium" ? 1.5 : 2;
    const dpr = Math.min(devicePixelRatio || 1, dprCap);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      const bx0 = b.x - b.halfW, bx1 = b.x + b.halfW;
      const by0 = b.y - b.halfH, by1 = b.y + b.halfH;
      if (bx0 < minX) minX = bx0;
      if (by0 < minY) minY = by0;
      if (bx1 > maxX) maxX = bx1;
      if (by1 > maxY) maxY = by1;
    }
    const left = Math.floor(minX) - pad;
    const top = Math.floor(minY) - pad;
    const right = Math.ceil(maxX) + pad;
    const bottom = Math.ceil(maxY) + pad;
    const bounds = { left: Math.floor(minX), top: Math.floor(minY), right: Math.ceil(maxX), bottom: Math.ceil(maxY) };
    const frame = { left, top, right, bottom };
    const backdrop = this.layered(source, frame, bounds, dpr);
    let material = this.material, tint = this.tint, lightColor = this.lightColor;
    if (this.materialTransition?.moving) {
      const stepped = this.materialTransition.step(dt);
      material = stepped.material;
      tint = stepped.tint;
      lightColor = stepped.lightColor;
      this.host.toggleAttribute("data-glass-transitioning", this.materialTransition.moving);
      if (!this.materialTransition.moving) this.materialTransition = null;
    }
    const adaptive = material.adaptation !== "off" && material.adaptationStrength > 0;
    if (adaptive || this.adaptationTransition) this.naturalForeground ??= resolveTint(getComputedStyle(this.host).color);
    const baseAppearance: AdaptiveAppearance = { tint, transparency: material.transparency, frost: material.frost, foreground: material.foreground === "auto" ? this.naturalForeground ?? [0, 0, 0] : resolveTint(material.foreground) };
    let target = baseAppearance;
    if (adaptive) {
      this.analyzer ??= new BackdropAnalyzer(() => this.invalidate());
      const analysis = this.analyzer.sample(backdrop, rect, prefersDark(), this.live || forced);
      if (analysis) {
        if (this.adaptationTarget?.base !== material || this.adaptationTarget.analysis !== analysis) this.adaptationTarget = { base: material, analysis, value: adaptiveMaterial(material, analysis, tint, material.foreground === "auto" ? null : resolveTint(material.foreground), this.moreContrast, this.reduceTransparency) };
        const result = this.adaptationTarget.value;
        target = { tint: result.tint, transparency: result.material.transparency, frost: result.material.frost, foreground: material.adaptation === "tint" ? baseAppearance.foreground : result.foreground };
        const contrastStr = result.contrast.toFixed(2);
        if (this.host.dataset.glassContrast !== contrastStr) this.host.dataset.glassContrast = contrastStr;
        const tone = analysis.dark ? "dark" : "light";
        if (this.host.dataset.glassTone !== tone) this.host.dataset.glassTone = tone;
      }
    }
    if (adaptive) this.adaptationTransition ??= new AdaptiveTransition(baseAppearance);
    if (this.adaptationTransition) {
      const value = this.adaptationTransition.step(target, dt, this.reduced ? 0 : material.adaptationDuration);
      tint = value.tint;
      material = { ...material, transparency: value.transparency, frost: value.frost };
      const [fr, fgC, fb] = value.foreground;
      const fg = `rgb(${Math.round(fr * 255)} ${Math.round(fgC * 255)} ${Math.round(fb * 255)})`;
      if (fg !== this.lastForeground) {
        this.lastForeground = fg;
        this.setHostStyle("--glass-foreground", fg);
        this.setHostStyle("--glass-ink", fg);
      }
      this.host.toggleAttribute("data-glass-adapting", this.adaptationTransition.moving);
      if (!adaptive && !this.adaptationTransition.moving) {
        this.adaptationTransition = null; this.naturalForeground = null;
        this.lastForeground = "";
        delete this.host.dataset.glassTone;
        if (material.foreground === "auto") {
          this.removeHostStyle("--glass-foreground");
          this.removeHostStyle("--glass-ink");
        }
      }
    }
    const canvasW = Math.round((right - left) * dpr);
    const canvasH = Math.round((bottom - top) * dpr);
    if (this.canvas.width !== canvasW || this.canvas.height !== canvasH) {
      this.canvas.width = canvasW;
      this.canvas.height = canvasH;
      this.context.globalCompositeOperation = "copy";
    }
    const cssLeft = left - rect.left;
    const cssTop = top - rect.top;
    const cssW = right - left;
    const cssH = bottom - top;
    const styleKey = `${cssLeft},${cssTop},${cssW},${cssH}`;
    if (styleKey !== this.canvasStyleKey) {
      this.canvasStyleKey = styleKey;
      this.canvas.style.left = `${cssLeft}px`;
      this.canvas.style.top = `${cssTop}px`;
      this.canvas.style.width = `${cssW}px`;
      this.canvas.style.height = `${cssH}px`;
    }

    if (this.host.dataset.engine !== "webgl" && list.length === 1) {
      if (this.shadeEl === undefined) this.shadeEl = this.host.shadowRoot?.querySelector<HTMLElement>(".shade") ?? null;
      const shade = this.shadeEl;
      if (shade) {
        const [box] = list;
        const hidden = box.geometry.shape === "path" || box.geometry.shape === "superellipse";
        const isCircle = box.geometry.shape === "circle";
        const half = isCircle ? Math.min(box.halfW, box.halfH) : 0;
        const sx = isCircle ? box.x - half - rect.left : box.x - box.halfW - rect.left;
        const sy = isCircle ? box.y - half - rect.top : box.y - box.halfH - rect.top;
        const sw = isCircle ? half * 2 : box.halfW * 2;
        const sh = isCircle ? half * 2 : box.halfH * 2;
        const br = isCircle || box.geometry.shape === "ellipse" ? "50%" : "";
        const sKey = `${hidden ? 1 : 0}|${br}|${sx},${sy},${sw},${sh}`;
        if (sKey !== this.shadeStyleKey) {
          this.shadeStyleKey = sKey;
          shade.hidden = hidden;
          shade.style.borderRadius = br;
          shade.style.inset = "auto";
          shade.style.left = `${sx}px`;
          shade.style.top = `${sy}px`;
          shade.style.width = `${sw}px`;
          shade.style.height = `${sh}px`;
        }
      }
    }

    let peak = Infinity;
    let hasPath = false;
    for (let index = 0; index < list.length; index++) {
      const box = list[index];
      const o = index * 4;
      this.boxes[o] = (box.x - left) * dpr;
      this.boxes[o + 1] = (box.y - top) * dpr;
      this.boxes[o + 2] = box.halfW * dpr;
      this.boxes[o + 3] = box.halfH * dpr;
      const geometry = box.geometry;
      if (geometry.shape === "path") hasPath = true;
      this.forms[o] = box.radius * dpr;
      this.forms[o + 1] = box.join * dpr;
      this.forms[o + 2] = shapeCodes[geometry.shape];
      this.forms[o + 3] = geometry.shape === "path" ? box.aspect : geometry.curvature;
      this.radii[o] = box.radii[0] * dpr;
      this.radii[o + 1] = box.radii[1] * dpr;
      this.radii[o + 2] = box.radii[2] * dpr;
      this.radii[o + 3] = box.radii[3] * dpr;
      const st = box.tint ?? tint;
      this.tints[o] = st[0];
      this.tints[o + 1] = st[1];
      this.tints[o + 2] = st[2];
      this.tints[o + 3] = box.glow;
      const p = (geometry.shape === "rounded-rect" ? softPeak(box.halfW, box.halfH, box.radius) : Math.min(box.halfW, box.halfH)) * dpr;
      if (p < peak) peak = p;
    }
    const paths = hasPath ? (this.geometryAtlas ??= new GeometryAtlas()).update(list) : undefined;

    const shape = this.active();
    let rippleShape: Shape | null = null;
    for (const candidate of this.shapes.values()) {
      if (candidate.rippleTime >= 0 && (!rippleShape || candidate.rippleTime < rippleShape.rippleTime)) rippleShape = candidate;
    }
    material = this.reactiveOptics.apply(material, this.reduced);
    const follow = shape?.motion.follow ?? 0;
    const [baseX, baseY] = lightVector(material.lightAngle);
    const x = baseX + (shape?.pointerX.value ?? 0) * follow;
    const y = baseY + (shape?.pointerY.value ?? 0) * follow;
    const length = Math.hypot(x, y) || 1;
    const strength = (shape?.glow.value ?? 0) * (shape?.motion.glow ?? 0) * 2;
    const { origin, perPixel } = uvTransform({ left, top }, backdrop.map, 1, 1, dpr);
    const eff = this.clickEffect.uniforms();
    const effMaxR = Math.hypot(right - left, bottom - top) * dpr;

    this.touchBuf[0] = ((shape?.touchX ?? 0) - left) * dpr;
    this.touchBuf[1] = ((shape?.touchY ?? 0) - top) * dpr;
    this.touchBuf[2] = strength;
    this.lightDirBuf[0] = x / length;
    this.lightDirBuf[1] = y / length;
    let ripple: readonly [number, number, number, number] | undefined;
    if (rippleShape) {
      this.rippleBuf[0] = (rippleShape.rippleX - left) * dpr;
      this.rippleBuf[1] = (rippleShape.rippleY - top) * dpr;
      this.rippleBuf[2] = rippleShape.rippleTime;
      this.rippleBuf[3] = rippleShape.rippleStrength;
      ripple = this.rippleBuf;
    }
    let effect: readonly [number, number, number, number] | undefined;
    let effectParams: readonly [number, number, number, number] | undefined;
    if (eff) {
      this.effectBuf[0] = (eff.originX - left) * dpr;
      this.effectBuf[1] = (eff.originY - top) * dpr;
      this.effectBuf[2] = eff.progress;
      this.effectBuf[3] = eff.strength;
      effect = this.effectBuf;
      this.effectParamsBuf[0] = eff.kind;
      this.effectParamsBuf[1] = eff.grain;
      this.effectParamsBuf[2] = effMaxR;
      this.effectParamsBuf[3] = Math.round(eff.width * 100) + Math.round(eff.spread * 100) * 1000;
      effectParams = this.effectParamsBuf;
    } else if (rippleShape) {
      this.effectParamsBuf[0] = 0;
      this.effectParamsBuf[1] = 0;
      this.effectParamsBuf[2] = effMaxR;
      this.effectParamsBuf[3] = Math.round(this.clickEffect.config.width * 100) + Math.round(this.clickEffect.config.spread * 100) * 1000;
      effectParams = this.effectParamsBuf;
    }

    Renderer.shared!.draw({
      target: this.context,
      backdrop,
      width: canvasW,
      height: canvasH,
      pad: pad * dpr,
      boxes: this.boxes,
      forms: this.forms,
      radii: this.radii,
      tints: this.tints,
      paths,
      count: list.length,
      peak: Math.max(peak, 1),
      lensing: appearanceRamp(this.appear.value, 1),
      visibility: appearanceRamp(this.appear.value, 0.24),
      touch: this.touchBuf,
      ripple,
      effect,
      effectParams,
      effectTint: eff ? eff.tint : (rippleShape ? this.clickEffect.rippleTint() : undefined),
      dpr,
      uvOrigin: origin,
      uvPerPixel: perPixel,
      lightDir: this.lightDirBuf,
      tint,
      lightColor,
      material,
      diagnostic: debugCodes[parseDebugMode(this.options.debug)],
      lowQuality: this.renderQualityTier === "low",
      blurLimit: this.renderQualityTier === "low" ? 512 : this.renderQualityTier === "medium" ? 768 : 1024,
      qualityMix: this.qualityMix,
      qualityPulse: this.qualityAnim > 0 ? Math.sin(this.qualityAnim * Math.PI) : 0,
    });
    this.lastFrameMs = +(performance.now() - paintStart).toFixed(2);
    this.lastFallbackReason = null;
    const effKey = `${material.frost}|${material.depth}|${material.refraction}|${material.glint}|${material.reflection}|${material.adaptation}`;
    if (effKey !== this.effectiveKey) {
      this.effectiveKey = effKey;
      this.diagnostic("glassEffective", JSON.stringify({ frost: material.frost, depth: material.depth, refraction: material.refraction, glint: material.glint, reflection: material.reflection, adaptation: material.adaptation }));
    }
    this.frame = frame;
    this.bounds = bounds;
    for (const other of surfaces) {
      if (other !== this && other.bounds && overlap(other.bounds, bounds) && other.above(this)) other.invalidate();
    }
  }

  private diagnostic(key: string, value: string) {
    if (this.host.dataset[key] !== value) this.host.dataset[key] = value;
  }

  private clearFrame() {
    const bounds = this.bounds;
    this.frame = null;
    this.bounds = null;
    this.signature = "";
    if (!bounds) return;
    for (const other of surfaces) {
      if (other !== this && other.bounds && overlap(other.bounds, bounds) && other.above(this)) other.invalidate();
    }
  }

  private syncCssFallbackVars() {
    if (this.forcedColors) return;
    const vars = computeCssFallbackVars(this.material, this.tint, this.lightColor);
    this.writingInternalStyle = true;
    const s = this.host.style;
    for (const [k, v] of Object.entries(vars)) {
      if (s.getPropertyValue(k) !== v) s.setProperty(k, v);
    }
    this.writingInternalStyle = false;
  }

  private clearCssFallbackVars() {
    this.writingInternalStyle = true;
    const s = this.host.style;
    for (const k of ["--_glass-fb-bg", "--_glass-fb-sheen", "--_glass-fb-blur", "--_glass-fb-saturate", "--_glass-fb-brightness", "--_glass-fb-highlight", "--_glass-fb-edge", "--_glass-fb-edge-w", "--_glass-fb-shadow"]) {
      s.removeProperty(k);
    }
    this.writingInternalStyle = false;
  }

  private setEngine(engine: "webgl" | "css") {
    this.diagnostic("engine", engine);
    if (engine === "webgl") {
      this.host.dataset.glassReady = "";
      this.clearCssFallbackVars();
    } else {
      delete this.host.dataset.glassReady;
      this.syncCssFallbackVars();
    }
    for (const element of this.shapes.keys()) {
      if (element.dataset.engine !== engine) element.dataset.engine = engine;
      if (engine === "webgl") element.dataset.glassReady = "";
      else delete element.dataset.glassReady;
    }
    this.canvas.hidden = engine === "css";
  }

  private fallBack(reason: string, kind: "waiting" | "transient" | "forced-colors" | "css" | "no-webgl" = "transient") {
    this.failed = true;
    this.fallbackKind = kind;
    this.cachedBackdrop = null;
    this.backdropDirty = true;
    this.lastFallbackReason = reason;
    this.finishAppearance();
    this.clearFrame();
    this.analyzer?.destroy(); this.analyzer = null;
    this.adaptationTransition = null; this.adaptationTarget = null; this.naturalForeground = null;
    this.lastForeground = "";
    this.materialTransition?.cancel(); this.materialTransition = null;
    delete this.host.dataset.glassAdapting;
    delete this.host.dataset.glassTransitioning;
    delete this.host.dataset.glassContrast;
    delete this.host.dataset.glassTone;
    delete this.host.dataset.glassQuality;
    delete this.host.dataset.glassQualityTransition;
    delete this.host.dataset.glassEffectActive;
    delete this.host.dataset.glassFrozen;
    delete this.host.dataset.glassEffective;
    delete this.host.dataset.glassReady;
    if (this.material.foreground === "auto") {
      this.host.style.removeProperty("--glass-foreground");
      this.host.style.removeProperty("--glass-ink");
    }
    this.diagnostic("glassFallback", reason);
    this.setEngine("css");
    if (kind !== "waiting") {
      this.resolveReady("css");
      if (this.lastDispatchedEngine !== "css") {
        this.lastDispatchedEngine = "css";
        this.host.dispatchEvent(new CustomEvent("glass-fallback", { detail: { reason, kind }, bubbles: true }));
      }
    }
    if (kind === "transient" || kind === "no-webgl") this.scheduleRecovery(kind);
  }

  inspect(): GlassInspection {
    const m = this.material;
    const debug = parseDebugMode(this.options.debug);
    const skippedEffects: string[] = [];
    if (m.frost <= 0) skippedEffects.push("frost (0)");
    if (m.dispersion <= 0) skippedEffects.push("dispersion (0)");
    else if (this.qualityTier === "low") skippedEffects.push("7-tap spectral dispersion (low quality)");
    if (m.reflection <= 0) skippedEffects.push("reflection (0)");
    if (m.envLight <= 0) skippedEffects.push("envLight (0)");
    if (m.dynamicRefraction <= 0) skippedEffects.push("dynamicRefraction (0)");
    if (m.adaptation === "off" || m.adaptationStrength <= 0) skippedEffects.push("adaptation (off)");
    if (this.reduced) skippedEffects.push("motion springs & transitions (prefers-reduced-motion)");

    const issues: string[] = [];
    const engine = this.host.dataset.engine === "webgl" ? "webgl" : "css";
    if (engine === "css") issues.push(this.lastFallbackReason ? `CSS fallback active: ${this.lastFallbackReason}` : "CSS fallback active");
    if (!this.lastBackdrop) issues.push("No backdrop sampled yet");
    const hostStyle = getComputedStyle(this.host);
    if (engine === "webgl") {
      if (hostStyle.overflowX === "hidden" || hostStyle.overflowY === "hidden" || hostStyle.overflowX === "clip" || hostStyle.overflowY === "clip") {
        issues.push("Host has overflow: hidden/clip — clips outer glass shadow & bloom");
      }
      const bf = hostStyle.backdropFilter || (hostStyle as unknown as { webkitBackdropFilter?: string }).webkitBackdropFilter || "none";
      if (bf && bf !== "none") {
        issues.push(`Host has CSS backdrop-filter (${bf}) alongside WebGL — causes double blur`);
      }
      const bgMatch = /rgba?\(\s*\d+[\s,]+\d+[\s,]+\d+(?:[\s,/]+([\d.]+))?\s*\)/.exec(hostStyle.backgroundColor);
      const bgAlpha = bgMatch ? (bgMatch[1] !== undefined ? parseFloat(bgMatch[1]) : 1) : 0;
      if (bgAlpha > 0.15) {
        issues.push(`Host has opaque background (${hostStyle.backgroundColor}) — may obscure refraction`);
      }
    }
    let ancestor = this.host.parentElement;
    for (let depthCheck = 0; ancestor && depthCheck < 4; depthCheck++, ancestor = ancestor.parentElement) {
      const aStyle = getComputedStyle(ancestor);
      if (aStyle.filter && aStyle.filter !== "none") {
        issues.push(`Ancestor <${ancestor.tagName.toLowerCase()}> has CSS filter — may shift or blur backdrop`);
        break;
      }
    }
    if (this.bounds) {
      const bw = this.bounds.right - this.bounds.left;
      const bh = this.bounds.bottom - this.bounds.top;
      if (bw <= 1 || bh <= 1) issues.push("Element has collapsed or zero-size bounds");
      else if (m.depth > Math.min(bw, bh) * 0.5) issues.push(`Bevel depth (${Math.round(m.depth)}px) exceeds half element size (${Math.round(Math.min(bw, bh) / 2)}px)`);
    }
    const contrastVal = Number(this.host.dataset.glassContrast);
    if (this.host.dataset.glassContrast && Number.isFinite(contrastVal) && contrastVal < 4.5) {
      issues.push(`Sampled text contrast (${contrastVal.toFixed(2)}:1) is below WCAG AA 4.5:1`);
    }
    if (this.lastOverlaps >= 4) issues.push(`High overlap depth (${this.lastOverlaps} lower glass surfaces)`);

    const materialSources: Partial<Record<keyof Material, "scene" | "css" | "local">> = {};
    const sceneCombined = stackLayers(getGlobalGlassThemeLayer(), sceneMaterial, scene);
    const localLayer = stackLayers(this.options.theme ? getGlassTheme(this.options.theme) : undefined, this.options.material);
    for (const key of Object.keys(m) as (keyof Material)[]) {
      if (localLayer[key] !== undefined && localLayer[key] !== "inherit") materialSources[key] = "local";
      else if (this.lastCssTokens[key] !== undefined && this.lastCssTokens[key] !== "inherit") materialSources[key] = "css";
      else if (sceneCombined[key] !== undefined && sceneCombined[key] !== "inherit") materialSources[key] = "scene";
    }

    return {
      engine,
      ready: this.host.hasAttribute("data-glass-ready"),
      fallbackReason: engine === "css" ? this.lastFallbackReason : null,
      quality: this.qualityTier,
      debug,
      layer: this.layer,
      backdrop: this.lastBackdrop ? { ...this.lastBackdrop } : null,
      backdropImage: this.lastBackdropImage,
      material: { ...m },
      materialSources,
      skippedEffects,
      issues,
      lastFrameMs: this.lastFrameMs,
      overlaps: this.lastOverlaps,
    };
  }
}

export function placeCanvas(canvas: HTMLCanvasElement) {
  Object.assign(canvas.style, { position: "absolute", pointerEvents: "none", zIndex: "0" });
}

export function attachGlass(host: HTMLElement, options: GlassOptions = {}) {
  const canvas = document.createElement("canvas");
  placeCanvas(canvas);
  if (getComputedStyle(host).position === "static") host.style.position = "relative";
  host.style.isolation = "isolate";
  host.prepend(canvas);
  const surface = new GlassSurface(host, canvas, options);
  surface.connect();
  return {
    set: (next: GlassOptions) => surface.set(next),
    refresh: () => surface.restyle(),
    invalidate: () => surface.retry(),
    whenReady: () => surface.whenReady(),
    show: () => surface.show(),
    hide: () => surface.hide(),
    transitionTo: (target: string | MaterialLayer, options?: MaterialTransitionOptions) => surface.transitionMaterial(target, options),
    triggerEffect: (opts?: { x?: number; y?: number; effect?: ClickEffectKind }) => surface.triggerEffect(opts),
    clearEffect: () => surface.clearEffect(),
    toggleEffect: (opts?: { x?: number; y?: number; effect?: ClickEffectKind }) => surface.toggleEffect(opts),
    freeze: (opts?: { x?: number; y?: number }) => surface.freeze(opts),
    unfreeze: () => surface.unfreeze(),
    toggleFreeze: (opts?: { x?: number; y?: number }) => surface.toggleFreeze(opts),
    bindOptics: (binding: OpticsBinding) => surface.bindOptics(binding),
    inspect: () => surface.inspect(),
    destroy: () => {
      surface.disconnect();
      canvas.remove();
    },
  };
}
