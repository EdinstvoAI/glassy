import test from "node:test";
import assert from "node:assert/strict";
import {
  registerGlassTheme,
  getGlassTheme,
  listGlassThemes,
  deleteGlassTheme,
  setGlassTheme,
  getGlobalGlassTheme,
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
