# Changelog

## 1.2.5

- Add **Custom Glass Themes** (`registerGlassTheme`, `saveGlassTheme`, `deleteGlassTheme`, `getGlassTheme`, `listGlassThemes`, `setGlassTheme`, `getGlobalGlassTheme`, `exportGlassThemes`, `importGlassThemes`, `loadSavedGlassThemes`), `<edinstvo-glass theme="...">` / `--glass-theme`, and branded custom tags via `defineGlass(tag, { theme, variant, material })`.
- Add **Role Variants** (`variant="button | card | dock | pill | sheet"`, `--glass-variant`, `variantPresets`) pairing balanced optics with tailored spring motion presets.
- Add **Medium WebGL2 Quality Tier** (`quality="auto | low | medium | high"`): `medium` runs full WebGL2 at `1.5×` DPR, 5-tap linear-energy dispersion, and `768px` blur (~35–45% lighter on Retina/HiDPI while visually matching `high`).
- Add **Per-Element Engine Selection** (`engine="auto | webgl | css"`, `--glass-engine`) and **Material-Synced CSS Fallback** (`computeCssFallbackVars`): CSS fallback automatically mirrors the element's `frost`, `tint`, `transparency`, `refraction`, `light`, `lightAngle`, `lightColor`, `rim`, `glint`, `strokeThickness`, `shadow`, `bloom`, and `lift` into `--_glass-fb-*` variables.
- Add **Seamless Optical Quality Transitions** (360ms crossfade across `high ↔ medium ↔ low` with `data-glass-quality-transition`), higher steady-state threshold (`> 28ms` × 45 frames), and 1.5s idle auto-recovery back to `high`.
- Add **Automatic WebGL Fallback Recovery** with exponential backoff, tab-visibility / viewport / scroll / `webglcontextrestored` recovery, and preserved click-effect / reactive-optics bindings across fallback transitions.
- Add **Element Ergonomics**: reactive `MutationObserver` on `class` / `style` / `aria-*` / `disabled`, `disabled` / `aria-disabled="true"` support (`data-glass-disabled`), `await el.whenReady()`, `el.refresh()`, `el.snapTo(target)` & `group.moveIndicator(target)` for sliding indicators, and `glass-ready` / `glass-fallback` / `glass-quality` CustomEvents.
- Upgrade `css/glass.css` with lighter blur radii, `contain: layout style`, realistic flat sheen/rim/shadow, role variant classes (`.glass-button`, `.glass-card`, `.glass-dock`, `.glass-pill`, `.glass-sheet`), `:focus-visible`, and `prefers-reduced-transparency` / `forced-colors` support.
- Deep 2D/WebGL performance & security hardening: 2-phase `tick()` (`measure()` → `update()`), cached `resolveBackdrop()`, shared `adoptedStyleSheets`, analytical `F0` Fresnel in shader flat-interior fast path, `globalCompositeOperation = "copy"` blit, rAF-coalesced reactive optics, fixed `probeCanvas` & `canvasPool` taint isolation, 14 GLSL ES 3.00 `smoothstep` UB fixes, frosted bevel double-ring fix, debugger XSS escaping, theme prototype-pollution & DoS limits, and React `<Glass>` prop-clearing fixes.

## 1.2.4

- Add optical magnification lens (`magnify` `0.5–3`, default `1`, `--glass-magnify`, supported in `transitionTo()` and `@edinstvo/glass/react`): `> 1` magnifies the backdrop like a real loupe with smooth bevel transition, `< 1` acts as a concave lens.
- Add shader-driven interactive click optical effects (`click-effect="freeze | melt | defrost | crack | prism | ripple | off"` + `freeze` shorthand):
  - `freeze`: transparent deep Baikal-style ice with 3-layer parallax angular fractures, internal slab refraction, and 2-layer suspended air bubbles.
  - `crack`: physical impact-centered glass fracture with per-shard 3D tilt/twist UV displacement, razor-thin light/dark optical facets, and chromatic RGB edge splits.
  - `melt`: progressive thermal thaw from the click point with intermediate de-fogging gradient, refractive water meniscus, and glistening condensation droplets.
  - `defrost`: multi-octave organic fog dissolution across random expanding pockets across the entire pane.
  - `prism`: expanding chromatic shockwave ring with tunable width, RGB spread, and custom or rainbow color.
- Add flexible click-effect configuration (`click-mode="toggle | hold | pulse | once"`, `effect-strength`, `effect-duration`, `effect-grain`, `effect-width`, `effect-spread`, `effect-tint` + matching `--glass-*` tokens), element/surface methods (`triggerEffect()`, `clearEffect()`, `toggleEffect()`, `freeze()`, `unfreeze()`, `toggleFreeze()`), runtime state attributes (`data-glass-effect-active`, `data-glass-frozen`), and `glass-effect` custom event.
- Add lightweight reactive optics (`reactive="pointer | proximity | scroll | off"`, `reactive-strength="0..1"`, `--glass-reactive`, `--glass-reactive-strength`) and programmatic `bindOptics({ source, radius?, map })` for binding pointer, proximity, or scroll signals to any numeric material property.

## 1.2.3

- Add official zero-dependency, SSR-safe React / Next.js adapter at `@edinstvo/glass/react` (`<Glass>` and `<GlassGroup>` with `forwardRef`, full TypeScript props, and automatic DOM property syncing for `source`, `material`, and `geometry`).
- Add adaptive performance scaling (`quality="auto" | "low" | "high"`, `--glass-quality`, and `setGlassQuality()` / `getGlassQuality()`): tracks active frame work times and smoothly steps down to `low` (DPR cap `1`, 3-tap dispersion, `512px` blur cap, `data-glass-quality="low"`) on sustained heavy frames, recovering automatically when frames stay fast.
- Add coordinated material-to-material transitions via `glass.transitionTo(target, { duration, easing })` and `surface.transitionTo(...)` (`"ease" | "linear" | "spring"`, seamless `frost="0"` crossfade, linear-energy RGB mixing, shortest-arc `lightAngle`, mid-flight retargeting with preserved spring momentum, and `data-glass-transitioning`).
- Add environment-aware rim lighting (`env-light` / `envLight` `0–1`, `--glass-env-light`) that samples nearby bright/colored backdrop elements per pixel from `uBackdrop` mipmaps to tint the glass bevel, outer hairline, and soft internal edge scatter with zero CPU readbacks.
- Add two-tier Optical Debugger: zero-overhead core `debug="off" | "normals" | "displacement" | "bevel" | "fresnel"` + `glass.inspect()`, plus an opt-in floating HUD overlay at `@edinstvo/glass/debug` (`enableGlassDebugger()`).
- Fix multi-surface async backdrop image / inline SVG loading in `src/capture.ts` and spurious `BackdropAnalyzer` timer on animated `<canvas>` backdrops.

## 1.2.2

- Update `README.md`, `SKILL.md`, and `docs/recipes.md` for `1.2.1` features: `material="regular" | "clear"` (`--glass-material`), reactive `--glass-*` custom properties, `ripple`, `data-glass-tone` / `--glass-ink`, updated `adaptation-duration` defaults (`500ms`, range `0–2000ms`), and `EdinstvoAI/glassy` repository links.
- Add copy-paste recipes for Adaptive Header with Auto-Contrast Tone and Reactive CSS Hover Card with Click Ripple.

## 1.2.1

- Fix `frost="0"` sharpness: stop forcing `mip-LOD` / bevel `squeeze` in the fragment shader when `uFrost <= 0`, and prevent `adaptation="full"` from adding frost on top of an explicit `frost="0"`.
- Soften the outer luma-adaptive hairline so unlit sides fade cleanly instead of drawing a uniform border frame around the contour.
- Fix resource leaks on `disconnect()` and `source` changes: release `MutationObserver`, `ResizeObserver`, pending timers, capture canvases, `stack` offscreen buffer, and `pathTextures` GPU textures.
- Fix stuck press/glow on right-click (`contextmenu`), secondary pointers, and window `blur`.
- React to `<video>` `play`/`pause`/`seeked`/`ended` events and dynamic `<img>.src` reloads automatically.
- Support the HTML `material="regular" | "clear"` attribute (and `--glass-material` CSS custom property).
- Make adaptive transitions smoother (`τ = duration / 3`, default `adaptationDuration` `500ms`, range up to `2000ms`, smooth luminance interpolation for `automatic` tint, 8th-percentile `worstContrast`, and `80ms` analysis cadence).
- Expose `data-glass-tone="light" | "dark"` and `--glass-ink` synced with `--glass-foreground` for automatic content contrast.
- Add optical click refraction wave (`ripple` attribute / `--glass-ripple` motion option, respecting `prefers-reduced-motion`).
- Make `--glass-*` CSS custom properties reactive on `:hover`, `:active`, `:focus`, and root `class`/`data-theme` changes.

## 1.2.0

- Replace `SVG <foreignObject>` DOM capture with a zero-dependency Canvas2D DOM painter supporting region culling, gradients, per-corner radii, borders, `clip-path`, text layout via `Range.getClientRects()`, `<img>`/`<canvas>`/`<video>`/inline `<svg>`, LRU canvas pooling, and `texSubImage2D` texture updates.
- Support composite HTML backdrops automatically under `source="auto"`.
- Add 4 individual corner radii (`vec4` `uRadii`) for asymmetric CSS `border-radius`.
- Render contour-hugging dual-layer SDF drop shadows (`shadow`, default `0.22`) directly in the fragment shader for all shapes and merged groups.
- Upgrade chromatic dispersion to a 7-tap spectral integration pass when spread reaches subpixel thresholds, and add subtle warm inner-bevel caustics.
- Blend per-child `tint` and press-glow smoothly across merged bridges in `edinstvo-glass-group`.
- Replace explicit Euler springs with closed-form analytical damped harmonic oscillators (frame-rate independent at 60/120 Hz), adding out-of-phase hover/press liquid wobble, volume-preserving rubber-band `pull`, and `setMotionTempo` / `tempo` (`default` | `quick`).
- Keep CSS fallback visible until the first WebGL2 frame paints (`data-glass-ready`) and restore WebGL surfaces cleanly after backdrop recovery or context restore.
- Add container-aware `scroll` filtering, uniform diff-caching in `Renderer`, and a headless Chrome performance budget check (`npm run test:perf`).
- Rebrand documentation and logo to **Glassy** (package name `@edinstvo/glass` and custom elements remain unchanged), add interactive recipes (`docs/recipes.md`) and `SKILL.md`.

## 1.1.6

- Change the default material to a clearer, thicker lens. Thickness is 18 px, depth 12 px, refraction 0.65, transparency 0.96 and frost 0.18. Existing explicit settings retain their values.
- Compute directional highlights from the surface normal and light/view half vector.
- Project environment samples along the reflected ray. Frost controls reflection roughness.
- Reduce default bloom and lift to retain backdrop contrast. Glint now defaults to 0.35.

Reflection uses the supplied 2D backdrop. The model cannot reconstruct hidden surroundings. Safari 27.2 CI compatibility remains unresolved.

## 1.1.5

- Preserve stronger backdrop displacement at curved edges and restore detail there on frosted glass.
- Tie artistic color separation to the refracted ray.
- Use an explicit canvas backdrop and a grid in the dev demo. The inspector identifies CSS fallback.

## 1.1.4

- Smooth backdrop adaptation, including the return to manual material settings.
- Preserve the actual backdrop beneath foreground panels and on partly visible surfaces.
- Preserve lower glass across dense stacks and keep blur enabled in the merge demo.
- Add SVG, ellipse and superellipse geometry, configurable optical thickness and IOR, and separate artistic and physical dispersion modes.
- Reuse rendering resources and bound caches. Restore the full Gaussian kernel to avoid sampling stripes.
- Add rendering regressions for merged edges, deep lenses, blur, adaptation and layered composition.

Known issue: Safari 27.2 on GitHub's macOS runner fails backdrop/layer pixel checks and the merge fixture can reach an uninitialized canvas. Firefox CI and local Safari 27.0.1 checks passed. Safari 27.2 compatibility is not established by this release.

The optical model remains a two-dimensional, screen-space approximation. Reflections use the supplied scene image. No separate 3D renderer is included.
