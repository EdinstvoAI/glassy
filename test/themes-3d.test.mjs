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
import { createSphere, createRoundedBox, createTorus, parseOBJ } from "../dist/3d/geometry.js";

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

test("3D geometry primitives and OBJ parser produce normalized meshes with normals", () => {
  for (const mesh of [createSphere(), createRoundedBox(), createTorus()]) {
    assert.ok(mesh.positions.length > 0);
    assert.equal(mesh.normals.length, mesh.positions.length);
    assert.ok(mesh.indices.length > 0 && mesh.indices.length % 3 === 0);
  }
  const triObj = "v 0 0 0\nv 2 0 0\nv 0 2 0\nf 1 2 3\n";
  const parsed = parseOBJ(triObj);
  assert.equal(parsed.positions.length, 9);
  assert.equal(parsed.normals.length, 9);
  assert.equal(parsed.indices.length, 3);
});
