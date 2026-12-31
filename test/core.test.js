import assert from "node:assert/strict";
import { test } from "node:test";
import { cornerRadius, fitBox, lightVector, softPeak, uvTransform } from "../dist/geometry.js";
import { Spring, getMotionTempo, motionDefaults, resolveMotion, setMotionTempo } from "../dist/interaction.js";
import { computeCssFallbackVars, defaults, numericKeys, parseVariant, ranges, readValue, resolveMaterial, sceneLayer, stackLayers, variantPresets } from "../dist/material.js";
import { adaptiveMaterial, contrast, luminance } from "../dist/adaptation.js";
import { resolveGeometry } from "../dist/geometry.js";
import { distanceTransform } from "../dist/distance-field.js";
import { AdaptiveTransition } from "../dist/adaptive-transition.js";
import { parseConicGradient, parseLinearGradient, parseRadialGradient, rectsOverlap, resolveRadii, splitTopLevel } from "../dist/capture.js";
import { QualityMonitor, getGlassQuality, resolveQuality, setGlassQuality } from "../dist/quality.js";
import { MaterialTransition } from "../dist/material-transition.js";

test("later layers win and values stay in range", () => {
  const material = resolveMaterial(defaults, { frost: 4, refraction: -1, depth: Number.NaN });
  assert.equal(material.frost, 1);
  assert.equal(material.refraction, 0);
  assert.equal(material.depth, defaults.depth);
});

test("defaults sit inside the ranges", () => {
  for (const key of numericKeys) assert.ok(defaults[key] >= ranges[key][0] && defaults[key] <= ranges[key][1], key);
});

test("adaptive transitions are continuous, frame-rate independent and settle", () => {
  const initial = { tint: [0, 0, 0], foreground: [1, 1, 1], transparency: 0.85, frost: 0 };
  const target = { tint: [1, 1, 1], foreground: [0, 0, 0], transparency: 0.5, frost: 0.8 };
  const coarse = new AdaptiveTransition(initial), fine = new AdaptiveTransition(initial);
  const first = coarse.step(target, 1 / 60, 300);
  assert.ok(first.tint[0] > 0 && first.tint[0] < 0.3);
  assert.equal(coarse.moving, true);
  for (let i = 1; i < 18; i++) coarse.step(target, 1 / 60, 300);
  for (let i = 0; i < 36; i++) fine.step(target, 1 / 120, 300);
  assert.ok(Math.abs(coarse.value.transparency - fine.value.transparency) < 1e-9);
  for (let i = 0; i < 120; i++) coarse.step(target, 1 / 60, 300);
  assert.deepEqual(coarse.value, target); assert.equal(coarse.moving, false);
  assert.deepEqual(coarse.step(initial, 1 / 60, 0), initial);
});

test("physical optics settings inherit and validate independently", () => {
  const m = resolveMaterial({ ior: 1.52, dispersionMode: "physical" }, { ior: "inherit", dispersion: 0 });
  assert.equal(m.ior, 1.52); assert.equal(m.dispersionMode, "physical"); assert.equal(m.dispersion, 0);
  assert.equal(resolveMaterial({ ior: -1 }).ior, 1);
  assert.equal(resolveMaterial(m, { dispersionMode: "default" }).dispersionMode, "artistic");
});

test("distance fields match exhaustive Euclidean distances", () => {
  const width = 7, height = 6;
  const mask = Uint8Array.from({ length: width * height }, (_, i) => i % 7 === 2 || i === 31 ? 255 : 0);
  for (const inside of [true, false]) {
    const field = distanceTransform(mask, width, height, inside);
    for (let i = 0; i < mask.length; i++) {
      let expected = Infinity;
      for (let j = 0; j < mask.length; j++) if ((mask[j] >= 128) === inside) expected = Math.min(expected, (i % width - j % width) ** 2 + (Math.floor(i / width) - Math.floor(j / width)) ** 2);
      assert.equal(field[i], expected);
    }
  }
});

test("geometry rejects markup and unbounded paths without accepting prototype keys", () => {
  assert.equal(resolveGeometry({ shape: "constructor" }).shape, "rounded-rect");
  assert.equal(resolveGeometry({ curvature: 100 }).curvature, 8);
  assert.deepEqual(resolveGeometry({ viewBox: [0, 0, -1, 1] }).viewBox, [0, 0, 100, 100]);
  for (const path of ["<svg onload=alert(1)>", "M1e999 0", "M".repeat(65537), "M0 0 ".repeat(4097)]) assert.throws(() => resolveGeometry({ shape: "path", path }));
  const layers = stackLayers(JSON.parse('{"__proto__":{"polluted":true}}'), { frost: 0.2 });
  assert.equal(Object.getPrototypeOf(layers), null);
  assert.equal({}.polluted, undefined);
});

test("adaptive contrast covers the sampled extremes without changing the material", () => {
  const samples = [[0, 0, 0], [1, 1, 1]];
  const base = resolveMaterial({ adaptation: "contrast", frost: 0.1 });
  const snapshot = { ...base };
  const result = adaptiveMaterial(base, { mean: [0.5, 0.5, 0.5], samples, complexity: 1, dark: false }, [1, 1, 1], null);
  assert.ok(result.contrast >= 4.49);
  assert.ok(result.material.transparency < base.transparency);
  assert.equal(result.material.frost, base.frost);
  const gentle = adaptiveMaterial({ ...base, adaptation: "full" }, { mean: [0.5, 0.5, 0.5], samples, complexity: 1, dark: false }, [1, 1, 1], null);
  assert.ok(gentle.material.transparency >= base.transparency - 0.18);
  assert.ok(gentle.material.frost <= base.frost + 0.18);
  assert.deepEqual(base, snapshot);
  assert.equal(luminance([0, 0, 0]), 0);
  assert.equal(luminance([1, 1, 1]), 1);
  assert.equal(contrast([0, 0, 0], [1, 1, 1]), 21);
});

test("adaptation respects manual tint, strength and accessibility preferences", () => {
  const stats = { mean: [1, 1, 1], samples: [[1, 1, 1]], complexity: 0, dark: false };
  const tint = [0.9, 0.8, 0.7];
  const base = resolveMaterial({ adaptation: "contrast", tint: "#e6ccb3" });
  assert.deepEqual(adaptiveMaterial(base, stats, tint, null).tint, tint);
  const strong = adaptiveMaterial(base, stats, tint, null, true, true);
  assert.ok(strong.material.transparency <= 0.2);
  const disabled = adaptiveMaterial({ ...base, adaptationStrength: 0 }, stats, tint, null);
  assert.equal(disabled.material.transparency, base.transparency);
  assert.equal(resolveMaterial({ adaptation: "full" }, { adaptation: "inherit" }).adaptation, "full");
  assert.equal(resolveMaterial({ adaptation: "full" }, { adaptation: "default" }).adaptation, "off");
});

test("thickness inherits independently and accepts local overrides", () => {
  assert.equal(defaults.thickness, 18);
  const material = resolveMaterial({ thickness: 0.8, refraction: 0.4 }, { thickness: "inherit", refraction: 0.7 });
  assert.equal(material.thickness, 0.8);
  assert.equal(material.refraction, 0.7);
});

test("a child can opt out of merging", () => {
  assert.equal(resolveMotion({ merge: 28 }, { merge: 0 }).merge, 0);
  assert.equal(resolveMotion({ morph: 9 }).morph, 1);
  assert.equal(resolveMotion().jelly, motionDefaults.jelly);
});

test("cover fills the box and centres the overflow", () => {
  assert.deepEqual(fitBox({ x: 0, y: 0, w: 100, h: 100 }, 200, 100, "cover"), { x: -50, y: 0, w: 200, h: 100 });
});

test("contain stays inside the box", () => {
  assert.deepEqual(fitBox({ x: 0, y: 0, w: 100, h: 100 }, 200, 100, "contain"), { x: 0, y: 25, w: 100, h: 50 });
});

test("uv follows the element across the source", () => {
  const { origin, perPixel } = uvTransform({ left: 50, top: 25 }, { x: 0, y: 0, w: 100, h: 100 }, 1, 1, 2);
  assert.deepEqual(origin, [0.5, 0.25]);
  assert.deepEqual(perPixel, [0.005, 0.005]);
});

test("corner radius handles percent and caps at a pill", () => {
  assert.equal(cornerRadius("50%", 200, 100), 50);
  assert.equal(cornerRadius("999px", 200, 100), 50);
  assert.equal(cornerRadius("12px", 200, 100), 12);
});

test("light angle zero points up", () => {
  const [x, y] = lightVector(0);
  assert.ok(Math.abs(x) < 1e-9);
  assert.equal(y, -1);
});

test("the element module imports outside a browser", async () => {
  await assert.doesNotReject(import("../dist/element.js"));
});

test("the peak of a pill is its half height", () => {
  assert.ok(softPeak(100, 50, 50) > 30 && softPeak(100, 50, 50) <= 50);
});

test("a spring overshoots, then settles on the target", () => {
  const spring = new Spring(0, 190, 15);
  spring.target = 1;
  let top = 0;
  for (let i = 0; i < 300; i++) {
    spring.step(1 / 60);
    top = Math.max(top, spring.value);
  }
  assert.ok(top > 1);
  assert.equal(spring.value, 1);
});

test("one local light setting leaves the other global ones alone", () => {
  const scene = sceneLayer({ direction: "top-left", intensity: "80%", color: "white", softness: 0.6 });
  const own = resolveMaterial(stackLayers(scene, { light: "inherit", lightColor: "blue" }));
  assert.equal(own.lightAngle, -45);
  assert.equal(own.light, 0.8);
  assert.equal(own.lightSoftness, 0.6);
  assert.equal(own.lightColor, "blue");
});

test("default goes back to the engine value past the scene", () => {
  const scene = sceneLayer({ intensity: 0.9, color: "red" });
  const own = resolveMaterial(stackLayers(scene, { light: "default", lightColor: "default" }));
  assert.equal(own.light, defaults.light);
  assert.equal(own.lightColor, defaults.lightColor);
  assert.equal(resolveMaterial().lightColor, "#fff");
});

test("light values read words and percents", () => {
  assert.equal(readValue("lightAngle", "bottom-right"), 135);
  assert.equal(readValue("light", "40%"), 0.4);
  assert.equal(readValue("light", "inherit"), "inherit");
});

test("new effects stay off by default", () => {
  assert.equal(defaults.reflection, 0);
  assert.equal(defaults.dynamicRefraction, 0);
  assert.equal(defaults.envLight, 0);
  assert.deepEqual(ranges.envLight, [0, 1]);
  assert.equal(resolveMaterial({ envLight: 2 }).envLight, 1);
});

test("analytical springs are frame-rate independent and respect tempo", () => {
  const s60 = new Spring(0, 190, 15);
  const s120 = new Spring(0, 190, 15);
  s60.target = s120.target = 1;
  for (let i = 0; i < 15; i++) s60.step(1 / 60);
  for (let i = 0; i < 30; i++) s120.step(1 / 120);
  assert.ok(Math.abs(s60.value - s120.value) < 1e-6);
  const crit = new Spring(0, 100, 20);
  crit.target = 1;
  crit.step(0.1);
  assert.ok(crit.value > 0 && crit.value < 1);
  const over = new Spring(0, 100, 30);
  over.target = 1;
  over.step(0.1);
  assert.ok(over.value > 0 && over.value < 1);
  setMotionTempo("quick");
  assert.equal(getMotionTempo(), "quick");
  setMotionTempo("default");
  assert.equal(getMotionTempo(), "default");
});

test("DOM painter parses CSS gradients, stops, radii and region overlap", () => {
  assert.deepEqual(splitTopLevel("rgb(255, 0, 0), linear-gradient(90deg, #f00, #00f)"), ["rgb(255, 0, 0)", "linear-gradient(90deg, #f00, #00f)"]);
  const lin = parseLinearGradient("linear-gradient(90deg, #f00, #00f)", 0, 0, 240, 120);
  assert.ok(lin);
  assert.ok(Math.abs(lin.x0 - 0) < 1e-6 && Math.abs(lin.x1 - 240) < 1e-6);
  assert.deepEqual(lin.stops, [{ color: "#f00", offset: 0 }, { color: "#00f", offset: 1 }]);
  const dir = parseLinearGradient("linear-gradient(to bottom right, red 20%, green, blue 80%)", 10, 20, 100, 100);
  assert.ok(dir && dir.stops.length === 3);
  assert.ok(Math.abs(dir.stops[1].offset - 0.5) < 1e-6);
  const rad = parseRadialGradient("radial-gradient(circle closest-side at 25% 50%, #fff, #000)", 0, 0, 200, 100);
  assert.ok(rad);
  assert.equal(rad.cx, 50);
  assert.equal(rad.cy, 50);
  assert.equal(rad.rx, 50);
  const conic = parseConicGradient("conic-gradient(from 90deg at 50% 50%, red, blue)", 0, 0, 100, 100);
  assert.ok(conic && conic.stops.length === 2);
  assert.deepEqual(resolveRadii(["80px", "80px", "0px", "0px"], 100, 100), [50, 50, 0, 0]);
  assert.equal(rectsOverlap({ x: 0, y: 0, w: 50, h: 50 }, { x: 40, y: 40, w: 50, h: 50 }), true);
  assert.equal(rectsOverlap({ x: 0, y: 0, w: 50, h: 50 }, { x: 60, y: 0, w: 50, h: 50 }), false);
});

test("frost=0 stays sharp in full adaptation, smooth adaptation avoids abrupt jumps, and ripple defaults off", () => {
  const clearFull = resolveMaterial({ adaptation: "full", frost: 0 });
  const stats = { mean: [0.5, 0.5, 0.5], samples: [[0, 0, 0], [1, 1, 1]], complexity: 1, dark: false, average: 0.35 };
  const clearResult = adaptiveMaterial(clearFull, stats, [1, 1, 1], null);
  assert.equal(clearResult.material.frost, 0);
  // Mid-luminance average (0.35) produces a smooth intermediate tint rather than binary 0.045/0.985 jump
  assert.ok(clearResult.tint[0] > 0.2 && clearResult.tint[0] < 0.8);
  // Single dark outlier in 144 bright samples does not collapse transparency
  const mostlyWhite = Array.from({ length: 144 }, (_, i) => (i === 0 ? [0, 0, 0] : [1, 1, 1]));
  const resilient = adaptiveMaterial(resolveMaterial({ adaptation: "contrast" }), { mean: [0.99, 0.99, 0.99], samples: mostlyWhite, complexity: 0.1, dark: false, average: 0.99 }, [1, 1, 1], null);
  assert.equal(resilient.material.transparency, defaults.transparency);
  assert.equal(defaults.adaptationDuration, 500);
  assert.equal(ranges.adaptationDuration[1], 2000);
  assert.equal(motionDefaults.ripple, 0);
  assert.equal(resolveMotion({ ripple: 2 }).ripple, 1);
});

test("QualityMonitor adapts down on sustained slow frames and recovers on fast frames", () => {
  const monitor = new QualityMonitor();
  assert.equal(monitor.tier, "high");
  // Ignores outlier spikes (> 250ms) and brief spikes interspersed with normal frames
  assert.equal(monitor.sample(500), false);
  assert.equal(monitor.tier, "high");
  for (let i = 0; i < 40; i++) {
    assert.equal(monitor.sample(i % 2 === 0 ? 32 : 10), false);
  }
  assert.equal(monitor.tier, "high");
  // 45 slow work frames (> 28ms) step high -> medium, another 45 step medium -> low
  for (let i = 0; i < 44; i++) assert.equal(monitor.sample(32), false);
  assert.equal(monitor.sample(32), true);
  assert.equal(monitor.tier, "medium");
  for (let i = 0; i < 44; i++) assert.equal(monitor.sample(32), false);
  assert.equal(monitor.sample(32), true);
  assert.equal(monitor.tier, "low");
  // 25 fast work frames (< 10ms) recover low -> medium -> high
  for (let i = 0; i < 24; i++) assert.equal(monitor.sample(6), false);
  assert.equal(monitor.sample(6), true);
  assert.equal(monitor.tier, "medium");
  for (let i = 0; i < 24; i++) assert.equal(monitor.sample(6), false);
  assert.equal(monitor.sample(6), true);
  assert.equal(monitor.tier, "high");
  assert.equal(resolveQuality("low", "high"), "low");
  assert.equal(resolveQuality("medium", "high"), "medium");
  assert.equal(resolveQuality("high", "low"), "high");
  assert.equal(resolveQuality("auto", "medium"), "medium");
  setGlassQuality("low");
  assert.equal(getGlassQuality(), "low");
  assert.equal(resolveQuality(undefined, "high"), "low");
  setGlassQuality("auto");
  assert.equal(getGlassQuality(), "auto");
});

test("variantPresets resolve within valid ranges and parseVariant validates names", () => {
  for (const name of ["button", "card", "dock", "pill", "sheet"]) {
    assert.equal(parseVariant(name), name);
    const preset = variantPresets[name];
    assert.ok(preset && preset.material && preset.motion);
    const resolved = resolveMaterial(preset.material);
    for (const key of numericKeys) {
      assert.ok(resolved[key] >= ranges[key][0] && resolved[key] <= ranges[key][1], `${name}.${key}`);
    }
  }
  assert.equal(parseVariant("invalid"), undefined);
  assert.equal(parseVariant(null), undefined);
});

test("computeCssFallbackVars mirrors WebGL material properties into CSS fallback tokens", () => {
  const clear = computeCssFallbackVars(resolveMaterial({ frost: 0, transparency: 1, shadow: 0, bloom: 0, strokeThickness: 0 }), [1, 1, 1], [1, 1, 1]);
  assert.equal(clear["--_glass-fb-blur"], "0.0px");
  assert.equal(clear["--_glass-fb-shadow"], "none");
  assert.equal(clear["--_glass-fb-edge-w"], "0.00px");

  const obsidian = computeCssFallbackVars(
    resolveMaterial({ frost: 0.6, transparency: 0.78, lightAngle: 45, shadow: 0.5, strokeThickness: 1.5 }),
    [0.06, 0.09, 0.16],
    [0.8, 0.9, 1],
  );
  assert.ok(parseFloat(obsidian["--_glass-fb-blur"]) > 10);
  assert.ok(obsidian["--_glass-fb-bg"].startsWith("rgb(15 23 41 / "));
  assert.ok(obsidian["--_glass-fb-sheen"].includes("225deg"));
  assert.notEqual(obsidian["--_glass-fb-shadow"], "none");
});

test("MaterialTransition interpolates smoothly, clamps spring overshoot, and supports mid-flight retargeting", async () => {
  const clear = { material: resolveMaterial({ frost: 0, transparency: 1, ior: 1.5, lightAngle: -170, dispersionMode: "artistic" }), tint: [1, 1, 1], lightColor: [1, 1, 1] };
  const frosted = { material: resolveMaterial({ frost: 0.8, transparency: 0.7, ior: 1.8, lightAngle: 170, dispersionMode: "physical" }), tint: [0, 0, 0], lightColor: [0.8, 0.9, 1] };
  const tr = new MaterialTransition(clear);
  const p1 = tr.start(clear, frosted, { duration: 200, easing: "linear" });
  assert.equal(tr.moving, true);
  const mid = tr.step(0.1);
  assert.ok(Math.abs(mid.material.frost - 0.4) < 0.02);
  assert.ok(Math.abs(mid.material.transparency - 0.85) < 0.02);
  // Linear-energy RGB midpoint between 1 and 0 is sqrt(0.5) ≈ 0.707
  assert.ok(Math.abs(mid.tint[0] - Math.SQRT1_2) < 0.02);
  // Shortest arc from -170° to +170° passes through ±180°, not 0°
  assert.ok(Math.abs(Math.abs(mid.material.lightAngle) - 180) < 1);
  // Interrupt mid-flight back to clear with spring easing (no snap!)
  const p2 = tr.start(mid, clear, { duration: 240, easing: "spring" });
  await p1;
  assert.ok(Math.abs(tr.value.material.frost - mid.material.frost) < 1e-6);
  for (let i = 0; i < 120 && tr.moving; i++) {
    const s = tr.step(1 / 60);
    assert.ok(s.material.frost >= 0 && s.material.frost <= 1);
    assert.ok(s.material.ior >= 1 && s.material.ior <= 2.4);
  }
  await p2;
  assert.equal(tr.moving, false);
  assert.equal(tr.value.material.frost, 0);
});

test("optical debugger module imports cleanly outside a browser", async () => {
  const { enableGlassDebugger } = await import("../dist/debug.js");
  const handle = enableGlassDebugger();
  handle.select(null);
  handle.destroy();
});
