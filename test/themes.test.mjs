import test from "node:test";
import assert from "node:assert/strict";
import {
  registerGlassTheme,
  saveGlassTheme,
  loadSavedGlassThemes,
  getGlassTheme,
  listGlassThemes,
  deleteGlassTheme,
  setGlassTheme,
  getGlobalGlassTheme,
  onGlassThemeChange,
  exportGlassThemes,
  importGlassThemes,
} from "../dist/themes.js";

test("custom glass themes register, resolve, export/import, and set globally", () => {
  registerGlassTheme("obsidian", { frost: 0.42, tint: "#0f172a", envLight: 0.85 });
  assert.equal(getGlassTheme("obsidian")?.frost, 0.42);
  assert.ok(listGlassThemes().includes("obsidian"));
  assert.ok(listGlassThemes().includes("regular"));
  assert.ok(listGlassThemes().includes("clear"));

  setGlassTheme("obsidian");
  assert.equal(getGlobalGlassTheme(), "obsidian");

  const exported = exportGlassThemes();
  assert.ok(deleteGlassTheme("obsidian"));
  assert.equal(getGlassTheme("obsidian"), undefined);
  assert.equal(getGlobalGlassTheme(), null);

  const imported = importGlassThemes(exported);
  assert.deepEqual(imported, ["obsidian"]);
  assert.equal(getGlassTheme("obsidian")?.envLight, 0.85);
  deleteGlassTheme("obsidian");
});

test("importGlassThemes is atomic when a later entry is invalid", () => {
  assert.throws(() => importGlassThemes(`{"valid-one":{"frost":0.2},"${"x".repeat(65)}":{"frost":0.3}}`));
  assert.equal(getGlassTheme("valid-one"), undefined);
});

test("saveGlassTheme persists to localStorage, notifies listeners, and enforces MAX_THEMES", () => {
  const store = new Map();
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };
  let calls = 0;
  const off = onGlassThemeChange(() => { calls++; });
  try {
    saveGlassTheme("saved-frosted", { frost: 0.61, tint: "#111827" });
    assert.ok(calls >= 1);
    assert.ok(store.size >= 1);
    // Simulate reload with valid storage
    deleteGlassTheme("saved-frosted");
    store.set("glassy:themes:v1", JSON.stringify({ "reloaded-theme": { frost: 0.33, magnify: 1.25 } }));
    const loaded = loadSavedGlassThemes();
    assert.deepEqual(loaded, ["reloaded-theme"]);
    assert.equal(getGlassTheme("reloaded-theme")?.magnify, 1.25);
    deleteGlassTheme("reloaded-theme");

    // Corrupted JSON in localStorage is handled gracefully without throwing
    store.set("glassy:themes:v1", "{not valid json");
    assert.deepEqual(loadSavedGlassThemes(), []);

    // Enforce MAX_THEMES (64) limit
    const created = [];
    for (let i = 0; i < 64; i++) {
      const name = `cap-theme-${i}`;
      registerGlassTheme(name, { frost: 0.1 });
      created.push(name);
    }
    assert.throws(() => registerGlassTheme("cap-theme-overflow", { frost: 0.1 }));
    for (const name of created) deleteGlassTheme(name);
  } finally {
    off();
    if (prevStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevStorage;
  }
});
