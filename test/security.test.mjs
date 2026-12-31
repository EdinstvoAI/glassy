import test from "node:test";
import assert from "node:assert/strict";
import { resolveMaterial, stackLayers, defaults } from "../dist/material.js";
import { resolveGeometry } from "../dist/geometry.js";
import { defineGlass } from "../dist/element.js";
import {
  registerGlassTheme,
  getGlassTheme,
  importGlassThemes,
  deleteGlassTheme,
  setGlassTheme,
} from "../dist/themes.js";
import { ClickEffectController } from "../dist/effects.js";
import { Spring } from "../dist/interaction.js";
import { MaterialTransition } from "../dist/material-transition.js";
import { softPeak } from "../dist/geometry.js";
import { fragment } from "../dist/shader.js";
import { isSafeBackdropUrl, resolveBackdrop } from "../dist/backdrop.js";
import { isSafeImageUrl } from "../dist/capture.js";
import { escapeHtml } from "../dist/debug.js";

test("themes reject prototype pollution keys and sanitize unknown/non-finite fields", () => {
  for (const bad of ["__proto__", "constructor", "prototype", "toString", "", "   ", "a".repeat(65)]) {
    assert.throws(() => registerGlassTheme(bad, { frost: 0.2 }));
    assert.equal(getGlassTheme(bad), undefined);
  }
  assert.throws(() => setGlassTheme("__proto__"));

  const payload = '{"__proto__":{"polluted":true},"safe-theme":{"frost":0.3,"__proto__":{"x":1},"evil":"<script>","magnify":999,"ior":null}}';
  const imported = importGlassThemes(payload);
  assert.deepEqual(imported, ["safe-theme"]);
  assert.equal(({}).polluted, undefined);
  const theme = getGlassTheme("safe-theme");
  assert.equal(theme?.frost, 0.3);
  assert.equal(theme?.evil, undefined);
  assert.equal(theme?.ior, undefined);
  deleteGlassTheme("safe-theme");
});

test("themes enforce DoS payload size limit", () => {
  const huge = `{"t":{"tint":"${"a".repeat(70000)}"}}`;
  assert.throws(() => importGlassThemes(huge));
});

test("stackLayers and resolveMaterial resist prototype pollution and NaN/Infinity", () => {
  const malicious = JSON.parse('{"__proto__":{"polluted":true},"frost":null,"refraction":999,"ior":-5}');
  const stacked = stackLayers(malicious);
  assert.equal(({}).polluted, undefined);
  assert.equal(Object.getPrototypeOf(stacked), null);

  const resolved = resolveMaterial({ frost: Number.NaN, refraction: Number.POSITIVE_INFINITY, magnify: -100 });
  assert.equal(resolved.frost, defaults.frost);
  assert.equal(resolved.refraction, defaults.refraction);
  assert.equal(resolved.magnify, 0.5);
});

test("defineGlass rejects invalid, reserved, or XSS-like custom element tag names", () => {
  for (const bad of ["div", "UPPER-CASE", "<script>-x", "font-face", "a".repeat(70), "-leading-dash", "nohyphen"]) {
    assert.throws(() => defineGlass(bad));
  }
});

test("resolveGeometry blocks SVG markup, script injection, and oversized paths", () => {
  assert.throws(() => resolveGeometry({ shape: "path", path: "<svg onload=alert(1)>" }));
  assert.throws(() => resolveGeometry({ shape: "path", path: "javascript:alert(1)" }));
  assert.throws(() => resolveGeometry({ shape: "path", path: "M0 0 " + "L1 1 ".repeat(20000) }));
});

test("ClickEffectController handles extreme/invalid durations and coordinates safely", () => {
  const ctrl = new ClickEffectController();
  ctrl.configure({ effect: "freeze", mode: "toggle", strength: 1, duration: 0, grain: 0.5, width: 1, spread: 1, tint: "auto" });
  ctrl.onPointerDown(Number.NaN, Number.POSITIVE_INFINITY);
  ctrl.step(0.016);
  const u = ctrl.uniforms();
  assert.ok(u && Number.isFinite(u.progress));
});

test("Spring snaps sub-threshold targets, MaterialTransition handles NaN duration, and softPeak handles zero", () => {
  const s = new Spring(2000, 190, 15);
  s.target = 2000.4;
  s.step(0.016);
  assert.equal(s.value, 2000.4);

  const snap = { material: resolveMaterial(), tint: [1, 1, 1], lightColor: [1, 1, 1] };
  const mt = new MaterialTransition(snap);
  mt.start(snap, { ...snap, material: resolveMaterial({ frost: 0.9 }) }, { duration: Number.NaN });
  assert.equal(mt.moving, false);
  assert.equal(mt.value.material.frost, 0.9);

  assert.equal(Number.isFinite(softPeak(0, 0, 0)), true);
  assert.ok(fragment.includes("uniform float uQuality;"));
  assert.ok(fragment.includes("uniform float uQualityPulse;"));
});

test("URL validators, debugger escapeHtml, resolveBackdrop selector guard, and defineGlass valid tag work safely", () => {
  // Backdrop & capture URL allowlists
  assert.equal(isSafeBackdropUrl("https://example.com/a.png"), true);
  assert.equal(isSafeBackdropUrl("http://localhost:4173/bg.jpg"), true);
  assert.equal(isSafeBackdropUrl("blob:https://example.com/123"), true);
  assert.equal(isSafeBackdropUrl("data:image/png;base64,AAAA"), true);
  assert.equal(isSafeBackdropUrl("javascript:alert(1)"), false);
  assert.equal(isSafeBackdropUrl("file:///etc/passwd"), false);
  assert.equal(isSafeBackdropUrl("data:text/html,<script>alert(1)</script>"), false);

  const prevLocation = globalThis.location;
  globalThis.location = { href: "https://example.com/" };
  try {
    assert.ok(isSafeImageUrl("https://example.com/pic.webp"));
    assert.ok(isSafeImageUrl("data:image/svg+xml;charset=utf-8,%3Csvg%3E%3C/svg%3E"));
    assert.equal(isSafeImageUrl("javascript:alert(1)"), null);
    assert.equal(isSafeImageUrl("file:///etc/hosts"), null);
    assert.equal(isSafeImageUrl("data:text/html,hi"), null);
  } finally {
    if (prevLocation === undefined) delete globalThis.location;
    else globalThis.location = prevLocation;
  }

  // Debugger XSS escaping
  assert.equal(
    escapeHtml(`<img src=x onerror="alert('1')">&`),
    "&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;&amp;",
  );

  // Invalid CSS selector in resolveBackdrop throws clean error instead of uncaught SyntaxError
  const prevDoc = globalThis.document;
  globalThis.document = { querySelector: () => { throw new SyntaxError("invalid"); } };
  try {
    assert.throws(() => resolveBackdrop({}, {}, "[", () => {}), /Invalid backdrop CSS selector/);
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }

  // Valid custom tag registration via defineGlass
  const defined = new Map();
  const prevCE = globalThis.customElements;
  globalThis.customElements = {
    get: (name) => defined.get(name),
    define: (name, ctor) => { defined.set(name, ctor); },
  };
  try {
    defineGlass("my-brand-glass", { theme: "clear", material: { frost: 0.25 } });
    assert.ok(defined.has("my-brand-glass"));
    assert.ok(defined.has("my-brand-glass-group"));
  } finally {
    if (prevCE === undefined) delete globalThis.customElements;
    else globalThis.customElements = prevCE;
  }
});
