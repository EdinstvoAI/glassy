import {
  createElement,
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from "react";
import type { GlassSource } from "./backdrop.js";
import type { ClickEffectKind, ClickEffectMode } from "./effects.js";
import { defineGlass, type EdinstvoGlass, type EdinstvoGlassGroup } from "./element.js";
import type { GeometryLayer, GlassShape } from "./geometry.js";
import type { MotionTempo } from "./interaction.js";
import { kebab, type GlassVariant, type MaterialLayer } from "./material.js";
import type { GlassQuality } from "./quality.js";
import type { ReactiveSource } from "./reactive.js";
import type { DebugMode, GlassEngineMode } from "./surface.js";

export type GlassPresetName = "regular" | "clear";

export interface GlassProps {
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
  id?: string;
  source?: GlassSource;
  material?: string | MaterialLayer;
  theme?: string;
  variant?: GlassVariant;
  engine?: GlassEngineMode;
  disabled?: boolean;
  geometry?: GeometryLayer;
  quality?: GlassQuality;
  debug?: DebugMode;
  tempo?: MotionTempo;
  live?: boolean;
  appear?: boolean;
  layer?: number | string;
  ripple?: boolean | number;
  frost?: number;
  refraction?: number;
  ior?: number;
  thickness?: number;
  strokeThickness?: number;
  depth?: number;
  dispersion?: number;
  dispersionMode?: "artistic" | "physical";
  transparency?: number;
  tint?: string;
  shadow?: number;
  light?: number;
  lightAngle?: number | string;
  lightColor?: string;
  lightSoftness?: number;
  lightDiffusion?: number;
  glint?: number;
  rim?: number;
  lift?: number;
  bloom?: number;
  splay?: number;
  reflection?: number;
  dynamicRefraction?: number;
  envLight?: number;
  magnify?: number;
  clickEffect?: ClickEffectKind;
  clickMode?: ClickEffectMode;
  effectStrength?: number;
  effectDuration?: number;
  effectGrain?: number;
  effectWidth?: number;
  effectSpread?: number;
  effectTint?: string;
  freeze?: boolean | ClickEffectMode;
  freezeFrost?: number;
  freezeDuration?: number;
  freezeGrain?: number;
  freezeTint?: string;
  reactive?: ReactiveSource;
  reactiveStrength?: number;
  adaptation?: "off" | "tint" | "contrast" | "full";
  adaptationStrength?: number;
  adaptationDuration?: number;
  foreground?: string;
  merge?: number;
  pull?: number;
  press?: number;
  jelly?: number;
  glow?: number;
  follow?: number;
  morph?: number;
  shape?: GlassShape;
  curvature?: number;
  path?: string;
  viewBox?: string | readonly [number, number, number, number];
  fillRule?: "nonzero" | "evenodd";
  [key: string]: unknown;
}

export type GlassGroupProps = GlassProps;

const camelAttrKeys = new Set([
  "strokeThickness",
  "dispersionMode",
  "lightAngle",
  "lightColor",
  "lightSoftness",
  "lightDiffusion",
  "dynamicRefraction",
  "envLight",
  "clickEffect",
  "clickMode",
  "effectStrength",
  "effectDuration",
  "effectGrain",
  "effectWidth",
  "effectSpread",
  "effectTint",
  "freezeFrost",
  "freezeDuration",
  "freezeGrain",
  "freezeTint",
  "reactiveStrength",
  "adaptationStrength",
  "adaptationDuration",
  "viewBox",
  "fillRule",
]);

function mapProps(props: GlassProps) {
  const {
    children,
    className,
    source,
    material,
    geometry,
    ripple,
    freeze,
    disabled,
    appear,
    live,
    viewBox,
    ...rest
  } = props;

  const attrs: Record<string, unknown> = {};
  if (className !== undefined) attrs.class = className;
  if (typeof source === "string") attrs.source = source;
  if (typeof material === "string") attrs.material = material;
  if (ripple === true) attrs.ripple = "";
  else if (typeof ripple === "number") attrs.ripple = String(ripple);
  if (freeze === true) attrs.freeze = "";
  else if (typeof freeze === "string") attrs.freeze = freeze;
  if (disabled) attrs.disabled = "";
  if (appear) attrs.appear = "";
  if (live !== undefined) attrs.live = String(live);
  if (viewBox !== undefined) attrs["view-box"] = Array.isArray(viewBox) ? viewBox.join(" ") : viewBox;

  for (const [key, value] of Object.entries(rest)) {
    if (value === undefined) continue;
    const attrName = camelAttrKeys.has(key) ? kebab(key) : key;
    attrs[attrName] = typeof value === "number" ? String(value) : value;
  }

  return { children, attrs, source, material, geometry };
}

function useGlassElement<T extends EdinstvoGlass>(
  ref: Ref<T> | undefined,
  source: GlassSource | undefined,
  material: string | MaterialLayer | undefined,
  geometry: GeometryLayer | undefined,
) {
  const innerRef = useRef<T | null>(null);
  useImperativeHandle(ref, () => innerRef.current as T, []);

  useEffect(() => {
    if (typeof customElements !== "undefined") defineGlass();
  }, []);

  useEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    el.source = source !== undefined && typeof source !== "string" ? source : undefined;
  }, [source]);

  useEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    el.material = material && typeof material === "object" ? material : undefined;
  }, [material]);

  useEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    el.geometry = geometry ?? undefined;
  }, [geometry]);

  return innerRef;
}

export const Glass = forwardRef<EdinstvoGlass, GlassProps>(function Glass(props, ref) {
  const { children, attrs, source, material, geometry } = mapProps(props);
  const innerRef = useGlassElement(ref, source, material, geometry);
  return createElement("edinstvo-glass", { ...attrs, ref: innerRef }, children);
});
Glass.displayName = "Glass";

export const GlassGroup = forwardRef<EdinstvoGlassGroup, GlassGroupProps>(function GlassGroup(props, ref) {
  const { children, attrs, source, material, geometry } = mapProps(props);
  const innerRef = useGlassElement(ref, source, material, geometry);
  return createElement("edinstvo-glass-group", { ...attrs, ref: innerRef }, children);
});
GlassGroup.displayName = "GlassGroup";
