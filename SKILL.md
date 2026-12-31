---
name: glassy
description: Integrate and configure Glassy (@edinstvo/glass) WebGL2 liquid-glass web components, materials, shapes, motion, and backdrop adaptation.
---

# Glassy (`@edinstvo/glass`) Agent Guide

## Install & Import

- **Package name:** `@edinstvo/glass` (zero runtime dependencies, WebGL2 + Canvas2D DOM backdrop painter, automatic CSS `backdrop-filter` fallback).
- **Web Components:** `import "@edinstvo/glass/define";` registers `<edinstvo-glass>` and `<edinstvo-glass-group>`.
- **React / Next.js:** `import { Glass, GlassGroup } from "@edinstvo/glass/react";` (SSR-safe, typed, optional `react >= 18` peer).
- **Optical Debugger (dev-only HUD):** `import { enableGlassDebugger } from "@edinstvo/glass/debug";`
- **Programmatic API:** `import { attachGlass, defineGlass, registerGlassTheme, saveGlassTheme, setGlassTheme, setSceneLight, setSceneMaterial, setMotionTempo, setGlassQuality } from "@edinstvo/glass";`
- **No-JS / CSS fallback stylesheet:** `import "@edinstvo/glass/glass.css";`
- **Plain HTML (no bundler):** `import "https://esm.sh/@edinstvo/glass/define";`

## Key Attributes & Material Properties

| Attribute / Prop | Range / Values | Default | Notes |
| --- | --- | --- | --- |
| `material` | `regular` \| `clear` \| custom theme | — | Built-in or custom registered theme (also via `--glass-material`) |
| `theme` | custom theme name | — | Applies a registered/saved theme (`--glass-theme`, `registerGlassTheme`) |
| `variant` | `button` \| `card` \| `dock` \| `pill` \| `sheet` | — | Role preset combining balanced optics + spring motion (`--glass-variant`) |
| `engine` | `auto` \| `webgl` \| `css` | `auto` | Per-element renderer override (`css` uses Material-Synced CSS Fallback; `--glass-engine`) |
| `disabled` | boolean (`disabled` / `aria-disabled="true"`) | `false` | Disables springs, click effects, and reactive optics; sets `data-glass-disabled` |
| `frost` | `0`–`1` | `0.18` | Frosted Gaussian blur strength (`0` = crystal sharp, no blur) |
| `refraction` | `0`–`1` | `0.65` | Snell refraction bend strength |
| `ior` | `1`–`2.4` | `1.5` | Refractive index (`1` = no bend) |
| `thickness` | `0`–`96` | `18` | Optical thickness in CSS px |
| `depth` | `0`–`96` | `12` | Curved bevel band width |
| `dispersion` | `0`–`1` | `0.2` | Chromatic separation (7-tap spectral when spread ≥ 0.2px) |
| `dispersion-mode` | `artistic` \| `physical` | `artistic` | Cauchy spectral approximation in `physical` mode |
| `transparency` | `0`–`1` | `0.96` | Mix between backdrop and `tint` |
| `tint` | CSS color \| `auto` | `auto` | Material tint (supports per-child blending in groups) |
| `shadow` | `0`–`1` | `0.22` | Fragment-shader SDF drop shadow (works on all shapes & groups) |
| `light` / `glint` / `rim` | `0`–`1` | `0.3` / `0.35` / `0.25` | Studio light, specular highlight, edge rim |
| `reflection` | `0`–`1` | `0` | Dielectric Fresnel environment reflection |
| `adaptation` | `off` \| `tint` \| `contrast` \| `full` | `off` | WCAG-targeted adaptive contrast, `data-glass-tone="light\|dark"`, `--glass-foreground` / `--glass-ink` |
| `adaptation-duration` | `0`–`2000` | `500` | Smooth adaptive transition duration in ms |
| `shape` | `rounded-rect` \| `circle` \| `ellipse` \| `superellipse` \| `path` | `rounded-rect` | `rounded-rect` supports 4 individual CSS `border-radius` corners |
| `tempo` | `default` \| `quick` | `default` | Analytical spring speed preset |
| `merge` | `0`–`64` | `0` | Smooth SDF union radius inside `<edinstvo-glass-group>` |
| `pull` / `press` / `jelly` | `0`–`1` | `0.35` / `0.5` / `0.6` | Rubber-band drag pull, press swell, out-of-phase liquid wobble |
| `ripple` | `0`–`1` (or boolean) | `0` | Optical click refraction wave (`<edinstvo-glass ripple>` or `--glass-ripple`) |
| `quality` | `auto` \| `low` \| `medium` \| `high` | `auto` | Adaptive GPU scaling (`medium` = 1.5× DPR + 5-tap + 768px blur; `low` = 1× DPR + 3-tap + 512px blur) with smooth 360ms transitions (`data-glass-quality-transition`) and idle auto-recovery to `high` |
| `env-light` | `0`–`1` | `0` | Per-pixel environment-aware rim color catch & soft inward edge scatter |
| `magnify` | `0.5`–`3` | `1` | Optical lens magnification (`> 1` loupe, `< 1` concave; also `--glass-magnify`) |
| `click-effect` | `off` \| `freeze` \| `melt` \| `defrost` \| `crack` \| `prism` \| `ripple` | `off` | Shader click effect (`freeze` shorthand also supported; `--glass-click-effect`) |
| `click-mode` | `toggle` \| `hold` \| `pulse` \| `once` | `toggle` | Trigger mode (`pulse` default for `prism`/`ripple`; `--glass-click-mode`) |
| `effect-strength` / `effect-duration` | `0`–`1` / `100`–`4000` ms | `0.75` / `650` | Effect intensity and duration (`1300` ms default for `melt`/`defrost`) |
| `effect-grain` / `effect-width` / `effect-spread` | `0`–`1` / `0.2`–`2.5` / `0`–`2.5` | `0.35` / `1` / `1` | Fracture/bubble density, wave/thaw ring width, RGB split strength |
| `effect-tint` | CSS color \| `auto` \| `none` | `auto` | Custom wave or ice color (`auto` = rainbow for `prism`, cyan for `freeze`) |
| `reactive` / `reactive-strength` | `off` \| `pointer` \| `proximity` \| `scroll` / `0`–`1` | `off` / `0.5` | Declarative reactive light/glint/refraction (`--glass-reactive`, `--glass-reactive-strength`) |
| `debug` | `off` \| `normals` \| `displacement` \| `bevel` \| `fresnel` | `off` | Shader diagnostic visualization (pair with `el.inspect()` or `@edinstvo/glass/debug`) |

## Transitions, Effects, Reactive Optics & Inspection

- `await el.transitionTo("clear" | "regular" | customTheme | MaterialLayer, { duration?: number, easing?: "ease" | "linear" | "spring" })` smoothly morphs material optics on one element with mid-flight retargeting.
- `await el.whenReady()` resolves to `"webgl" | "css"` after the first frame; lifecycle events `glass-ready`, `glass-fallback`, and `glass-quality` bubble from the host.
- `el.snapTo(targetEl, { inset? })` / `group.moveIndicator(targetEl)` smoothly glide a liquid glass indicator pill over active tabs/buttons; `el.refresh()` manually re-reads CSS tokens.
- `defineGlass("my-glass", { theme, variant, material })` registers a branded custom tag + `-group` with baked-in defaults.
- `el.triggerEffect({ x?, y?, effect? })`, `el.clearEffect()`, `el.toggleEffect({ x?, y?, effect? })`, `el.freeze()`, `el.unfreeze()`, `el.toggleFreeze()` drive click effects programmatically; emits `glass-effect` event and sets `data-glass-effect-active` / `data-glass-frozen`.
- `const unbind = el.bindOptics({ source: "pointer" | "proximity" | "scroll", radius?, map: { [NumericKey]: [min, max] } })` binds live pointer/proximity/scroll signals to any numeric material property.
- `el.inspect()` returns engine status, quality tier, backdrop metadata, effective material, skipped effects, frame timing, and actionable diagnostics.

## Reactive CSS Custom Properties

- All `--glass-*` tokens (`--glass-frost`, `--glass-tint`, `--glass-depth`, `--glass-theme`, `--glass-variant`, `--glass-engine`, `--glass-ripple`, etc.) automatically re-evaluate on `:hover`, `:active`, `:focus-visible`, `@media (prefers-color-scheme: dark)`, and `class` / `style` / `aria-*` / `disabled` / `data-state` changes on the host or `<html>`/`<body>`.

## Backdrop, Fallback & Readiness

- `source="auto"` (default) auto-detects `<img>`, `<canvas>`, `<video>`, CSS backgrounds, and composite HTML content behind the glass via the built-in Canvas2D DOM painter.
- Material-Synced CSS fallback automatically mirrors `frost`, `tint`, `transparency`, `light`, `lightAngle`, `rim`, `strokeThickness`, `shadow`, `bloom`, and `lift` until `[data-glass-ready]` is set (or whenever `engine="css"` / fallback is active).
- Cross-origin `<img>` backdrops require `crossorigin="anonymous"` and valid CORS headers; transient errors and `webglcontextlost` recover automatically back to WebGL without losing click-effect or reactive-optics bindings.
