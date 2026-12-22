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
