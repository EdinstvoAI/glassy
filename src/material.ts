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
  iridescence: number;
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
  iridescence: [0, 1],
};

export const numericKeys = Object.keys(ranges) as NumericKey[];

export const defaults: Material = { thickness: 18, strokeThickness: 1, bloom: 0.08, light: 0.3, glint: 0.35, rim: 0.25, lift: 0.03, shadow: 0.22, lightAngle: -45, transparency: 0.96, refraction: 0.65, depth: 12, dispersion: 0.2, frost: 0.18, splay: 0, tint: "auto", lightColor: "#fff", lightSoftness: 0, lightDiffusion: 0, reflection: 0, dynamicRefraction: 0, adaptation: "off", adaptationStrength: 1, adaptationDuration: 500, foreground: "auto", ior: 1.5, dispersionMode: "artistic", iridescence: 0 };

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
  iridescent: Object.freeze({
    thickness: 22, depth: 15, refraction: 0.82, ior: 1.56, frost: 0.08,
    transparency: 0.96, dispersion: 0.25, dispersionMode: "physical",
    iridescence: 0.85, reflection: 0.35, light: 0.36, glint: 0.55,
    rim: 0.32, strokeThickness: 0.9, bloom: 0.06, lift: 0.02,
  } satisfies MaterialLayer),
  crystal: Object.freeze({
    thickness: 30, depth: 18, refraction: 0.95, ior: 1.72, frost: 0,
    transparency: 0.99, dispersion: 0.55, dispersionMode: "physical",
    reflection: 0.42, light: 0.35, glint: 0.65, rim: 0.28,
    bloom: 0.06, lift: 0, strokeThickness: 0.8, adaptation: "off",
  } satisfies MaterialLayer),
  opal: Object.freeze({
    thickness: 24, depth: 14, refraction: 0.45, ior: 1.45, frost: 0.55,
    transparency: 0.82, tint: "#f5f4f0", dispersion: 0.05,
    light: 0.35, lightSoftness: 0.45, lightDiffusion: 0.55,
    glint: 0.25, rim: 0.2, lift: 0.06, bloom: 0.12,
  } satisfies MaterialLayer),
  smoked: Object.freeze({
    thickness: 22, depth: 14, refraction: 0.72, ior: 1.52, frost: 0.14,
    transparency: 0.68, tint: "#14161c", dispersion: 0.12,
    reflection: 0.45, light: 0.28, glint: 0.48, rim: 0.22,
    lift: 0, bloom: 0.04,
  } satisfies MaterialLayer),
});

export type MaterialPresetName = keyof typeof materialPresets;

export function getMaterialPreset(name: string | null | undefined): MaterialLayer | undefined {
  if (!name) return undefined;
  return Object.prototype.hasOwnProperty.call(materialPresets, name)
    ? materialPresets[name as MaterialPresetName]
    : undefined;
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
