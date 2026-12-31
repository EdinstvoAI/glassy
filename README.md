<picture>
  <source media="(prefers-color-scheme: dark)" srcset="logo-dark.png">
  <img src="logo.png" alt="Glassy" width="180">
</picture>

Glassy is a simple library for real glass on the web.

At its core is a WebGL lens that bends light through a curved edge, splits colours and frosts what is behind it, the same on macOS and Windows. It comes as one web component with no dependencies.

## Documentation

See the full documentation, with a playground and examples, at [glass.makark.ru/docs](https://glass.makark.ru/docs/).

## Installation and first glass

Copy [the complete example](examples/first-glass/index.html) as `index.html` into a new project directory. It draws its own grid and uses a 176 × 52 px glass control, so there is no image to download.

### HTML without a build step

Run these commands from the example directory, then open [localhost:8000](http://127.0.0.1:8000/). The import map in the example points directly to the installed ES module:

```bash
npm init -y
npm install --save-exact @edinstvo/glass@1.2.5
python3 -m http.server 8000 --bind 127.0.0.1
```

### npm with a bundler

Start in a second clean directory with the same `index.html`. Remove the `<script type="importmap">…</script>` block. Vite resolves the unchanged `@edinstvo/glass/define` import via the package exports:

```bash
npm init -y
npm install --save-exact @edinstvo/glass@1.2.5
npm install --save-dev --save-exact vite@6.4.5
npx vite --host 127.0.0.1
```

Open [localhost:5173](http://127.0.0.1:5173/). To verify the production bundle, run `npx vite build`.

The grid should bend near the control’s edge and the status should read **WebGL · canvas 480×240**. If the element never registers, check the browser console for a module error and confirm you opened the HTTP URL. If the backdrop is missing or solid, check that `source="#scene"` matches a painted canvas. With WebGL disabled or a blocked cross-origin image, CSS fallback keeps the label readable and blurs the actual page backdrop. See the [Backdrop guide](https://glass.makark.ru/docs/backdrop/).

See [docs/recipes.md](docs/recipes.md) for copy-paste UI patterns (travelling lens tabs, droplet action buttons, slide-to-confirm, morphing popovers) and [SKILL.md](SKILL.md) for AI coding agent integration.

## Exports

- `@edinstvo/glass` - `attachGlass`, the element classes, defaults and ranges of every setting.
- `@edinstvo/glass/define` - Registers `edinstvo-glass` and `edinstvo-glass-group`.
- `@edinstvo/glass/react` - SSR-safe React / Next.js `<Glass>` and `<GlassGroup>` components with full TypeScript props (`react >= 18` optional peer).
- `@edinstvo/glass/debug` - Opt-in floating Optical Debugger HUD (`enableGlassDebugger()`) for inspecting render stages, effective materials, skipped effects, and diagnostics without bloating production bundles.
- `@edinstvo/glass/glass.css` - Base materials on `backdrop-filter`, for pages without JavaScript or a GPU.

## React & Next.js

```tsx
import { Glass, GlassGroup } from "@edinstvo/glass/react";

export function Hero() {
  return (
    <GlassGroup merge={24} material="regular">
      <Glass ripple quality="auto" style={{ padding: "14px 24px" }}>
        Liquid Glass
      </Glass>
    </GlassGroup>
  );
}
```

## Adaptive quality (`quality`), `env-light`, `transitionTo`, and Optical Debugger

- **`quality="auto" | "low" | "high"`**: defaults to `"auto"`, stepping down to `"low"` (DPR cap `1`, 3-tap dispersion, `512px` blur cap, `data-glass-quality="low"`) on sustained heavy frames and recovering automatically. Override per element (`quality`, `--glass-quality`) or globally via `setGlassQuality("low")`.
- **`env-light="0..1"`**: per-pixel environment-aware rim lighting that catches the color of nearby bright elements along the bevel and outer edge with soft inward color scatter.
- **`glass.transitionTo(target, { duration, easing })`**: smoothly transitions a single glass element between `"clear"`, `"regular"`, or any custom `MaterialLayer` using `"ease"`, `"linear"`, or `"spring"` with seamless mid-flight interruption.
- **Optical Debugger**: set `debug="normals" | "displacement" | "bevel" | "fresnel"` or call `glass.inspect()`, or import `enableGlassDebugger` from `@edinstvo/glass/debug` for a floating HUD overlay.

## Regular and Clear

Glassy includes two opt-in material presets. `regular` softens busy
backgrounds and adapts the foreground. `clear` preserves detail (`frost="0"`) and is intended
for media. Add a local scrim to labels where the photograph needs more
contrast.

```html
<edinstvo-glass material="regular">Adaptive glass</edinstvo-glass>
<edinstvo-glass material="clear">Crystal clear over media</edinstvo-glass>
```

```css
edinstvo-glass { --glass-material: regular; }
```

```js
import { materialPresets } from "@edinstvo/glass";

glass.material = { ...materialPresets.regular, lightAngle: 35 };
// Use materialPresets.clear for media.
```

## Reactive CSS custom properties & click ripple

All `--glass-*` tokens (`--glass-frost`, `--glass-tint`, `--glass-depth`, `--glass-material`, `--glass-ripple`, etc.) update automatically on `:hover`, `:active`, `:focus-visible`, `@media (prefers-color-scheme: dark)`, and `class` / `data-theme` changes on `<html>` or `<body>`:

```css
edinstvo-glass { --glass-frost: 0.14; --glass-depth: 12; }
edinstvo-glass:hover { --glass-frost: 0.04; --glass-depth: 18; }
.dark edinstvo-glass { --glass-tint: #0a0a0c; }
```

Add `ripple` (or `ripple="0.7"` / `--glass-ripple`) for an optical refraction wave on primary click (respects `prefers-reduced-motion`):

```html
<edinstvo-glass ripple>Click me</edinstvo-glass>
```

Compare them with previous releases using the [local optics bench](test/evidence/README.md).

## Contributing

Glassy is open source and we appreciate issue reports and pull requests.

### Setting up for development

Initialize the repo:

```bash
git clone https://github.com/EdinstvoAI/glassy.git
cd glassy
npm ci
```

Run the bench:

```bash
npm run demo
```

Click a glass element to select it. The outline and inspector heading show the current target, and the controls read its settings. Merged shapes share one material: select **Edit group material** to edit that surface, or edit motion on the individual shape. Unmerged elements can have their own material settings.

Test:

```bash
npm test
```

## License

[MIT](LICENSE)

## Thickness

`thickness` sets the optical distance between the front and back surfaces in CSS pixels, from `0` to `96` (default `18`). `depth` controls the curved surface profile. `strokeThickness` independently sets the visible rim width, from `0` to `8` CSS pixels (default `1`).

```html
<edinstvo-glass thickness="18" stroke-thickness="1" refraction="0.45">Content</edinstvo-glass>
```

A local material layer can override each property independently; `inherit` keeps the parent value and `default` restores the engine default. Refraction uses the travel distance through an approximated curved front surface and a flat back surface, with the configured refractive index. This is an orthographic screen-space model; it does not provide a rotatable 3D mesh or multiple internal reflections.

## Lighting

Set the light once for the page. Any element can replace one setting and keep the rest.

```js
import { setSceneLight } from "@edinstvo/glass";

setSceneLight({ direction: "top-left", intensity: "80%", color: "white", softness: 0.6 });
```

```html
<edinstvo-glass light-color="blue" reflection="0.6" dynamic-refraction="0.5"></edinstvo-glass>
```

See [Lighting](https://glass.makark.ru/docs/lighting/).

## Background adaptation

Adaptation is off by default. Enable it per element or once for the scene:

```js
import { setSceneMaterial } from "@edinstvo/glass";
setSceneMaterial({ adaptation: "full", adaptationStrength: 1 });
```

```html
<edinstvo-glass adaptation="contrast">Readable text</edinstvo-glass>
<edinstvo-glass adaptation="off" tint="#fff">Manual material</edinstvo-glass>
```

| Mode | What changes |
| --- | --- |
| `off` | No background analysis; all material values stay manual |
| `tint` | An automatic tint follows the local light/dark background; text stays under application control |
| `contrast` | Automatic tint, foreground and transparency adapt to sampled contrast |
| `full` | Contrast adaptation also raises frost on visually complex backgrounds |

`adaptationStrength` (`0`–`1`) blends the adjustment with your material. Explicit `tint` and `foreground` colors are retained. Set `foreground="auto"` for automatic black/white text. Modes `contrast` and `full` publish the chosen text color as `--glass-foreground` and `--glass-ink`, and set `data-glass-tone="light" | "dark"` on the host; web components apply it automatically to their content. With `attachGlass`, apply `color: var(--glass-foreground, var(--glass-ink, inherit))` to the text you want to adapt. Input tokens are `--glass-adaptation`, `--glass-adaptation-strength` and `--glass-text-color`.

Changes interpolate smoothly over time using `adaptationDuration` (`0`–`2000` ms, default `500`); this also applies when returning to a manual material. Set `adaptation-duration="0"` for immediate changes. Reduced-motion preferences skip interpolation. A settling transition schedules frames; once settled, it stops. The source is sampled at most once per 80 ms, and the contrast target is cached between samples.

`full` favors a stable glass appearance: under ordinary accessibility settings it changes configured transparency by at most 0.18 and raises frost by at most 0.18 (when `frost="0"` is explicitly set, `full` keeps it crystal sharp at `0`). Choose `contrast` when the sampled contrast target should take priority over transparency. Increased system contrast or reduced transparency can override those visual bounds in `full` as well. `data-glass-adapting` marks a transition; the sampled contrast estimate describes its target rather than every intermediate frame.

The engine samples a 12×12 crop of the supplied backdrop at most once per 80 ms per active surface. Samples include local color, luminance and variation. Samples are cached and analysis is not run for `off` or strength `0`. `setSceneMaterial(null)` clears scene material defaults; `setSceneLight` continues to override the lighting properties independently. Local `inherit` and `default` work per property.

Contrast modes target 4.5:1 for sampled colors, or 7:1 with `prefers-contrast: more`, using the [W3C relative luminance and contrast definition](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html). This is an estimate before optical distortion, lighting and final text rendering, not a WCAG compliance guarantee. Manual colors or reduced adaptation strength may prevent the target from being reached. `data-glass-contrast` reports the sampled estimate. Audit the rendered interface separately.

`prefers-reduced-transparency: reduce` lowers transparency in contrast modes. Forced colors hide the optical canvas and use system colors in web components. Neither preference starts a continuous animation loop.

## Surface geometry

```html
<edinstvo-glass shape="ellipse" style="width:240px;height:120px"></edinstvo-glass>
<edinstvo-glass shape="superellipse" curvature="5"></edinstvo-glass>
<edinstvo-glass shape="path" path="M50 0L100 100H0Z" view-box="0 0 100 100"></edinstvo-glass>
```

```js
const surface = attachGlass(element, {
  geometry: { shape: "path", path: "M50 0L100 100H0Z", viewBox: [0, 0, 100, 100] },
  material: { refraction: 0.4, depth: 12 },
});
surface.set({ geometry: { shape: "ellipse" } });
```

| Shape | Geometry |
| --- | --- |
| `rounded-rect` | CSS corner radius; existing default |
| `circle` | A circle inscribed in the shorter side of the element |
| `ellipse` | An ellipse spanning the element's width and height |
| `superellipse` | A continuous profile; `curvature` ranges from 2 (ellipse) to 8 |
| `path` | SVG path data mapped from `viewBox` into the element bounds |

Geometry changes the shader outline and its normals, so refraction, dispersion, rim, light and reflection follow that shape. It also participates in the existing group merging and layer composition. Set a web component's `.geometry` property to a new object to update it; geometry does not add a second renderer or context.

Paths accept path data only, not SVG markup, scripts or external resources. Use `fill-rule="evenodd"` or `geometry.fillRule` for alternate hole filling. Limits are 64 KiB of path data, 4096 commands and finite coordinates within ±1,000,000. Invalid markup is rejected by the property API; invalid attributes use the default outline with a console warning. Invalid native path syntax uses the view box. Limits bound input size, not the runtime of every browser's native path rasterizer.

Each custom outline is baked into a 256×256 signed distance tile. Raw and smoothed distances use 16-bit packed channels. Tiles share a per-surface atlas; only geometry changes rebuild it, and normal interaction reuses its GPU texture. GPU atlas caching targets at most four atlases and 32 MiB, excluding one active atlas if necessary. The distance transform follows the linear-time [Felzenszwalb–Huttenlocher method](https://cs.brown.edu/people/pfelzens/papers/dt-final.pdf).

Ellipses and superellipses use distance approximations. Small SVG details, highly concave paths, large elements and extreme aspect changes may reveal sampling or normal-field artifacts. Geometry controls the optical canvas; HTML layout and hit testing stay rectangular, and custom HTML content is not automatically clipped to a path. Custom paths have no automatic box shadow. CSS fallback uses the ordinary rounded rectangle rather than reproducing arbitrary path optics.

## Optical model

The screen-space lens uses Snell refraction with configurable `ior` (`1`–`2.4`, default `1.5`). `ior="1"` is optically matched to air and produces no geometric refraction. The curved profile has a height bounded by half the material thickness. `depth` defines its width. The ray offset uses a shallow thickness correction at the bevel. At grazing angles the lens blends in a sharper backdrop sample, so the bend remains visible on frosted glass.

Enabled environment reflections use the unpolarized dielectric Fresnel equations to mix reflected and transmitted colors. The equations and IOR convention follow [PBRT's dielectric interface description](https://pbr-book.org/4ed/Reflection_Models/Specular_Reflection_and_Transmission). `reflection="0"` still disables that contribution. The scene image is the available reflection source; this does not reconstruct a hidden 3D environment or simulate repeated internal reflections.

`dispersion-mode="artistic"` uses intentional RGB offsets. `dispersion-mode="physical"` uses a two-term Cauchy approximation at 610, 550 and 460 nm, with a generic coefficient of 0.004 µm² scaled by `dispersion`. This coefficient is illustrative, not a fitted optical glass catalog entry or a full spectral solution. Physical channel separation follows surface incidence and optical path, not the angle of the decorative directional light. `dispersion="0"` disables channel separation in both modes.

```html
<edinstvo-glass ior="1.5" reflection="1" dispersion-mode="physical"
  dispersion="0.5" thickness="12" depth="12" frost="0.1">
</edinstvo-glass>
```

## Optical magnification (`magnify`)

Set `magnify` (`0.5`–`3`, default `1`, or `--glass-magnify`) to turn any glass element into an optical magnifying loupe (`> 1`) or concave lens (`< 1`):

```html
<edinstvo-glass material="clear" magnify="1.55" shape="circle" depth="16" dispersion="0.22"></edinstvo-glass>
```

## Interactive click optical effects

Configure shader-driven click effects with `click-effect`, `click-mode`, and fine-grained tuning attributes (all also available as `--glass-*` CSS custom properties and React props):

| Attribute | Values / Range | Default | Notes |
| --- | --- | --- | --- |
| `click-effect` | `off` \| `freeze` \| `melt` \| `defrost` \| `crack` \| `prism` \| `ripple` | `off` | `freeze` shorthand attribute also enables `freeze` |
| `click-mode` | `toggle` \| `hold` \| `pulse` \| `once` | `toggle` (`pulse` for `prism`/`ripple`) | Interaction trigger behavior |
| `effect-strength` | `0`–`1` | `0.75` | Overall effect intensity |
| `effect-duration` | `100`–`4000` ms | `650` (`1300` for `melt`/`defrost`) | Transition / wave duration |
| `effect-grain` | `0`–`1` | `0.35` | Ice bubble density (`freeze`) or fracture density (`crack`) |
| `effect-width` | `0.2`–`2.5` | `1` | Wave ring width (`prism`, `ripple`) or thaw band width (`melt`, `defrost`) |
| `effect-spread` | `0`–`2.5` | `1` | Chromatic RGB dispersion split (`prism`, `crack`) |
| `effect-tint` | CSS color \| `auto` \| `none` | `auto` | Custom wave/ice color (`auto` = rainbow for `prism`, deep cyan for `freeze`) |

Programmatic methods on `<edinstvo-glass>` and `attachGlass()`: `triggerEffect({ x?, y?, effect? })`, `clearEffect()`, `toggleEffect({ x?, y?, effect? })`, `freeze({ x?, y? })`, `unfreeze()`, `toggleFreeze({ x?, y? })`. Dispatches `glass-effect` (`{ effect, active }`) and toggles `data-glass-effect-active` / `data-glass-frozen`.

## Reactive optics (`reactive` & `bindOptics`)

Drive material optics smoothly from pointer angle, cursor proximity, or viewport scroll:

```html
<edinstvo-glass material="clear" reactive="pointer" reactive-strength="0.9"></edinstvo-glass>
```

```js
const unbind = glass.bindOptics({
  source: "proximity",
  radius: 260,
  map: { magnify: [1, 1.24], dispersion: [0.05, 0.5], envLight: [0.25, 0.9] },
});
```

## Custom themes, role variants & element ergonomics (`1.2.5`)

- **Custom themes & branded tags:** `registerGlassTheme(name, layer)`, `saveGlassTheme(name, layer)` (`localStorage`), `setGlassTheme(name)`, `exportGlassThemes()`, `importGlassThemes(json)`, `<edinstvo-glass theme="obsidian">`, and `defineGlass("brand-glass", { theme: "obsidian", variant: "card" })`.
- **Role variants:** `variant="button | card | dock | pill | sheet"` (`--glass-variant`) pairs balanced optical defaults with tailored spring motion.
- **3-tier WebGL2 quality & per-element engine:** `quality="auto | low | medium | high"` (`medium` runs WebGL2 at `1.5×` DPR, 5-tap dispersion, `768px` blur with smooth 360ms transitions and 1.5s idle auto-recovery to `high`), plus `engine="auto | webgl | css"` (`--glass-engine`).
- **Material-Synced CSS Fallback & auto-recovery:** CSS fallback automatically mirrors `frost`, `tint`, `transparency`, `light`, `lightAngle`, `rim`, `strokeThickness`, `shadow`, `bloom`, and `lift`, and recovers back to WebGL automatically after transient errors or context restores.
- **Lifecycle, `disabled` & sliding indicators:** `await el.whenReady()`, `el.refresh()`, `el.snapTo(target)`, `group.moveIndicator(target)`, `disabled` / `aria-disabled="true"`, automatic CSS token updates on `class`/`style`/`aria-*` mutations, and `glass-ready` / `glass-fallback` / `glass-quality` events.

The implementation remains a 2D optical approximation with an orthographic view. Tint, lift, bloom, touch warping and contrast adaptation are appearance controls, so combining them does not constitute a fully energy-conserving spectral material. No 3D rotation or separate renderer is involved.
