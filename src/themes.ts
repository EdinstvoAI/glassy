import { materialPresets, type MaterialLayer } from "./material.js";

const STORAGE_KEY = "glassy:themes:v1";
const customThemes = new Map<string, MaterialLayer>();
const themeListeners = new Set<() => void>();
let activeGlobalTheme: string | null = null;
let loadedFromStorage = false;

function notifyThemeChange() {
  for (const fn of themeListeners) fn();
}

function readStorage(): Record<string, MaterialLayer> {
  try {
    if (typeof localStorage === "undefined") return {};
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeStorage() {
  try {
    if (typeof localStorage === "undefined") return;
    const obj: Record<string, MaterialLayer> = {};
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
  for (const [name, layer] of Object.entries(saved)) {
    if (name && layer && typeof layer === "object") {
      customThemes.set(name, { ...layer });
      names.push(name);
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
  const key = name.trim();
  if (!key) throw new Error("@edinstvo/glass: theme name must be non-empty.");
  customThemes.set(key, Object.freeze({ ...layer }));
  notifyThemeChange();
}

export function saveGlassTheme(name: string, layer?: MaterialLayer) {
  ensureLoaded();
  const key = name.trim();
  if (!key) throw new Error("@edinstvo/glass: theme name must be non-empty.");
  if (layer) customThemes.set(key, Object.freeze({ ...layer }));
  else if (!customThemes.has(key)) throw new Error(`@edinstvo/glass: unknown theme "${key}".`);
  writeStorage();
  notifyThemeChange();
}

export function deleteGlassTheme(name: string) {
  ensureLoaded();
  const key = name.trim();
  const deleted = customThemes.delete(key);
  if (activeGlobalTheme === key) activeGlobalTheme = null;
  if (deleted) {
    writeStorage();
    notifyThemeChange();
  }
  return deleted;
}

export function getGlassTheme(name: string | null | undefined): MaterialLayer | undefined {
  if (!name) return undefined;
  ensureLoaded();
  const key = name.trim();
  if (!key) return undefined;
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
  activeGlobalTheme = name ? name.trim() || null : null;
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
  const obj: Record<string, MaterialLayer> = {};
  for (const [k, v] of customThemes) obj[k] = { ...v };
  return JSON.stringify(obj, null, 2);
}

export function importGlassThemes(json: string, persist = false): string[] {
  ensureLoaded();
  const parsed = JSON.parse(json);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("@edinstvo/glass: theme JSON must be an object map.");
  }
  const imported: string[] = [];
  for (const [name, layer] of Object.entries(parsed as Record<string, unknown>)) {
    if (name.trim() && layer && typeof layer === "object" && !Array.isArray(layer)) {
      customThemes.set(name.trim(), Object.freeze({ ...(layer as MaterialLayer) }));
      imported.push(name.trim());
    }
  }
  if (persist) writeStorage();
  notifyThemeChange();
  return imported;
}
