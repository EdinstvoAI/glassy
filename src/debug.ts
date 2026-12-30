import type { EdinstvoGlass } from "./element.js";
import type { GlassQuality } from "./quality.js";
import type { DebugMode, GlassInspection } from "./surface.js";

export interface GlassDebuggerOptions {
  target?: EdinstvoGlass | null;
  collapsed?: boolean;
}

export interface GlassDebuggerHandle {
  select(element: EdinstvoGlass | null): void;
  collapse(): void;
  expand(): void;
  destroy(): void;
}

type Tab = "overview" | "tune" | "elements";
const modes: readonly DebugMode[] = ["off", "normals", "displacement", "bevel", "fresnel"];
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

const glassyLogoSvg = `<svg width="20" height="20" viewBox="0 0 32 32" fill="none" aria-hidden="true">
  <defs>
    <linearGradient id="g-bg" x1="4" y1="2" x2="28" y2="30" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#ff8c66"/>
      <stop offset="100%" stop-color="#ea4c2a"/>
    </linearGradient>
    <linearGradient id="g-shine" x1="6" y1="4" x2="18" y2="16" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#fff" stop-opacity=".55"/>
      <stop offset="100%" stop-color="#fff" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect x="2" y="2" width="28" height="28" rx="9" fill="url(#g-bg)"/>
  <rect x="2.75" y="2.75" width="26.5" height="26.5" rx="8.25" stroke="#fff" stroke-opacity=".35" stroke-width="1.5"/>
  <path d="M5 11C5 7.686 7.686 5 11 5h10c3.314 0 6 2.686 6 6v1c-5 2-17 2-22 0v-1Z" fill="url(#g-shine)"/>
  <circle cx="12" cy="17.5" r="2.2" fill="#fff" fill-opacity=".92"/>
  <circle cx="20" cy="17.5" r="2.2" fill="#fff" fill-opacity=".92"/>
</svg>`;

const hudCss = `
:host {
  position: fixed; right: 16px; bottom: 16px; z-index: 2147483647;
  font: 500 11.5px/1.4 ui-monospace, SFMono-Regular, Menlo, Monaco, monospace;
  color: #e5e7eb;
  user-select: none;
}
* { box-sizing: border-box; }
.pill {
  display: inline-flex; align-items: center; gap: 8px;
  background: rgb(13 15 22 / .9);
  border: 1px solid rgb(255 255 255 / .16);
  border-radius: 999px; padding: 6px 11px 6px 7px;
  box-shadow: 0 12px 32px rgb(0 0 0 / .45);
  backdrop-filter: blur(14px);
  cursor: pointer; color: #fff; font: 600 12px/1 system-ui, -apple-system, sans-serif;
  transition: transform .15s, border-color .15s;
}
.pill:hover { transform: translateY(-1px); border-color: rgb(255 255 255 / .32); }
.dot { width: 7px; height: 7px; border-radius: 50%; background: #22c55e; box-shadow: 0 0 8px #22c55e; }
.dot.warn { background: #f59e0b; box-shadow: 0 0 8px #f59e0b; }
.count { font: 600 11px/1 ui-monospace, monospace; color: #9ca3af; }

.panel {
  width: 344px; max-height: 80vh; display: flex; flex-direction: column;
  background: rgb(13 15 22 / .94);
  border: 1px solid rgb(255 255 255 / .14);
  border-radius: 14px;
  box-shadow: 0 20px 56px rgb(0 0 0 / .55);
  backdrop-filter: blur(16px);
  overflow: hidden;
}
.head {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 10px 12px; border-bottom: 1px solid rgb(255 255 255 / .09);
  background: rgb(255 255 255 / .02);
}
.brand { display: flex; align-items: center; gap: 8px; font: 700 12px/1 system-ui, -apple-system, sans-serif; color: #fff; }
.actions { display: flex; align-items: center; gap: 4px; }
.icon-btn {
  display: inline-grid; place-items: center;
  width: 24px; height: 24px; border-radius: 6px;
  border: 1px solid transparent; background: transparent;
  color: #9ca3af; cursor: pointer; font: inherit;
}
.icon-btn:hover { background: rgb(255 255 255 / .08); color: #fff; }
.icon-btn.active { background: #ff6b4a; color: #fff; border-color: #ff8c66; }

.toolbar {
  display: flex; align-items: center; gap: 6px;
  padding: 8px 12px; border-bottom: 1px solid rgb(255 255 255 / .08);
}
.select {
  flex: 1; min-width: 0; height: 26px;
  background: rgb(255 255 255 / .06); color: #f3f4f6;
  border: 1px solid rgb(255 255 255 / .12); border-radius: 6px;
  padding: 0 8px; font: inherit; outline: none;
}
.tabs {
  display: flex; gap: 2px; padding: 6px 12px 0;
  border-bottom: 1px solid rgb(255 255 255 / .08);
}
.tab {
  background: none; border: 0; border-bottom: 2px solid transparent;
  color: #9ca3af; padding: 5px 10px 7px; cursor: pointer; font: 600 11px/1 system-ui, sans-serif;
}
.tab:hover { color: #e5e7eb; }
.tab.active { color: #fff; border-bottom-color: #ff6b4a; }

.body { padding: 10px 12px 12px; overflow: auto; }
.modes { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 10px; }
.chip {
  border: 1px solid rgb(255 255 255 / .14); background: rgb(255 255 255 / .05);
  color: #d1d5db; border-radius: 6px; padding: 3px 8px; cursor: pointer; font: inherit;
}
.chip:hover { border-color: rgb(255 255 255 / .3); color: #fff; }
.chip.active { background: #fff; color: #111; border-color: #fff; font-weight: 700; }

.kv { display: grid; grid-template-columns: 96px 1fr; gap: 3px 8px; margin-bottom: 8px; }
.k { color: #9ca3af; }
.v { color: #f9fafb; word-break: break-word; }
.sec { margin-top: 9px; padding-top: 9px; border-top: 1px solid rgb(255 255 255 / .09); }
.label { color: #93c5fd; font: 700 10.5px/1.2 system-ui, sans-serif; text-transform: uppercase; letter-spacing: .04em; margin-bottom: 6px; display: flex; justify-content: space-between; align-items: center; }
.warn { color: #fbbf24; }
.ok { color: #4ade80; }
.muted { color: #9ca3af; }

.spark { width: 100%; height: 28px; display: block; background: rgb(255 255 255 / .03); border-radius: 6px; margin-bottom: 8px; }
.preview { width: 100%; height: 68px; display: block; border-radius: 7px; border: 1px solid rgb(255 255 255 / .12); background: repeating-conic-gradient(#1f2937 0% 25%, #111827 0% 50%) 50% / 12px 12px; margin-bottom: 8px; object-fit: cover; }
.row { display: grid; grid-template-columns: 88px 1fr 38px; align-items: center; gap: 8px; margin-bottom: 6px; }
.row input[type=range] { width: 100%; accent-color: #ff6b4a; margin: 0; }
.row .val { text-align: right; color: #e5e7eb; }

.el-item {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  width: 100%; text-align: left; padding: 6px 8px; margin-bottom: 4px;
  border-radius: 7px; border: 1px solid rgb(255 255 255 / .08);
  background: rgb(255 255 255 / .03); color: #e5e7eb; cursor: pointer; font: inherit;
}
.el-item:hover { background: rgb(255 255 255 / .08); }
.el-item.active { border-color: #ff6b4a; background: rgb(255 107 74 / .14); }
.badges { display: inline-flex; align-items: center; gap: 4px; }
.badge { font-size: 10px; padding: 1px 6px; border-radius: 999px; background: rgb(34 197 94 / .18); color: #4ade80; }
.badge.css { background: rgb(245 158 11 / .2); color: #fbbf24; }
.badge.rel { background: rgb(96 165 250 / .2); color: #93c5fd; }
.badge.under { background: rgb(244 114 182 / .2); color: #f472b6; }
.copy-btn {
  border: 1px solid rgb(255 255 255 / .16); background: rgb(255 255 255 / .06);
  color: #fff; border-radius: 6px; padding: 3px 8px; cursor: pointer; font: 600 10.5px/1 system-ui, sans-serif;
}
.copy-btn:hover { background: rgb(255 255 255 / .14); }

.highlight {
  position: fixed; pointer-events: none; z-index: 2147483646;
  border: 1.5px dashed #ff6b4a; background: rgb(255 107 74 / .09);
  border-radius: 10px; transition: all .08s ease-out;
}
.highlight-tag {
  position: absolute; left: 0; top: -20px;
  background: #ff6b4a; color: #fff; padding: 1px 6px; border-radius: 4px;
  font: 700 10px/1.4 ui-monospace, monospace; white-space: nowrap;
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

/** Opt-in floating HUD for inspecting Glassy render stages, effective materials, live tuning, and element picking. */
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
  let collapsed = options.collapsed ?? false;
  let picking = false;
  let showOutline = true;
  let simulateFallback = false;
  let activeTab: Tab = "overview";
  let activeMode: DebugMode = "off";
  let copiedAt = 0;
  const history: number[] = [];
  let timer = 0;

  const getAll = () => {
    const items = [...document.querySelectorAll("edinstvo-glass, edinstvo-glass-group")].filter(isInspectable);
    // Sort top-most paint layer first (higher layer/z-index, then later in DOM)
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
    highlight.innerHTML = `<span class="highlight-tag">${describeElement(target, idx)} · ${Math.round(r.width)}×${Math.round(r.height)}</span>`;
  };

  const sparkline = (values: number[]) => {
    if (!values.length) return "";
    const max = Math.max(16, ...values);
    const step = 300 / Math.max(1, values.length - 1);
    const pts = values.map((v, i) => `${(i * step).toFixed(1)},${(26 - (v / max) * 22).toFixed(1)}`).join(" ");
    const budgetY = (26 - (16.6 / max) * 22).toFixed(1);
    return `<svg class="spark" viewBox="0 0 300 28" preserveAspectRatio="none">
      <line x1="0" y1="${budgetY}" x2="300" y2="${budgetY}" stroke="#4ade80" stroke-opacity=".28" stroke-dasharray="3 3"/>
      <polyline fill="none" stroke="#ff6b4a" stroke-width="1.6" points="${pts}"/>
    </svg>`;
  };

  const render = () => {
    const all = getAll();
    if (!selected || !selected.isConnected) selected = all[0] ?? null;

    const anyIssues = all.some((el) => el.inspect().issues.length > 0);

    if (collapsed) {
      highlight.hidden = true;
      box.innerHTML = `<button class="pill" data-expand title="Open Glassy Optical Debugger">
        ${glassyLogoSvg}
        <span>Glassy</span>
        <span class="dot${anyIssues ? " warn" : ""}"></span>
        <span class="count">${all.length}</span>
      </button>`;
      return;
    }

    const info: GlassInspection | null = selected ? selected.inspect() : null;
    if (info) {
      history.push(info.lastFrameMs);
      if (history.length > 30) history.shift();
    }

    const optionsHtml = all.length
      ? all.map((el, i) => `<option value="${i}"${el === selected ? " selected" : ""}>${describeElement(el, i)}</option>`).join("")
      : `<option value="">No glass elements</option>`;

    let bodyHtml = `<div class="muted">No &lt;edinstvo-glass&gt; elements found on page.</div>`;

    if (info && selected) {
      if (activeTab === "overview") {
        const modeBtns = modes
          .map((m) => `<button class="chip${info.debug === m ? " active" : ""}" data-mode="${m}">${m === "off" ? "final" : m}</button>`)
          .join("");
        const currentQuality = (selected.getAttribute("quality") as GlassQuality | null) ?? "auto";
        const qBtns = (["auto", "high", "low"] as const)
          .map((q) => `<button class="chip${currentQuality === q ? " active" : ""}" data-quality="${q}">${q}</button>`)
          .join("");
        const backdropText = info.backdrop
          ? `${info.backdrop.kind} ${info.backdrop.width}×${info.backdrop.height}${info.backdrop.live ? " (live)" : ""}`
          : "none";
        const skippedHtml = info.skippedEffects.length ? info.skippedEffects.join(", ") : "none";
        const sourceEntries = Object.entries(info.materialSources);
        const sourcesHtml = sourceEntries.length
          ? sourceEntries.map(([k, src]) => `<span class="chip" style="cursor:default">${k}: <b>${src}</b></span>`).join("")
          : `<span class="muted">all defaults</span>`;
        const issuesHtml = info.issues.length
          ? info.issues.map((i) => `<div class="warn">⚠ ${i}</div>`).join("")
          : `<div class="ok">✓ No visual or pipeline conflicts</div>`;

        bodyHtml = `
          <div class="label">Render Stage</div>
          <div class="modes">${modeBtns}</div>
          ${sparkline(history)}
          <div class="kv">
            <span class="k">engine</span><span class="v">${info.engine}${info.ready ? " (ready)" : ""}</span>
            <span class="k">lastFrame</span><span class="v">${info.lastFrameMs} ms · quality ${info.quality}</span>
            <span class="k">backdrop</span><span class="v">${backdropText}</span>
            <span class="k">layer / over</span><span class="v">z:${info.layer} · ${info.overlaps} under</span>
          </div>
          ${info.backdropImage ? `<div class="sec"><div class="label">Backdrop Preview</div><canvas class="preview" width="318" height="68" data-preview></canvas></div>` : ""}
          <div class="sec">
            <div class="label">Quality Policy</div>
            <div class="modes">${qBtns}</div>
          </div>
          <div class="sec"><div class="label">Material Sources</div><div class="modes">${sourcesHtml}</div></div>
          <div class="sec"><div class="label">Skipped Effects</div><div class="muted">${skippedHtml}</div></div>
          <div class="sec"><div class="label">Conflicts &amp; Diagnostics</div>${issuesHtml}</div>
        `;
      } else if (activeTab === "tune") {
        const m = info.material;
        const rows = tuneFields
          .map((f) => {
            const val = m[f.key];
            return `<label class="row">
              <span class="k">${f.key}</span>
              <input type="range" data-tune="${f.attr}" min="${f.min}" max="${f.max}" step="${f.step}" value="${val}">
              <span class="val">${f.step >= 1 ? Math.round(val) : val.toFixed(2)}</span>
            </label>`;
          })
          .join("");
        const copied = Date.now() - copiedAt < 1400;
        bodyHtml = `
          <div class="label">
            <span>Live Material Tune</span>
            <button class="copy-btn" data-copy>${copied ? "Copied!" : "Copy attrs"}</button>
          </div>
          ${rows}
        `;
      } else {
        const selRect = selected.getBoundingClientRect();
        const selIndex = all.indexOf(selected);
        const overlapsRect = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        bodyHtml = `<div class="label">Paint Order (Top → Bottom)</div>` + all
          .map((el, i) => {
            const st = el.inspect();
            const r = el.getBoundingClientRect();
            const rel = el !== selected && overlapsRect(r, selRect)
              ? (i < selIndex ? `<span class="badge rel">above</span>` : `<span class="badge under">under</span>`)
              : "";
            return `<button class="el-item${el === selected ? " active" : ""}" data-select="${i}">
              <span>${describeElement(el, i)} <span class="muted">z:${st.layer} · ${Math.round(r.width)}×${Math.round(r.height)}</span></span>
              <span class="badges">${rel}<span class="badge${st.engine === "css" ? " css" : ""}">${st.engine}</span></span>
            </button>`;
          })
          .join("");
      }
    }

    box.innerHTML = `<div class="panel">
      <div class="head">
        <div class="brand">${glassyLogoSvg}<span>Glassy Debugger</span></div>
        <div class="actions">
          <button class="icon-btn${picking ? " active" : ""}" data-pick title="Pick glass element on page">⌖</button>
          <button class="icon-btn${showOutline ? " active" : ""}" data-outline title="Toggle element outline">□</button>
          <button class="icon-btn" data-recapture title="Force backdrop recapture">↻</button>
          <button class="icon-btn${simulateFallback ? " active" : ""}" data-fallback title="Simulate CSS fallback" style="width:auto;padding:0 5px;font-size:10px;font-weight:700">CSS</button>
          <button class="icon-btn" data-collapse title="Minimize to logo">–</button>
          <button class="icon-btn" data-close title="Close debugger">✕</button>
        </div>
      </div>
      <div class="toolbar">
        <select class="select" data-el-select>${optionsHtml}</select>
      </div>
      <div class="tabs">
        <button class="tab${activeTab === "overview" ? " active" : ""}" data-tab="overview">Overview</button>
        <button class="tab${activeTab === "tune" ? " active" : ""}" data-tab="tune">Tune</button>
        <button class="tab${activeTab === "elements" ? " active" : ""}" data-tab="elements">Layers (${all.length})</button>
      </div>
      <div class="body">${bodyHtml}</div>
    </div>`;
    if (info?.backdropImage && activeTab === "overview") {
      const preview = box.querySelector<HTMLCanvasElement>("[data-preview]");
      const ctx = preview?.getContext("2d");
      if (preview && ctx) {
        try {
          ctx.clearRect(0, 0, preview.width, preview.height);
          ctx.drawImage(info.backdropImage, 0, 0, preview.width, preview.height);
        } catch {}
      }
    }
    updateHighlight();
  };

  const select = (el: EdinstvoGlass | null) => {
    if (selected === el) return;
    restoreDebug(selected);
    selected = el;
    history.length = 0;
    if (selected && activeMode !== "off") selected.setAttribute("debug", activeMode);
    render();
  };

  const collapse = () => {
    collapsed = true;
    picking = false;
    restoreDebug(selected);
    render();
  };

  const expand = () => {
    collapsed = false;
    if (selected && activeMode !== "off") selected.setAttribute("debug", activeMode);
    render();
  };

  const onBoxClick = (event: Event) => {
    const target = (event.target as HTMLElement | null)?.closest<HTMLElement>("button");
    if (!target) return;
    if (target.hasAttribute("data-expand")) { expand(); return; }
    if (target.hasAttribute("data-collapse")) { collapse(); return; }
    if (target.hasAttribute("data-close")) { destroy(); return; }
    if (target.hasAttribute("data-pick")) {
      picking = !picking;
      hovered = null;
      render();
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
    }
  };

  const onBoxChange = (event: Event) => {
    const target = event.target as HTMLSelectElement | HTMLInputElement | null;
    if (!target) return;
    if (target.hasAttribute("data-el-select")) {
      const el = getAll()[Number(target.value)] ?? null;
      if (el) select(el);
    }
  };

  const onBoxInput = (event: Event) => {
    const target = event.target as HTMLInputElement | null;
    if (!target || !selected) return;
    const attr = target.getAttribute("data-tune");
    if (!attr) return;
    selected.setAttribute(attr, target.value);
    const valSpan = target.parentElement?.querySelector(".val");
    if (valSpan) {
      const num = Number(target.value);
      valSpan.textContent = Number(target.step) >= 1 ? String(Math.round(num)) : num.toFixed(2);
    }
  };

  const findGlassAt = (event: Event): EdinstvoGlass | null => {
    const path = event.composedPath();
    if (path.includes(host)) return null;
    for (const node of path) {
      if (node instanceof Element && isInspectable(node)) return node;
    }
    return null;
  };

  const onDocMove = (event: MouseEvent) => {
    if (!picking) return;
    const el = findGlassAt(event);
    if (el !== hovered) {
      hovered = el;
      updateHighlight();
    }
  };

  const onDocClick = (event: MouseEvent) => {
    const el = findGlassAt(event);
    if (!el) return;
    if (picking) {
      event.preventDefault();
      event.stopPropagation();
      picking = false;
      hovered = null;
      select(el);
    } else if (!collapsed) {
      select(el);
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && picking) {
      picking = false;
      hovered = null;
      render();
    }
  };

  box.addEventListener("click", onBoxClick);
  box.addEventListener("change", onBoxChange);
  box.addEventListener("input", onBoxInput);
  document.addEventListener("mousemove", onDocMove, true);
  document.addEventListener("click", onDocClick, true);
  document.addEventListener("keydown", onKeyDown, true);
  timer = window.setInterval(() => {
    // Pause live DOM re-rendering while user is actively dragging a Tune slider
    if (activeTab === "tune" && root.activeElement?.tagName === "INPUT") return;
    render();
  }, 450);
  render();

  const destroy = () => {
    window.clearInterval(timer);
    restoreDebug(selected);
    box.removeEventListener("click", onBoxClick);
    box.removeEventListener("change", onBoxChange);
    box.removeEventListener("input", onBoxInput);
    document.removeEventListener("mousemove", onDocMove, true);
    document.removeEventListener("click", onDocClick, true);
    document.removeEventListener("keydown", onKeyDown, true);
    host.remove();
  };

  return { select, collapse, expand, destroy };
}
