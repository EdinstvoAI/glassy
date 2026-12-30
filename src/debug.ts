import type { EdinstvoGlass } from "./element.js";
import type { GlassQuality } from "./quality.js";
import type { DebugMode, GlassInspection } from "./surface.js";

export interface GlassDebuggerOptions {
  target?: EdinstvoGlass | null;
  /** Starts collapsed to the Glassy logo button by default (true). */
  collapsed?: boolean;
}

export interface GlassDebuggerHandle {
  select(element: EdinstvoGlass | null): void;
  collapse(): void;
  expand(): void;
  destroy(): void;
}

type Tab = "inspect" | "tune" | "layers";
const modes: readonly { id: DebugMode; label: string }[] = [
  { id: "off", label: "Final" },
  { id: "normals", label: "Normals" },
  { id: "displacement", label: "Shift" },
  { id: "bevel", label: "Bevel" },
  { id: "fresnel", label: "Fresnel" },
];
const tuneFields = [
  { key: "frost", attr: "frost", min: 0, max: 1, step: 0.01 },
  { key: "refraction", attr: "refraction", min: 0, max: 1, step: 0.02 },
  { key: "depth", attr: "depth", min: 0, max: 48, step: 1 },
  { key: "transparency", attr: "transparency", min: 0, max: 1, step: 0.01 },
  { key: "envLight", attr: "env-light", min: 0, max: 1, step: 0.05 },
  { key: "dispersion", attr: "dispersion", min: 0, max: 1, step: 0.02 },
  { key: "rim", attr: "rim", min: 0, max: 1, step: 0.02 },
  { key: "glint", attr: "glint", min: 0, max: 1, step: 0.02 },
  { key: "shadow", attr: "shadow", min: 0, max: 1, step: 0.02 },
] as const;

const glassyLogoSvg = (size = 18) => `<svg width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" aria-hidden="true">
  <rect x="2" y="2" width="28" height="28" rx="9" fill="#ff6b4a"/>
  <circle cx="12" cy="17.5" r="2.2" fill="#fff"/>
  <circle cx="20" cy="17.5" r="2.2" fill="#fff"/>
</svg>`;

const layerIconSvg = (isGroup: boolean) => isGroup
  ? `<svg width="12" height="12" viewBox="0 0 12 12" fill="none"><rect x="1.5" y="1.5" width="9" height="9" rx="1.5" stroke="currentColor" stroke-dasharray="2 1.5"/></svg>`
  : `<svg width="12" height="12" viewBox="0 0 12 12" fill="none"><rect x="1.5" y="1.5" width="9" height="9" rx="2.5" stroke="currentColor"/></svg>`;

const hudCss = `
:host {
  position: fixed; right: 12px; bottom: 12px; z-index: 2147483647;
  font: 400 11px/16px Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  color: #e5e5e5;
  user-select: none;
  -webkit-font-smoothing: antialiased;
}
* { box-sizing: border-box; }
.num { font-variant-numeric: tabular-nums; }

/* Collapsed logo button */
.fab {
  display: inline-flex; align-items: center; gap: 6px;
  height: 32px; padding: 0 10px 0 7px;
  border-radius: 8px;
  border: 1px solid #444;
  background: #2c2c2c;
  box-shadow: 0 2px 10px rgb(0 0 0 / .35);
  color: #e5e5e5; font: 500 11px/1 inherit;
  cursor: pointer;
}
.fab:hover { background: #363636; border-color: #555; }
.fab-count { color: #999; font-variant-numeric: tabular-nums; }

/* Figma-style Inspector Panel */
.panel {
  width: 280px; max-height: 82vh; display: flex; flex-direction: column;
  border-radius: 8px;
  border: 1px solid #444;
  background: #2c2c2c;
  box-shadow: 0 8px 28px rgb(0 0 0 / .45);
  overflow: hidden;
}
.head {
  display: flex; align-items: center; justify-content: space-between;
  height: 36px; padding: 0 8px 0 10px;
  border-bottom: 1px solid #3c3c3c;
}
.brand { display: flex; align-items: center; gap: 7px; font-weight: 600; font-size: 11px; color: #fff; }
.actions { display: flex; align-items: center; gap: 2px; }
.icon-btn {
  display: inline-grid; place-items: center;
  height: 24px; min-width: 24px; padding: 0 5px; border-radius: 5px;
  border: 0; background: transparent; color: #b3b3b3;
  cursor: pointer; font: 500 10.5px/1 inherit;
}
.icon-btn:hover { background: #383838; color: #fff; }
.icon-btn.active { background: #0d99ff; color: #fff; }

.tabs {
  display: flex; align-items: center; gap: 14px;
  height: 32px; padding: 0 12px;
  border-bottom: 1px solid #3c3c3c;
}
.tab {
  background: none; border: 0; padding: 0; height: 32px;
  color: #999; cursor: pointer; font: 500 11px/32px inherit;
  border-bottom: 2px solid transparent;
}
.tab:hover { color: #e5e5e5; }
.tab.active { color: #fff; border-bottom-color: #fff; }

.body { overflow: auto; }
.sec { padding: 10px 12px; border-bottom: 1px solid #3c3c3c; }
.sec:last-child { border-bottom: 0; }
.sec-head {
  display: flex; align-items: center; justify-content: space-between;
  font-weight: 600; font-size: 11px; color: #fff; margin-bottom: 8px;
}
.muted { color: #999; }

.seg {
  display: grid; grid-auto-flow: column; grid-auto-columns: 1fr;
  background: #1e1e1e; border-radius: 5px; padding: 2px; gap: 2px;
}
.seg-btn {
  border: 0; background: transparent; color: #aaa;
  height: 22px; border-radius: 4px; cursor: pointer; font: 500 10.5px/1 inherit;
}
.seg-btn:hover { color: #fff; }
.seg-btn.active { background: #383838; color: #fff; }

.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 10px; }
.field { display: flex; align-items: center; justify-content: space-between; height: 24px; padding: 0 7px; border-radius: 4px; background: #383838; }
.field-k { color: #999; font-size: 10.5px; }
.field-v { color: #fff; font-size: 11px; font-variant-numeric: tabular-nums; }

.preview-wrap {
  width: 100%; height: 112px; border-radius: 4px; overflow: hidden;
  border: 1px solid #444;
  background: repeating-conic-gradient(#333 0% 25%, #262626 0% 50%) 50% / 10px 10px;
}
.preview-canvas { width: 100%; height: 100%; display: block; }

.list-line { display: flex; justify-content: space-between; padding: 2px 0; font-size: 11px; }
.warn { color: #f5b942; font-size: 11px; padding: 2px 0; }
.ok { color: #7cc98b; font-size: 11px; }

/* Tune sliders */
.tune-row { display: grid; grid-template-columns: 76px 1fr 34px; align-items: center; gap: 8px; height: 24px; }
.tune-row input[type=range] { width: 100%; accent-color: #0d99ff; margin: 0; height: 3px; }
.tune-val { text-align: right; color: #fff; font-variant-numeric: tabular-nums; }
.text-btn { border: 0; background: none; color: #0d99ff; cursor: pointer; font: 500 11px/1 inherit; padding: 0; }
.text-btn:hover { text-decoration: underline; }

/* Figma-style Layers Tree */
.layer-list { padding: 4px 0; }
.layer-row {
  display: flex; align-items: center; justify-content: space-between; gap: 6px;
  width: 100%; height: 28px; padding: 0 10px;
  border: 0; background: transparent; color: #e5e5e5;
  cursor: pointer; font: 400 11px/1 inherit; text-align: left;
}
.layer-row:hover { background: #383838; }
.layer-row.active { background: #0d99ff; color: #fff; }
.layer-row.active .layer-meta { color: rgb(255 255 255 / .8); }
.layer-left { display: flex; align-items: center; gap: 6px; min-width: 0; overflow: hidden; }
.layer-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.layer-meta { color: #8c8c8c; font-size: 10px; font-variant-numeric: tabular-nums; flex-shrink: 0; }
.layer-indent { width: 12px; flex-shrink: 0; color: #666; text-align: center; }

.highlight {
  position: fixed; pointer-events: none; z-index: 2147483646;
  border: 1px solid #0d99ff; background: rgb(13 153 255 / .06);
}
.highlight-tag {
  position: absolute; left: -1px; top: -18px;
  background: #0d99ff; color: #fff; padding: 1px 5px; border-radius: 2px;
  font: 500 10px/14px Inter, -apple-system, sans-serif; white-space: nowrap;
}
`;

function isInspectable(el: Element | null): el is EdinstvoGlass {
  return Boolean(el && typeof (el as Partial<EdinstvoGlass>).inspect === "function");
}

function describeElement(el: EdinstvoGlass, index: number) {
  const tag = el.tagName.toLowerCase().replace("edinstvo-", "");
  const id = el.id ? `#${el.id}` : "";
  const cls = el.className && typeof el.className === "string"
    ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".")
    : "";
  return `${tag}${id || cls || `[${index}]`}`;
}

/** Opt-in developer mode inspector for Glassy surfaces. */
export function enableGlassDebugger(options: GlassDebuggerOptions = {}): GlassDebuggerHandle {
  if (typeof document === "undefined") {
    return { select() {}, collapse() {}, expand() {}, destroy() {} };
  }

  const host = document.createElement("div");
  host.setAttribute("data-engine", "debug");
  const root = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = hudCss;
  const box = document.createElement("div");
  const highlight = document.createElement("div");
  highlight.className = "highlight";
  highlight.hidden = true;
  root.append(style, highlight, box);
  document.body.append(host);

  let selected: EdinstvoGlass | null = options.target ?? null;
  let hovered: EdinstvoGlass | null = null;
  let collapsed = options.collapsed ?? true;
  let picking = false;
  let showOutline = true;
  let simulateFallback = false;
  let activeTab: Tab = "inspect";
  let activeMode: DebugMode = "off";
  let copiedAt = 0;
  let timer = 0;

  const getAll = () => {
    const items = [...document.querySelectorAll("edinstvo-glass, edinstvo-glass-group")].filter(isInspectable);
    items.sort((a, b) => {
      const la = a.inspect().layer;
      const lb = b.inspect().layer;
      if (la !== lb) return lb - la;
      return (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) ? 1 : -1;
    });
    return items;
  };

  const applyFallbackPreview = (el: EdinstvoGlass | null, active: boolean) => {
    if (!el) return;
    const canvas = el.shadowRoot?.querySelector("canvas");
    if (active) {
      el.dataset.engine = "css";
      delete el.dataset.glassReady;
      if (canvas) canvas.hidden = true;
    } else {
      if (canvas) canvas.hidden = false;
      el.invalidate();
    }
  };

  const restoreDebug = (el: EdinstvoGlass | null) => {
    if (!el) return;
    el.removeAttribute("debug");
    if (simulateFallback) applyFallbackPreview(el, false);
  };

  const updateHighlight = () => {
    const target = picking ? hovered : (showOutline && !collapsed ? selected : null);
    if (!target || !target.isConnected) {
      highlight.hidden = true;
      return;
    }
    const r = target.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) {
      highlight.hidden = true;
      return;
    }
    highlight.hidden = false;
    highlight.style.left = `${r.left}px`;
    highlight.style.top = `${r.top}px`;
    highlight.style.width = `${r.width}px`;
    highlight.style.height = `${r.height}px`;
    const all = getAll();
    const idx = Math.max(0, all.indexOf(target));
    highlight.innerHTML = `<span class="highlight-tag">${describeElement(target, idx)} · ${Math.round(r.width)} × ${Math.round(r.height)}</span>`;
  };

  const drawBackdropPreview = (info: GlassInspection) => {
    const img = info.backdropImage;
    const meta = info.backdrop;
    if (!img || !meta) return;
    const preview = box.querySelector<HTMLCanvasElement>("[data-preview]");
    const ctx = preview?.getContext("2d");
    if (!preview || !ctx) return;
    const cw = preview.width;
    const ch = preview.height;
    ctx.clearRect(0, 0, cw, ch);
    const iw = Math.max(1, meta.width);
    const ih = Math.max(1, meta.height);
    const scale = Math.min(cw / iw, ch / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    try {
      ctx.drawImage(img, (cw - dw) * 0.5, (ch - dh) * 0.5, dw, dh);
    } catch {}
  };

  const render = () => {
    const all = getAll();
    if (!selected || !selected.isConnected) selected = all[0] ?? null;

    if (collapsed) {
      highlight.hidden = true;
      box.innerHTML = `<button class="fab" data-expand title="Open Glassy Inspector">
        ${glassyLogoSvg(18)}
        <span>Glassy</span>
        <span class="fab-count">${all.length}</span>
      </button>`;
      return;
    }

    const info: GlassInspection | null = selected ? selected.inspect() : null;
    let bodyHtml = `<div class="sec muted">No glass elements on page.</div>`;

    if (info && selected) {
      const r = selected.getBoundingClientRect();
      if (activeTab === "inspect") {
        const stageBtns = modes
          .map((m) => `<button class="seg-btn${info.debug === m.id ? " active" : ""}" data-mode="${m.id}">${m.label}</button>`)
          .join("");
        const currentQuality = (selected.getAttribute("quality") as GlassQuality | null) ?? "auto";
        const qBtns = (["auto", "high", "low"] as const)
          .map((q) => `<button class="seg-btn${currentQuality === q ? " active" : ""}" data-quality="${q}">${q}</button>`)
          .join("");
        const backdropMeta = info.backdrop
          ? `${info.backdrop.kind} · ${info.backdrop.width}×${info.backdrop.height}`
          : "none";
        const sourcesEntries = Object.entries(info.materialSources);
        const sourcesHtml = sourcesEntries.length
          ? sourcesEntries.map(([k, src]) => `<div class="list-line"><span class="muted">${k}</span><span>${src}</span></div>`).join("")
          : `<div class="muted">All defaults</div>`;
        const skippedHtml = info.skippedEffects.length
          ? info.skippedEffects.join(", ")
          : "None";
        const issuesHtml = info.issues.length
          ? info.issues.map((i) => `<div class="warn">${i}</div>`).join("")
          : `<div class="ok">No conflicts detected</div>`;

        bodyHtml = `
          <div class="sec">
            <div class="sec-head"><span>Layout &amp; Pipeline</span><span class="muted num">${info.lastFrameMs} ms</span></div>
            <div class="grid2">
              <div class="field"><span class="field-k">X</span><span class="field-v">${Math.round(r.left)}</span></div>
              <div class="field"><span class="field-k">Y</span><span class="field-v">${Math.round(r.top)}</span></div>
              <div class="field"><span class="field-k">W</span><span class="field-v">${Math.round(r.width)}</span></div>
              <div class="field"><span class="field-k">H</span><span class="field-v">${Math.round(r.height)}</span></div>
              <div class="field"><span class="field-k">Engine</span><span class="field-v">${info.engine}</span></div>
              <div class="field"><span class="field-k">Quality</span><span class="field-v">${info.quality}</span></div>
            </div>
          </div>
          <div class="sec">
            <div class="sec-head"><span>Stage</span></div>
            <div class="seg">${stageBtns}</div>
          </div>
          ${info.backdropImage ? `<div class="sec">
            <div class="sec-head"><span>Backdrop</span><span class="muted num">${backdropMeta}</span></div>
            <div class="preview-wrap"><canvas class="preview-canvas" width="256" height="112" data-preview></canvas></div>
          </div>` : ""}
          <div class="sec">
            <div class="sec-head"><span>Quality Policy</span></div>
            <div class="seg">${qBtns}</div>
          </div>
          <div class="sec">
            <div class="sec-head"><span>Overrides</span></div>
            ${sourcesHtml}
          </div>
          <div class="sec">
            <div class="sec-head"><span>Skipped Effects</span></div>
            <div class="muted">${skippedHtml}</div>
          </div>
          <div class="sec">
            <div class="sec-head"><span>Conflicts</span><button class="text-btn" data-copy-json>${Date.now() - copiedAt < 1400 ? "Copied" : "Copy JSON"}</button></div>
            ${issuesHtml}
          </div>
        `;
      } else if (activeTab === "tune") {
        const m = info.material;
        const rows = tuneFields
          .map((f) => {
            const val = m[f.key];
            return `<label class="tune-row">
              <span class="muted">${f.key}</span>
              <input type="range" data-tune="${f.attr}" min="${f.min}" max="${f.max}" step="${f.step}" value="${val}">
              <span class="tune-val">${f.step >= 1 ? Math.round(val) : val.toFixed(2)}</span>
            </label>`;
          })
          .join("");
        const copied = Date.now() - copiedAt < 1400;
        bodyHtml = `<div class="sec">
          <div class="sec-head"><span>Material</span><span><button class="text-btn" data-reset style="margin-right:10px;color:#aaa">Reset</button><button class="text-btn" data-copy>${copied ? "Copied" : "Copy attrs"}</button></span></div>
          ${rows}
        </div>`;
      } else {
        const selRect = r;
        const selIndex = all.indexOf(selected);
        const overlapsRect = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        const rows = all
          .map((el, i) => {
            const st = el.inspect();
            const er = el.getBoundingClientRect();
            const isGroup = el.tagName.toLowerCase().includes("group");
            const isNested = Boolean(el.parentElement?.closest("edinstvo-glass-group"));
            const rel = el !== selected && overlapsRect(er, selRect) ? (i < selIndex ? "↑ " : "↓ ") : "";
            return `<button class="layer-row${el === selected ? " active" : ""}" data-select="${i}">
              <span class="layer-left">
                ${isNested ? `<span class="layer-indent">└</span>` : ""}
                ${layerIconSvg(isGroup)}
                <span class="layer-name">${describeElement(el, i)}</span>
              </span>
              <span class="layer-meta">${rel}z:${st.layer} · ${Math.round(er.width)}×${Math.round(er.height)}</span>
            </button>`;
          })
          .join("");
        bodyHtml = `<div class="layer-list">${rows}</div>`;
      }
    }

    box.innerHTML = `<div class="panel">
      <div class="head">
        <div class="brand">${glassyLogoSvg(16)}<span>Glassy</span></div>
        <div class="actions">
          <button class="icon-btn${picking ? " active" : ""}" data-pick title="Select element">⌖</button>
          <button class="icon-btn${showOutline ? " active" : ""}" data-outline title="Show bounds">□</button>
          <button class="icon-btn" data-recapture title="Recapture backdrop">↻</button>
          <button class="icon-btn${simulateFallback ? " active" : ""}" data-fallback title="Preview CSS fallback">CSS</button>
          <button class="icon-btn" data-collapse title="Collapse">✕</button>
        </div>
      </div>
      <div class="tabs">
        <button class="tab${activeTab === "inspect" ? " active" : ""}" data-tab="inspect">Inspect</button>
        <button class="tab${activeTab === "tune" ? " active" : ""}" data-tab="tune">Design</button>
        <button class="tab${activeTab === "layers" ? " active" : ""}" data-tab="layers">Layers (${all.length})</button>
      </div>
      <div class="body">${bodyHtml}</div>
    </div>`;

    if (info && activeTab === "inspect") drawBackdropPreview(info);
    updateHighlight();
  };

  const select = (el: EdinstvoGlass | null) => {
    if (selected === el) return;
    restoreDebug(selected);
    selected = el;
    if (selected && activeMode !== "off" && !collapsed) selected.setAttribute("debug", activeMode);
    render();
  };

  const setPicking = (next: boolean) => {
    picking = next;
    hovered = null;
    document.documentElement.style.cursor = picking ? "crosshair" : "";
    updateHighlight();
    render();
  };

  const collapse = () => {
    collapsed = true;
    if (picking) setPicking(false);
    restoreDebug(selected);
    render();
  };

  const expand = () => {
    collapsed = false;
    if (selected && activeMode !== "off") selected.setAttribute("debug", activeMode);
    render();
  };

  const onBoxClick = (event: Event) => {
    const target = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-expand],[data-collapse],[data-pick],[data-outline],[data-recapture],[data-fallback],[data-tab],[data-mode],[data-quality],[data-select],[data-copy],[data-copy-json],[data-reset]");
    if (!target) return;
    if (target.hasAttribute("data-expand")) { expand(); return; }
    if (target.hasAttribute("data-collapse")) { collapse(); return; }
    if (target.hasAttribute("data-pick")) {
      setPicking(!picking);
      return;
    }
    if (target.hasAttribute("data-outline")) {
      showOutline = !showOutline;
      render();
      return;
    }
    if (target.hasAttribute("data-recapture") && selected) {
      selected.invalidate();
      render();
      return;
    }
    if (target.hasAttribute("data-fallback") && selected) {
      simulateFallback = !simulateFallback;
      applyFallbackPreview(selected, simulateFallback);
      render();
      return;
    }
    const tab = target.getAttribute("data-tab") as Tab | null;
    if (tab) { activeTab = tab; render(); return; }
    const mode = target.getAttribute("data-mode") as DebugMode | null;
    if (mode && selected) {
      activeMode = mode;
      if (mode === "off") selected.removeAttribute("debug");
      else selected.setAttribute("debug", mode);
      render();
      return;
    }
    const quality = target.getAttribute("data-quality") as GlassQuality | null;
    if (quality && selected) {
      selected.setAttribute("quality", quality);
      render();
      return;
    }
    const selIdx = target.getAttribute("data-select");
    if (selIdx !== null) {
      const el = getAll()[Number(selIdx)] ?? null;
      if (el) select(el);
      return;
    }
    if (target.hasAttribute("data-copy") && selected) {
      const m = selected.inspect().material;
      const snippet = tuneFields.map((f) => `${f.attr}="${f.step >= 1 ? Math.round(m[f.key]) : m[f.key].toFixed(2)}"`).join(" ");
      navigator.clipboard?.writeText(snippet).catch(() => {});
      copiedAt = Date.now();
      render();
      return;
    }
    if (target.hasAttribute("data-copy-json") && selected) {
      const { backdropImage: _img, ...serializable } = selected.inspect();
      navigator.clipboard?.writeText(JSON.stringify(serializable, null, 2)).catch(() => {});
      copiedAt = Date.now();
      render();
      return;
    }
    if (target.hasAttribute("data-reset") && selected) {
      for (const f of tuneFields) selected.removeAttribute(f.attr);
      render();
    }
  };

  const onBoxInput = (event: Event) => {
    const target = event.target as HTMLInputElement | null;
    if (!target || !selected) return;
    const attr = target.getAttribute("data-tune");
    if (!attr) return;
    selected.setAttribute(attr, target.value);
    const valSpan = target.parentElement?.querySelector(".tune-val");
    if (valSpan) {
      const num = Number(target.value);
      valSpan.textContent = Number(target.step) >= 1 ? String(Math.round(num)) : num.toFixed(2);
    }
  };

  const findGlassAt = (event: MouseEvent | PointerEvent): EdinstvoGlass | null => {
    const path = event.composedPath();
    if (path.includes(host)) return null;
    for (const node of path) {
      if (node instanceof Element && isInspectable(node)) return node;
    }
    const under = document.elementsFromPoint(event.clientX, event.clientY);
    for (const node of under) {
      if (node === host || host.contains(node)) return null;
      if (isInspectable(node)) return node;
      const closest = node.closest("edinstvo-glass, edinstvo-glass-group");
      if (isInspectable(closest)) return closest;
    }
    return null;
  };

  const onDocMove = (event: PointerEvent) => {
    if (!picking) return;
    const el = findGlassAt(event);
    if (el !== hovered) {
      hovered = el;
      updateHighlight();
    }
  };

  const onDocPointerDown = (event: PointerEvent) => {
    if (!picking) return;
    if (event.composedPath().includes(host)) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    const el = findGlassAt(event);
    if (el) select(el);
  };

  const onDocClick = (event: MouseEvent) => {
    if (event.composedPath().includes(host)) return;
    if (picking) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      return;
    }
    if (collapsed) return;
    const el = findGlassAt(event);
    if (el) select(el);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && picking) {
      event.preventDefault();
      setPicking(false);
    }
  };

  box.addEventListener("click", onBoxClick);
  box.addEventListener("input", onBoxInput);
  document.addEventListener("pointermove", onDocMove, true);
  document.addEventListener("pointerdown", onDocPointerDown, true);
  document.addEventListener("click", onDocClick, true);
  document.addEventListener("keydown", onKeyDown, true);
  timer = window.setInterval(() => {
    if (activeTab === "tune" && root.activeElement?.tagName === "INPUT") return;
    render();
  }, 450);
  render();

  const destroy = () => {
    window.clearInterval(timer);
    if (picking) document.documentElement.style.cursor = "";
    restoreDebug(selected);
    box.removeEventListener("click", onBoxClick);
    box.removeEventListener("input", onBoxInput);
    document.removeEventListener("pointermove", onDocMove, true);
    document.removeEventListener("pointerdown", onDocPointerDown, true);
    document.removeEventListener("click", onDocClick, true);
    document.removeEventListener("keydown", onKeyDown, true);
    host.remove();
  };

  return { select, collapse, expand, destroy };
}
