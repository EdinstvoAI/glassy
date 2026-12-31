import test from "node:test";
import assert from "node:assert/strict";
import { defaults, ranges, resolveMaterial } from "../dist/material.js";
import { ClickEffectController, parseClickEffect, parseClickMode } from "../dist/effects.js";
import { parseReactiveSource, ReactiveOpticsController } from "../dist/reactive.js";

test("magnify defaults to 1 and clamps within [0.5, 3]", () => {
  assert.equal(defaults.magnify, 1);
  assert.deepEqual(ranges.magnify, [0.5, 3]);
  assert.equal(resolveMaterial({ magnify: 1.5 }).magnify, 1.5);
  assert.equal(resolveMaterial({ magnify: 10 }).magnify, 3);
  assert.equal(resolveMaterial({ magnify: 0.1 }).magnify, 0.5);
});

test("ClickEffectController handles toggle, hold, pulse, and once modes", () => {
  assert.equal(parseClickEffect("freeze"), "freeze");
  assert.equal(parseClickEffect("crack"), "crack");
  assert.equal(parseClickEffect("melt"), "melt");
  assert.equal(parseClickEffect("defrost"), "defrost");
  assert.equal(parseClickEffect("prism"), "prism");
  assert.equal(parseClickEffect("unknown"), "off");
  assert.equal(parseClickMode(null, "freeze"), "toggle");
  assert.equal(parseClickMode(null, "prism"), "pulse");

  const ctrl = new ClickEffectController();
  ctrl.configure({ effect: "freeze", mode: "toggle", strength: 0.8, duration: 500, grain: 0.4, width: 1, spread: 1, tint: "auto" });
  assert.equal(ctrl.active, false);
  assert.equal(ctrl.uniforms(), null);

  assert.equal(ctrl.onPointerDown(100, 120), "triggered");
  assert.equal(ctrl.active, true);
  assert.equal(ctrl.moving, true);
  ctrl.step(0.25);
  const u1 = ctrl.uniforms();
  assert.ok(u1 && u1.kind === 1 && u1.progress > 0.5 && u1.strength === 0.8);
  ctrl.step(0.5);
  assert.equal(ctrl.moving, false);

  // Toggle off
  assert.equal(ctrl.onPointerDown(100, 120), "cleared");
  assert.equal(ctrl.active, false);
  ctrl.step(1.0);
  assert.equal(ctrl.uniforms(), null);

  // Hold mode
  ctrl.configure({ effect: "crack", mode: "hold", strength: 0.9, duration: 300, grain: 0.5, width: 1, spread: 1, tint: "auto" });
  assert.equal(ctrl.onPointerDown(50, 50), "triggered");
  ctrl.step(0.3);
  assert.equal(ctrl.uniforms()?.kind, 3);
  assert.equal(ctrl.onPointerUp(), true);
  ctrl.step(0.5);
  assert.equal(ctrl.uniforms(), null);

  // Pulse mode (prism)
  ctrl.configure({ effect: "prism", mode: "pulse", strength: 0.9, duration: 400, grain: 0.2, width: 1.2, spread: 1.5, tint: "none" });
  assert.equal(ctrl.onPointerDown(20, 30), "triggered");
  ctrl.step(0.2);
  assert.equal(ctrl.uniforms()?.kind, 4);
  assert.equal(ctrl.uniforms()?.width, 1.2);
  assert.equal(ctrl.uniforms()?.spread, 1.5);
  ctrl.step(0.3);
  assert.equal(ctrl.uniforms(), null);

  // Reduced motion suppresses pulse/prism wave animations
  assert.equal(ctrl.onPointerDown(20, 30, true), "none");
  assert.equal(ctrl.uniforms(), null);
});

test("parseReactiveSource validates known sources", () => {
  assert.equal(parseReactiveSource("pointer"), "pointer");
  assert.equal(parseReactiveSource("proximity"), "proximity");
  assert.equal(parseReactiveSource("scroll"), "scroll");
  assert.equal(parseReactiveSource("invalid"), "off");
});

test("ReactiveOpticsController maps bindings and respects reduced motion", () => {
  const host = { getBoundingClientRect: () => ({ left: 0, top: 0, right: 200, bottom: 100, width: 200, height: 100 }) };
  let dirtyCount = 0;
  const ctrl = new ReactiveOpticsController(host, () => { dirtyCount++; });
  const unbind = ctrl.bind({ source: "proximity", radius: 200, map: { magnify: [1, 1.4] } });
  const base = resolveMaterial();
  // Reduced motion returns base unchanged
  ctrl.setReduced(true);
  assert.equal(ctrl.apply(base, true), base);
  ctrl.setReduced(false);
  const applied = ctrl.apply(base, false);
  assert.equal(applied.magnify, 1);
  unbind();
  assert.ok(dirtyCount >= 1);
  ctrl.destroy();
});
