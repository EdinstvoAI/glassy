import type { GlassSource } from "./backdrop.js";
import type { ClickEffectKind } from "./effects.js";
import { motionKeys } from "./interaction.js";
import { type GlassVariant, type MaterialLayer, kebab, numericKeys, parseVariant, readValue, stackLayers } from "./material.js";
import type { MaterialTransitionOptions } from "./material-transition.js";
import { parseQuality } from "./quality.js";
import type { OpticsBinding } from "./reactive.js";
import { GlassSurface, parseDebugMode, parseEngineMode, placeCanvas, readMotion } from "./surface.js";
import { getGlassTheme } from "./themes.js";
import { readGeometry, resolveGeometry, type GeometryLayer } from "./geometry.js";

const Base = (globalThis.HTMLElement ?? class {}) as typeof HTMLElement;

let sharedSheet: CSSStyleSheet | null | undefined;
function getSharedSheet(text: string): CSSStyleSheet | null {
  if (sharedSheet !== undefined) return sharedSheet;
  try {
    if (typeof CSSStyleSheet !== "undefined" && "replaceSync" in CSSStyleSheet.prototype) {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(text);
      sharedSheet = sheet;
      return sheet;
    }
  } catch {
    // Fall back to per-shadow <style> in environments without constructable stylesheets
  }
  sharedSheet = null;
  return null;
}

const css = `
:host {
  display: inline-block;
  position: relative;
  isolation: isolate;
  border-radius: var(--glass-radius, 24px);
  transition: background-color 200ms ease, box-shadow 200ms ease;
}
.shade {
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  box-shadow: var(--glass-shadow, 0 8px 32px rgb(0 0 0 / .1));
  opacity: var(--glass-visibility, 1);
  pointer-events: none;
}
:host([data-grouped]) .shade,
:host([data-glass-group]) .shade,
:host([data-glass-ready]) .shade {
  display: none;
}
:host(:not([data-glass-ready])) {
  background-color: var(--_glass-fb-bg, var(--glass-fallback, rgb(252 252 254 / .24)));
  background-image: var(--_glass-fb-sheen, var(--glass-sheen, linear-gradient(155deg, rgb(255 255 255 / .22) 0%, rgb(255 255 255 / .05) 42%, rgb(255 255 255 / 0) 100%)));
  box-shadow:
    var(--_glass-fb-shadow, var(--glass-shadow, 0 1px 2px rgb(0 0 0 / .06), 0 10px 28px -4px rgb(0 0 0 / .14))),
    inset 0 0.5px 0 0 var(--_glass-fb-highlight, var(--glass-highlight, rgb(255 255 255 / .55))),
    inset 0 0 0 var(--_glass-fb-edge-w, 0.5px) var(--_glass-fb-edge, var(--glass-edge, rgb(255 255 255 / .36)));
  -webkit-backdrop-filter: blur(var(--_glass-fb-blur, var(--glass-blur, 14px))) saturate(var(--_glass-fb-saturate, var(--glass-saturate, 1.45))) brightness(var(--_glass-fb-brightness, 1));
  backdrop-filter: blur(var(--_glass-fb-blur, var(--glass-blur, 14px))) saturate(var(--_glass-fb-saturate, var(--glass-saturate, 1.45))) brightness(var(--_glass-fb-brightness, 1));
}
:host([data-glass-disabled]),
:host([disabled]),
:host([aria-disabled="true"]) {
  opacity: .56;
  cursor: not-allowed;
}
:host([data-grouped][data-engine="webgl"]) {
  background: none;
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
}
:host([data-grouped]) > canvas {
  display: none;
}
:host([data-glass-group]) {
  display: block;
  border-radius: 0;
  background: none;
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
}
.content {
  display: block;
  position: relative;
  z-index: 1;
  border-radius: inherit;
  scale: var(--glass-scale, 1);
  color: var(--glass-foreground, var(--glass-ink, inherit));
}
:host([data-glass-hidden]) {
  visibility: hidden;
}
@media (forced-colors: active) {
  :host([data-engine]) {
    background: Canvas;
    border: 1px solid CanvasText;
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
  :host([data-glass-group]) { background: none; border: 0; }
  canvas, .shade { display: none; }
  .content { color: CanvasText; }
}
`;

const materialAttributes = new Map(numericKeys.map((key) => [kebab(key), key]));

export class EdinstvoGlass extends Base {
  static observedAttributes = ["source", "live", "material", "theme", "variant", "engine", "disabled", "quality", "debug", "click-effect", "click-mode", "effect-strength", "effect-duration", "effect-grain", "effect-width", "effect-spread", "effect-tint", "freeze", "freeze-frost", "freeze-duration", "freeze-grain", "freeze-tint", "reactive", "reactive-strength", "tint", "light-color", "adaptation", "foreground", "dispersion-mode", "shape", "curvature", "path", "view-box", "fill-rule", "appear", "layer", "tempo", ...motionKeys, ...materialAttributes.keys()];

  protected surface: GlassSurface;
  private group: EdinstvoGlassGroup | null = null;
  private parentGroup: EdinstvoGlassGroup | null = null;
  private standing = false;
  private ready = false;
  private sourceValue: GlassSource | undefined;
  private materialValue: MaterialLayer | undefined;
  private geometryValue: GeometryLayer | undefined;

  constructor() {
    super();
    const root = this.attachShadow({ mode: "open" });
    const sheet = getSharedSheet(css);
    const canvas = document.createElement("canvas");
    canvas.setAttribute("part", "glass");
    placeCanvas(canvas);
    const shade = document.createElement("i");
    shade.className = "shade";
    const content = document.createElement("span");
    content.className = "content";
    content.setAttribute("part", "content");
    content.append(document.createElement("slot"));
    let adopted = false;
    if (sheet && "adoptedStyleSheets" in root) {
      try {
        root.adoptedStyleSheets = [sheet];
        adopted = true;
      } catch {
        // Cross-document adoption can throw NotAllowedError; fall back to <style>
      }
    }
    if (adopted) {
      root.append(shade, canvas, content);
    } else {
      const style = document.createElement("style");
      style.textContent = css;
      root.append(style, shade, canvas, content);
    }
    this.surface = new GlassSurface(this, canvas, {}, this.isGroup);
  }

  protected get isGroup() {
    return false;
  }

  connectedCallback() {
    this.parentGroup = this.parentElement?.closest<EdinstvoGlassGroup>("[data-glass-group]") ?? null;
    this.ready = true;
    this.place();
  }

  disconnectedCallback() {
    this.ready = false;
    if (this.group) this.leave();
    if (this.standing) this.surface.disconnect();
    this.standing = false;
  }

  private leave() {
    this.group?.release(this);
    this.group = null;
    delete this.dataset.grouped;
  }

  place() {
    const parent = this.parentGroup;
    const reach = parent ? parseFloat(this.getAttribute("merge") ?? parent.getAttribute("merge") ?? "0") : 0;
    if (parent && reach > 0) {
      if (!this.group) {
        if (parent.adopt(this)) {
          if (this.standing) this.surface.disconnect();
          this.standing = false;
          this.dataset.grouped = "";
          this.group = parent;
          parent.refresh();
          return;
        }
      } else {
        if (this.standing) this.surface.disconnect();
        this.standing = false;
        parent.refresh();
        return;
      }
    }
    if (this.group) this.leave();
    this.sync();
    if (!this.standing) this.surface.connect();
    this.standing = true;
  }

  show() {
    return this.surface.show();
  }

  hide() {
    return this.surface.hide();
  }

  whenReady(): Promise<"webgl" | "css"> {
    return this.group ? this.group.whenReady() : this.surface.whenReady();
  }

  refresh() {
    this.surface.restyle();
  }

  /** Smoothly glides this glass element (e.g. a sliding tab indicator) to match a target element's bounds. */
  snapTo(target: Element | null, options?: { inset?: number }) {
    if (!target) return false;
    const parent = (this.offsetParent as HTMLElement | null) ?? this.parentElement;
    if (!parent) return false;
    const tRect = target.getBoundingClientRect();
    const pRect = parent.getBoundingClientRect();
    const inset = options?.inset ?? 0;
    const x = tRect.left - pRect.left - parent.clientLeft + parent.scrollLeft + inset;
    const y = tRect.top - pRect.top - parent.clientTop + parent.scrollTop + inset;
    this.style.left = `${x}px`;
    this.style.top = `${y}px`;
    this.style.width = `${Math.max(0, tRect.width - inset * 2)}px`;
    this.style.height = `${Math.max(0, tRect.height - inset * 2)}px`;
    if (this.group) this.group.refresh();
    else this.surface.invalidate();
    return true;
  }

  transitionTo(target: string | MaterialLayer, options?: MaterialTransitionOptions) {
    const layer = typeof target === "string" ? getGlassTheme(target) : target;
    const next = stackLayers(this.composeMaterial(), layer);
    this.materialValue = next;
    return this.surface.transitionMaterial(next, options);
  }

  inspect() {
    return this.surface.inspect();
  }

  triggerEffect(options?: { x?: number; y?: number; effect?: ClickEffectKind }) {
    return this.surface.triggerEffect(options);
  }

  clearEffect() {
    this.surface.clearEffect();
  }

  toggleEffect(options?: { x?: number; y?: number; effect?: ClickEffectKind }) {
    return this.surface.toggleEffect(options);
  }

  freeze(options?: { x?: number; y?: number }) {
    return this.surface.freeze(options);
  }

  unfreeze() {
    this.surface.unfreeze();
  }

  toggleFreeze(options?: { x?: number; y?: number }) {
    return this.surface.toggleFreeze(options);
  }

  bindOptics(binding: OpticsBinding) {
    return this.surface.bindOptics(binding);
  }

  attributeChangedCallback(_name: string, oldValue: string | null, newValue: string | null) {
    if (oldValue === newValue) return;
    if (this.ready) this.place();
  }

  get source() {
    return this.sourceValue ?? this.getAttribute("source") ?? "auto";
  }

  set source(value: GlassSource | undefined) {
    this.sourceValue = value;
    if (this.group) this.group.refresh();
    else this.sync();
  }

  get material(): MaterialLayer {
    return this.materialValue ?? {};
  }

  get geometry(): GeometryLayer { return this.geometryValue ?? {}; }
  set geometry(value: GeometryLayer | undefined) {
    if (value) {
      resolveGeometry(value);
      this.geometryValue = { ...value, ...(value.viewBox ? { viewBox: [...value.viewBox] as [number, number, number, number] } : {}) };
    } else {
      this.geometryValue = undefined;
    }
    if (this.ready) this.place();
  }

  set material(value: MaterialLayer | undefined) {
    this.materialValue = value;
    if (this.group) this.group.refresh();
    else this.sync();
  }

  invalidate() {
    this.surface.retry();
  }

  protected sync() {
    const live = this.getAttribute("live");
    const layer = this.getAttribute("layer");
    if (layer !== null) this.style.zIndex = layer;
    this.surface.set({
      material: this.composeMaterial(),
      variant: parseVariant(this.getAttribute("variant")) ?? this.defaultVariant,
      engine: parseEngineMode(this.getAttribute("engine")),
      geometry: readGeometry(this),
      motion: this.parentGroup ? readMotion(this.parentGroup) : undefined,
      source: this.source,
      live: live === null ? undefined : live !== "false",
      appear: this.hasAttribute("appear"),
      quality: parseQuality(this.getAttribute("quality")),
      debug: parseDebugMode(this.getAttribute("debug")),
    });
  }

  composeMaterial(): MaterialLayer {
    const overrides: Record<string, unknown> = {};
    for (const [attribute, key] of materialAttributes) {
      const value = this.getAttribute(attribute);
      if (value !== null) overrides[key] = readValue(key, value);
    }
    const tint = this.getAttribute("tint");
    if (tint) overrides.tint = tint;
    const color = this.getAttribute("light-color");
    if (color) overrides.lightColor = color;
    for (const key of ["adaptation", "foreground", "dispersionMode"] as const) {
      const value = this.getAttribute(kebab(key));
      if (value) overrides[key] = value;
    }
    const themeName = this.getAttribute("theme") ?? this.getAttribute("material");
    const preset = getGlassTheme(themeName);
    const defaultTagLayer = this.defaultMaterialLayer;
    return stackLayers(defaultTagLayer, this.parentGroup?.composeMaterial(), preset, this.material, overrides);
  }

  protected get defaultMaterialLayer(): MaterialLayer | undefined {
    return undefined;
  }

  protected get defaultVariant(): GlassVariant | undefined {
    return undefined;
  }
}

export class EdinstvoGlassGroup extends EdinstvoGlass {
  protected get isGroup() {
    return true;
  }

  connectedCallback() {
    this.dataset.glassGroup = "";
    super.connectedCallback();
  }

  place() {
    super.place();
    for (const child of this.querySelectorAll<EdinstvoGlass>("[data-engine]")) {
      if (child instanceof EdinstvoGlass) child.place();
    }
  }

  adopt(child: EdinstvoGlass): boolean {
    return this.surface.track(child);
  }

  release(child: EdinstvoGlass) {
    this.surface.untrack(child);
  }

  refresh() {
    this.surface.restyle();
  }

  /** Moves a child indicator (`[data-glass-indicator]` by default) to glide smoothly over `target`. */
  moveIndicator(target: Element | null, indicatorSelector = "[data-glass-indicator]", options?: { inset?: number }) {
    const indicator = this.querySelector<EdinstvoGlass>(indicatorSelector);
    if (!indicator || typeof indicator.snapTo !== "function") return false;
    return indicator.snapTo(target, options);
  }
}

export interface DefineGlassOptions {
  theme?: string;
  variant?: GlassVariant;
  material?: MaterialLayer;
}

const RESERVED_TAGS = new Set([
  "annotation-xml", "color-profile", "font-face", "font-face-src",
  "font-face-uri", "font-face-format", "font-face-name", "missing-glyph",
]);
const VALID_CUSTOM_TAG = /^[a-z][a-z0-9._-]*-[a-z0-9._-]*$/;

export function defineGlass(tag = "edinstvo-glass", options?: DefineGlassOptions) {
  if (!VALID_CUSTOM_TAG.test(tag) || RESERVED_TAGS.has(tag) || tag.length > 64) {
    throw new Error(`@edinstvo/glass: invalid custom element tag "${tag}".`);
  }
  const resolveDefault = () => stackLayers(
    getGlassTheme(options?.theme),
    options?.material,
  );
  if (!customElements.get(`${tag}-group`)) {
    customElements.define(`${tag}-group`, class extends EdinstvoGlassGroup {
      protected get defaultMaterialLayer() { return resolveDefault(); }
      protected get defaultVariant() { return options?.variant; }
    });
  }
  if (!customElements.get(tag)) {
    customElements.define(tag, class extends EdinstvoGlass {
      protected get defaultMaterialLayer() { return resolveDefault(); }
      protected get defaultVariant() { return options?.variant; }
    });
  }
}
