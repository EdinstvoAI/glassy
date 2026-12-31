export interface Material {
  thickness: number;
  strokeThickness: number;
  bloom: number;
  light: number;
  glint: number;
  rim: number;
  lift: number;
  shadow: number;
  lightAngle: number;
  lightColor: string;
  lightSoftness: number;
  lightDiffusion: number;
  reflection: number;
  dynamicRefraction: number;
  transparency: number;
  refraction: number;
  depth: number;
  dispersion: number;
  frost: number;
  splay: number;
  tint: string;
  adaptation: "off" | "tint" | "contrast" | "full";
  adaptationStrength: number;
  adaptationDuration: number;
  foreground: string;
  ior: number;
  dispersionMode: "artistic" | "physical";
  envLight: number;
  magnify: number;
}

export type TextKey = "tint" | "lightColor" | "adaptation" | "foreground" | "dispersionMode";
export type NumericKey = Exclude<keyof Material, TextKey>;
export type MaterialLayer = { [K in keyof Material]?: Material[K] | "inherit" | "default" };

export interface SceneLight {
  direction?: number | string;
  intensity?: number | string;
  color?: string;
  softness?: number | string;
  diffusion?: number | string;
}

export const ranges: Record<NumericKey, readonly [number, number]> = {
  thickness: [0, 96],
  strokeThickness: [0, 8],
  bloom: [0, 1],
  light: [0, 1],
  glint: [0, 1],
  rim: [0, 1],
  lift: [0, 1],
  shadow: [0, 1],
  lightAngle: [-180, 180],
  lightSoftness: [0, 1],
  lightDiffusion: [0, 1],
  reflection: [0, 1],
  dynamicRefraction: [0, 1],
  transparency: [0, 1],
  refraction: [0, 1],
  depth: [0, 96],
  dispersion: [0, 1],
  frost: [0, 1],
  splay: [0, 1],
  adaptationStrength: [0, 1],
  adaptationDuration: [0, 2000],
  ior: [1, 2.4],
  envLight: [0, 1],
  magnify: [0.5, 3],
};

export const numericKeys = Object.keys(ranges) as NumericKey[];

export const defaults: Material = { thickness: 18, strokeThickness: 1, bloom: 0.08, light: 0.3, glint: 0.35, rim: 0.25, lift: 0.03, shadow: 0.22, lightAngle: -45, transparency: 0.96, refraction: 0.65, depth: 12, dispersion: 0.2, frost: 0.18, splay: 0, tint: "auto", lightColor: "#fff", lightSoftness: 0, lightDiffusion: 0, reflection: 0, dynamicRefraction: 0, adaptation: "off", adaptationStrength: 1, adaptationDuration: 500, foreground: "auto", ior: 1.5, dispersionMode: "artistic", envLight: 0, magnify: 1 };

/** Opt-in materials. Spread the preset before applying local overrides. */
export const materialPresets = Object.freeze({
  regular: Object.freeze({
    thickness: 24, depth: 14, refraction: 0.88, frost: 0.075,
    transparency: 0.97, dispersion: 0, bloom: 0, lift: 0,
    light: 0.24, glint: 0.55, lightSoftness: 0.16, reflection: 0.18,
    rim: 0.10, strokeThickness: 0.75, adaptation: "full", adaptationStrength: 0.6,
  } satisfies MaterialLayer),
  clear: Object.freeze({
    thickness: 26, depth: 13, refraction: 0.96, frost: 0,
    transparency: 1, dispersion: 0, bloom: 0, lift: 0,
    light: 0.22, glint: 0.60, lightSoftness: 0.11, reflection: 0.15,
    rim: 0.09, strokeThickness: 0.65, adaptation: "off",
  } satisfies MaterialLayer),
});

export type GlassVariant = "button" | "card" | "dock" | "pill" | "sheet";

export interface VariantPreset {
  readonly material: MaterialLayer;
  readonly motion: Readonly<{
    press?: number;
    jelly?: number;
    glow?: number;
    follow?: number;
    merge?: number;
  }>;
}

/** Balanced optical + motion role presets for common UI surfaces. */
export const variantPresets: Readonly<Record<GlassVariant, VariantPreset>> = Object.freeze({
  button: Object.freeze({
    material: Object.freeze({
      thickness: 22, depth: 10, refraction: 0.9, frost: 0.06,
      transparency: 0.97, glint: 0.6, rim: 0.2, strokeThickness: 0.85,
      light: 0.28, reflection: 0.16,
    } satisfies MaterialLayer),
    motion: Object.freeze({ press: 0.7, jelly: 0.75, glow: 0.65, follow: 0.6 }),
  }),
  card: Object.freeze({
    material: Object.freeze({
      thickness: 20, depth: 14, refraction: 0.78, frost: 0.14,
      transparency: 0.95, glint: 0.4, rim: 0.18, strokeThickness: 0.8,
      adaptation: "full", adaptationStrength: 0.75,
    } satisfies MaterialLayer),
    motion: Object.freeze({ press: 0.25, jelly: 0.35, glow: 0.4, follow: 0.35 }),
  }),
  dock: Object.freeze({
    material: Object.freeze({
      thickness: 26, depth: 14, refraction: 0.92, frost: 0.09,
      transparency: 0.96, glint: 0.55, reflection: 0.22, envLight: 0.45,
      rim: 0.16, strokeThickness: 0.75,
    } satisfies MaterialLayer),
    motion: Object.freeze({ press: 0.4, jelly: 0.5, merge: 24, follow: 0.5 }),
  }),
  pill: Object.freeze({
    material: Object.freeze({
      thickness: 18, depth: 9, refraction: 0.86, frost: 0.08,
      transparency: 0.97, glint: 0.55, rim: 0.22, strokeThickness: 0.8,
    } satisfies MaterialLayer),
    motion: Object.freeze({ press: 0.55, jelly: 0.65, glow: 0.55 }),
  }),
  sheet: Object.freeze({
    material: Object.freeze({
      thickness: 16, depth: 16, refraction: 0.68, frost: 0.26,
      transparency: 0.92, glint: 0.32, rim: 0.14, strokeThickness: 0.75,
      adaptation: "full", adaptationStrength: 0.85,
    } satisfies MaterialLayer),
    motion: Object.freeze({ press: 0, jelly: 0.15, glow: 0.2, follow: 0.2 }),
  }),
});

export function parseVariant(value: string | null | undefined): GlassVariant | undefined {
  if (value === "button" || value === "card" || value === "dock" || value === "pill" || value === "sheet") return value;
  return undefined;
}

export const clampValue = (key: NumericKey, value: number) => {
  const [min, max] = ranges[key];
  return Math.min(max, Math.max(min, value));
};

const directions: Record<string, number> = { top: 0, "top-right": 45, right: 90, "bottom-right": 135, bottom: 180, "bottom-left": -135, left: -90, "top-left": -45 };

export function readValue(key: NumericKey, raw: string | number) {
  if (typeof raw === "number") return raw;
  const text = raw.trim();
  if (text === "inherit" || text === "default") return text;
  if (key === "lightAngle" && text in directions) return directions[text];
  return text.endsWith("%") ? parseFloat(text) / 100 : parseFloat(text);
}

export function sceneLayer(light: SceneLight): MaterialLayer {
  const layer: MaterialLayer = {};
  if (light.direction !== undefined) layer.lightAngle = readValue("lightAngle", light.direction);
  if (light.intensity !== undefined) layer.light = readValue("light", light.intensity);
  if (light.color !== undefined) layer.lightColor = light.color;
  if (light.softness !== undefined) layer.lightSoftness = readValue("lightSoftness", light.softness);
  if (light.diffusion !== undefined) layer.lightDiffusion = readValue("lightDiffusion", light.diffusion);
  return layer;
}

export function stackLayers(...layers: (MaterialLayer | undefined)[]) {
  const result: Record<string, unknown> = Object.create(null);
  for (const layer of layers) {
    for (const [key, value] of Object.entries(layer ?? {})) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
      if (value !== undefined && value !== "inherit") result[key] = value;
    }
  }
  return result as MaterialLayer;
}

export function resolveMaterial(...layers: (MaterialLayer | undefined)[]): Material {
  const result: Material = { ...defaults };
  for (const layer of layers) {
    if (!layer) continue;
    for (const key of numericKeys) {
      const value = layer[key];
      if (value === "default") result[key] = defaults[key];
      else if (typeof value === "number" && Number.isFinite(value)) result[key] = clampValue(key, value);
    }
    for (const key of ["tint", "lightColor", "foreground"] as const) {
      const value = layer[key];
      if (value === "default") result[key] = defaults[key];
      else if (value && value !== "inherit") result[key] = value;
    }
    const adaptation = layer.adaptation;
    if (adaptation === "default") result.adaptation = defaults.adaptation;
    else if (adaptation === "off" || adaptation === "tint" || adaptation === "contrast" || adaptation === "full") result.adaptation = adaptation;
    if (layer.dispersionMode === "default") result.dispersionMode = defaults.dispersionMode;
    else if (layer.dispersionMode === "artistic" || layer.dispersionMode === "physical") result.dispersionMode = layer.dispersionMode;
  }
  return result;
}

export const kebab = (key: string) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

export const numericCssVars: readonly (readonly [NumericKey, string])[] = numericKeys.map(
  (key) => [key, `--glass-${kebab(key)}`] as const,
);
