import { defaults, materialPresets, numericKeys, type MaterialLayer } from "./material.js";

const STORAGE_KEY = "glassy:themes:v1";
const MAX_THEMES = 64;
const MAX_THEME_NAME = 64;
const MAX_IMPORT_BYTES = 64 * 1024;
const FORBIDDEN_KEYS = new Set([
  "__proto__", "constructor", "prototype", "toString", "valueOf",
  "hasOwnProperty", "isPrototypeOf", "propertyIsEnumerable", "toLocaleString",
  "__defineGetter__", "__defineSetter__", "__lookupGetter__", "__lookupSetter__",
]);
const ALLOWED_MATERIAL_KEYS = new Set<string>(Object.keys(defaults));
const NUMERIC_KEY_SET = new Set<string>(numericKeys);

const customThemes = new Map<string, MaterialLayer>();
const themeListeners = new Set<() => void>();
let activeGlobalTheme: string | null = null;
let loadedFromStorage = false;

function notifyThemeChange() {
  for (const fn of themeListeners) fn();
}

function validateThemeName(name: string): string {
  const key = typeof name === "string" ? name.trim() : "";
  if (!key || key.length > MAX_THEME_NAME || FORBIDDEN_KEYS.has(key)) {
    throw new Error(`@edinstvo/glass: invalid theme name "${String(name).slice(0, 32)}".`);
  }
  return key;
}

function sanitizeLayer(input: unknown): MaterialLayer {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("@edinstvo/glass: theme material layer must be a plain object.");
  }
  const clean: Record<string, unknown> = Object.create(null);
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key) || !ALLOWED_MATERIAL_KEYS.has(key)) continue;
    if (value === "inherit" || value === "default") {
      clean[key] = value;
    } else if (NUMERIC_KEY_SET.has(key)) {
      if (typeof value === "number" && Number.isFinite(value)) clean[key] = value;
    } else if (typeof value === "string" && value.length <= 128) {
      clean[key] = value;
    }
  }
  return Object.freeze(clean as MaterialLayer);
}

function readStorage(): Record<string, unknown> {
  try {
    if (typeof localStorage === "undefined") return {};
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw || raw.length > MAX_IMPORT_BYTES) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeStorage() {
  try {
    if (typeof localStorage === "undefined") return;
    const obj: Record<string, MaterialLayer> = Object.create(null);
    for (const [k, v] of customThemes) obj[k] = v;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // Ignore quota/private-mode storage errors
  }
}

export function loadSavedGlassThemes(): string[] {
  loadedFromStorage = true;
  const saved = readStorage();
  const names: string[] = [];
  for (const [rawName, layer] of Object.entries(saved)) {
    if (customThemes.size >= MAX_THEMES) break;
    try {
      const key = validateThemeName(rawName);
      customThemes.set(key, sanitizeLayer(layer));
      names.push(key);
    } catch {
      // Skip malformed stored entries
    }
  }
  return names;
}

function ensureLoaded() {
  if (!loadedFromStorage) loadSavedGlassThemes();
}

export function onGlassThemeChange(listener: () => void) {
  themeListeners.add(listener);
  return () => { themeListeners.delete(listener); };
}

export function registerGlassTheme(name: string, layer: MaterialLayer) {
  ensureLoaded();
  const key = validateThemeName(name);
  if (!customThemes.has(key) && customThemes.size >= MAX_THEMES) {
    throw new Error(`@edinstvo/glass: theme limit (${MAX_THEMES}) exceeded.`);
  }
  customThemes.set(key, sanitizeLayer(layer));
  notifyThemeChange();
}

export function saveGlassTheme(name: string, layer?: MaterialLayer) {
  ensureLoaded();
  const key = validateThemeName(name);
  if (layer) {
    if (!customThemes.has(key) && customThemes.size >= MAX_THEMES) {
      throw new Error(`@edinstvo/glass: theme limit (${MAX_THEMES}) exceeded.`);
    }
    customThemes.set(key, sanitizeLayer(layer));
  } else if (!customThemes.has(key)) {
    throw new Error(`@edinstvo/glass: unknown theme "${key}".`);
  }
  writeStorage();
  notifyThemeChange();
}

export function deleteGlassTheme(name: string) {
  ensureLoaded();
  const key = typeof name === "string" ? name.trim() : "";
  if (!key || FORBIDDEN_KEYS.has(key)) return false;
  const deleted = customThemes.delete(key);
  if (activeGlobalTheme === key) activeGlobalTheme = null;
  if (deleted) {
    writeStorage();
    notifyThemeChange();
  }
  return deleted;
}

export function getGlassTheme(name: string | null | undefined): MaterialLayer | undefined {
  if (!name || typeof name !== "string") return undefined;
  ensureLoaded();
  const key = name.trim();
  if (!key || FORBIDDEN_KEYS.has(key)) return undefined;
  const custom = customThemes.get(key);
  if (custom) return custom;
  if (key === "regular" || key === "clear") return materialPresets[key];
  return undefined;
}

export function listGlassThemes(): string[] {
  ensureLoaded();
  return [...new Set(["regular", "clear", ...customThemes.keys()])];
}

export function setGlassTheme(name: string | null) {
  ensureLoaded();
  if (name === null || name === "") {
    activeGlobalTheme = null;
  } else {
    activeGlobalTheme = validateThemeName(name);
  }
  notifyThemeChange();
}

export function getGlobalGlassTheme(): string | null {
  return activeGlobalTheme;
}

export function getGlobalGlassThemeLayer(): MaterialLayer | undefined {
  return getGlassTheme(activeGlobalTheme);
}

export function exportGlassThemes(): string {
  ensureLoaded();
  const obj: Record<string, MaterialLayer> = Object.create(null);
  for (const [k, v] of customThemes) obj[k] = { ...v };
  return JSON.stringify(obj, null, 2);
}

export function importGlassThemes(json: string, persist = false): string[] {
  ensureLoaded();
  if (typeof json !== "string" || json.length > MAX_IMPORT_BYTES) {
    throw new Error(`@edinstvo/glass: theme JSON exceeds ${MAX_IMPORT_BYTES} byte limit.`);
  }
  const parsed = JSON.parse(json);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("@edinstvo/glass: theme JSON must be an object map.");
  }
  // Validate everything first so importGlassThemes is atomic (no partial mutation on error)
  const staged: [string, MaterialLayer][] = [];
  const nextKeys = new Set(customThemes.keys());
  for (const [rawName, layer] of Object.entries(parsed as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(rawName)) continue;
    const key = validateThemeName(rawName);
    if (!nextKeys.has(key)) {
      if (nextKeys.size >= MAX_THEMES) {
        throw new Error(`@edinstvo/glass: theme limit (${MAX_THEMES}) exceeded.`);
      }
      nextKeys.add(key);
    }
    staged.push([key, sanitizeLayer(layer)]);
  }
  const imported: string[] = [];
  for (const [key, layer] of staged) {
    customThemes.set(key, layer);
    imported.push(key);
  }
  if (persist) writeStorage();
  notifyThemeChange();
  return imported;
}
