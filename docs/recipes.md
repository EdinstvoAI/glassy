# Glassy Interactive Recipes

Copy-paste patterns built purely on `@edinstvo/glass` with zero external framework dependencies.

## 1. Travelling Lens Tabs

```html
<style>
  .tabs { position: relative; display: inline-flex; gap: 4px; padding: 6px; border-radius: 999px; background: rgb(0 0 0 / .25); }
  .tabs button { position: relative; z-index: 2; border: 0; background: none; color: #fff; padding: 10px 18px; font: 600 14px system-ui; cursor: pointer; }
  .lens { position: absolute; top: 6px; height: calc(100% - 12px); border-radius: 999px; pointer-events: none; transition: transform .35s cubic-bezier(.22,1,.36,1), width .35s cubic-bezier(.22,1,.36,1); }
</style>
<div class="tabs" id="tabs">
  <edinstvo-glass class="lens" id="lens" frost="0.12" refraction="0.7" dispersion="0.3" tempo="quick"></edinstvo-glass>
  <button data-tab="0">Overview</button>
  <button data-tab="1">Optics</button>
  <button data-tab="2">Motion</button>
</div>
<script type="module">
  import "@edinstvo/glass/define";
  const tabs = document.querySelectorAll("#tabs button");
  const lens = document.getElementById("lens");
  const move = (btn) => {
    lens.style.width = `${btn.offsetWidth}px`;
    lens.style.transform = `translateX(${btn.offsetLeft - 6}px)`;
  };
  tabs.forEach((btn) => btn.addEventListener("click", () => move(btn)));
  move(tabs[0]);
</script>
```

## 2. Droplet Merge Action Button

Uses `<edinstvo-glass-group>` with per-child `tint` and `merge` so the droplet smoothly fuses into the primary button on hover/press.

```html
<edinstvo-glass-group merge="26" frost="0.18" refraction="0.65" style="display:inline-flex; gap:10px; align-items:center;">
  <edinstvo-glass tint="#ff6b4a" style="padding:14px 26px; border-radius:999px; color:#fff; cursor:pointer;">
    Continue
  </edinstvo-glass>
  <edinstvo-glass tint="#ffffff" style="width:48px; height:48px; border-radius:50%; display:grid; place-items:center; cursor:pointer;">
    →
  </edinstvo-glass>
</edinstvo-glass-group>
```

## 3. Slide-to-Confirm

```html
<div id="track" style="position:relative; width:280px; height:56px; border-radius:999px; background:rgb(0 0 0 / .25); padding:4px; user-select:none;">
  <edinstvo-glass id="thumb" frost="0.15" refraction="0.7" pull="0.8" tempo="quick"
    style="width:48px; height:48px; border-radius:50%; display:grid; place-items:center; color:#fff; cursor:grab;">
    →
  </edinstvo-glass>
</div>
<script type="module">
  import "@edinstvo/glass/define";
  const track = document.getElementById("track");
  const thumb = document.getElementById("thumb");
  let startX = 0, dx = 0, active = false;
  const max = () => track.clientWidth - thumb.clientWidth - 8;
  thumb.addEventListener("pointerdown", (e) => { active = true; startX = e.clientX - dx; thumb.setPointerCapture(e.pointerId); });
  thumb.addEventListener("pointermove", (e) => {
    if (!active) return;
    dx = Math.max(0, Math.min(max(), e.clientX - startX));
    thumb.style.transform = `translateX(${dx}px)`;
  });
  thumb.addEventListener("pointerup", () => {
    active = false;
    dx = dx > max() * 0.85 ? max() : 0;
    thumb.style.transition = "transform .3s cubic-bezier(.22,1,.36,1)";
    thumb.style.transform = `translateX(${dx}px)`;
    setTimeout(() => (thumb.style.transition = ""), 300);
  });
</script>
```

## 4. Morphing Popover / Dialog

Uses coordinated `show()` / `hide()` lens formation and asymmetric `border-radius`:

```html
<button id="toggle">Toggle Popover</button>
<edinstvo-glass id="pop" appear frost="0.24" refraction="0.65" shadow="0.3"
  style="padding:20px 24px; border-radius:24px 24px 8px 24px; margin-top:12px;">
  Popover content
</edinstvo-glass>
<script type="module">
  import "@edinstvo/glass/define";
  const pop = document.getElementById("pop");
  let open = true;
  document.getElementById("toggle").addEventListener("click", () => {
    open = !open;
    open ? pop.show() : pop.hide();
  });
</script>
```

## 5. Adaptive Header with Auto-Contrast Tone

Automatically switches text, icon, and badge styling as the bar scrolls over light and dark page sections using `adaptation="full"`, `data-glass-tone`, and `--glass-ink`:

```html
<style>
  .nav { position: fixed; top: 16px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 16px; padding: 10px 20px; border-radius: 999px; }
  .nav .badge { padding: 3px 10px; border-radius: 999px; font-size: 12px; transition: background .3s; }
  .nav[data-glass-tone="dark"] .badge { background: rgb(255 255 255 / .16); }
  .nav[data-glass-tone="light"] .badge { background: rgb(0 0 0 / .08); }
</style>
<edinstvo-glass class="nav" material="regular" adaptation="full" adaptation-duration="500">
  <strong>Glassy</strong>
  <span class="badge">v1.2</span>
</edinstvo-glass>
```

## 6. Reactive CSS Hover Card with Click Ripple

Uses reactive `--glass-*` CSS custom properties and `ripple` with zero JavaScript:

```html
<style>
  .glass-card {
    padding: 24px 28px;
    border-radius: 28px;
    cursor: pointer;
    --glass-frost: 0.16;
    --glass-depth: 12;
  }
  .glass-card:hover {
    --glass-frost: 0.04;
    --glass-depth: 18;
  }
  .dark .glass-card {
    --glass-tint: #0a0a0c;
  }
</style>
<edinstvo-glass class="glass-card" ripple="0.8">
  Hover to sharpen · Click for optical ripple
</edinstvo-glass>
```

## 7. Dark Glass Dock with Environment Rim Lighting (`env-light`)

Catches vivid color from nearby bright elements along the glass bevel and outer edge with zero CPU readbacks:

```html
<edinstvo-glass env-light="1" frost="0.32" transparency="0.62" tint="#101116"
  refraction="0.8" depth="18" rim="0.45" stroke-thickness="1.2"
  style="width:420px; height:84px; border-radius:999px;">
  <div style="display:flex; height:100%; align-items:center; justify-content:space-around; color:#fff;">
    <span>Home</span><span>New</span><span>Library</span>
  </div>
</edinstvo-glass>
```

## 8. Frosted ↔ Clear Material Transition (`transitionTo`)

Smoothly morphs one glass element between frosted and crystal-clear states with mid-flight spring interruption:

```html
<edinstvo-glass id="panel" material="clear" style="padding:24px; border-radius:28px;">
  Click button to morph material
</edinstvo-glass>
<button id="morph">Toggle Frost</button>
<script type="module">
  import "@edinstvo/glass/define";
  const panel = document.getElementById("panel");
  let frosted = false;
  document.getElementById("morph").addEventListener("click", () => {
    frosted = !frosted;
    panel.transitionTo(
      frosted ? { frost: 0.65, transparency: 0.84, tint: "#ffffff", adaptation: "off" } : "clear",
      { duration: 480, easing: "spring" },
    );
  });
</script>
```

## 9. React / Next.js + Dev-Only Optical Debugger

```tsx
import { useEffect } from "react";
import { Glass, GlassGroup } from "@edinstvo/glass/react";

export function FloatingDock() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;
    let handle: { destroy(): void } | undefined;
    import("@edinstvo/glass/debug").then(({ enableGlassDebugger }) => {
      handle = enableGlassDebugger();
    });
    return () => handle?.destroy();
  }, []);

  return (
    <GlassGroup merge={24} envLight={1} quality="auto">
      <Glass material="regular" style={{ padding: "12px 24px", borderRadius: 999 }}>
        Glassy React
      </Glass>
    </GlassGroup>
  );
}
```

## 10. Optical Magnifying Loupe (`magnify`)

```html
<edinstvo-glass material="clear" magnify="1.55" shape="circle" depth="16" dispersion="0.22"
  env-light="0.6" style="width:140px; height:140px; border-radius:999px;">
</edinstvo-glass>
```

## 11. Interactive Click Effects (Baikal Ice, Real Cracks, Defrost & Tunable Prism)

```html
<!-- Transparent Baikal ice on click -->
<edinstvo-glass material="clear" click-effect="freeze" click-mode="toggle" effect-grain="0.5"></edinstvo-glass>

<!-- Physical glass fracture with per-shard refraction -->
<edinstvo-glass material="clear" click-effect="crack" effect-spread="1.3"></edinstvo-glass>

<!-- Fogged glass dissolving in organic pockets -->
<edinstvo-glass frost="0.68" click-effect="defrost" effect-duration="1500"></edinstvo-glass>

<!-- Custom-colored chromatic shockwave -->
<edinstvo-glass material="clear" click-effect="prism" effect-tint="#38bdf8" effect-width="1.2" effect-spread="1.5"></edinstvo-glass>
```

## 12. Reactive Pointer & Proximity Optics (`reactive` + `bindOptics`)

```html
<edinstvo-glass id="heroGlass" material="clear" reactive="pointer" reactive-strength="0.9"></edinstvo-glass>
<script type="module">
  import "@edinstvo/glass/define";
  const el = document.getElementById("heroGlass");
  el.bindOptics({
    source: "proximity",
    radius: 260,
    map: { magnify: [1, 1.22], dispersion: [0.05, 0.5], envLight: [0.3, 0.9] },
  });
</script>
```


## 10. Custom Glass Themes & Branded Tag (`1.2.5`)

Register and persist a custom glass theme, then bind it to a custom element tag:

```js
import { saveGlassTheme, defineGlass } from "@edinstvo/glass";

saveGlassTheme("obsidian", {
  frost: 0.42,
  tint: "#0f172a",
  transparency: 0.8,
  envLight: 0.75,
  rim: 0.4,
});

defineGlass("brand-glass", { theme: "obsidian", variant: "card" });
```

```html
<brand-glass>Themed card with obsidian optics & card motion</brand-glass>
<edinstvo-glass theme="obsidian" variant="button" quality="medium">Action</edinstvo-glass>
```

## 11. Sliding Glass Tab Indicator with `snapTo()` (`1.2.5`)

```html
<div id="bar" style="position:relative; display:inline-flex; gap:6px; padding:6px;">
  <edinstvo-glass data-glass-indicator variant="pill" frost="0.06" refraction="0.9"></edinstvo-glass>
  <button>Overview</button>
  <button>Optics</button>
  <button>Themes</button>
</div>
<script type="module">
  import "@edinstvo/glass/define";
  const indicator = document.querySelector("[data-glass-indicator]");
  const buttons = document.querySelectorAll("#bar button");
  buttons.forEach((btn) => btn.addEventListener("click", () => indicator.snapTo(btn)));
  indicator.snapTo(buttons[0]);
</script>
```
