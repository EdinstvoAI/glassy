import type { EdinstvoGlass } from "./element.js";
import type { GlassQuality } from "./quality.js";
import type { DebugMode, GlassInspection } from "./surface.js";

export interface GlassDebuggerOptions {
  target?: EdinstvoGlass | null;
  /** Starts collapsed to the Glassy logo badge by default (true). */
  collapsed?: boolean;
}

export interface GlassDebuggerHandle {
  select(element: EdinstvoGlass | null): void;
  collapse(): void;
  expand(): void;
  destroy(): void;
}

type Tab = "overview" | "tune" | "layers";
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

const glassyLogoSvg = (size = 22) => `<svg width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" aria-hidden="true">
  <defs>
    <linearGradient id="g-bg" x1="3" y1="2" x2="29" y2="30" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#ff8d66"/>
      <stop offset="100%" stop-color="#e94927"/>
    </linearGradient>
    <linearGradient id="g-shine" x1="6" y1="3" x2="18" y2="16" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#fff" stop-opacity=".58"/>
      <stop offset="100%" stop-color="#fff" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect x="2" y="2" width="28" height="28" rx="9.5" fill="url(#g-bg)"/>
  <rect x="2.75" y="2.75" width="26.5" height="26.5" rx="8.75" stroke="#fff" stroke-opacity=".38" stroke-width="1.5"/>
  <path d="M5 11C5 7.686 7.686 5 11 5h10c3.314 0 6 2.686 6 6v1.2c-5 2-17 2-22 0V11Z" fill="url(#g-shine)"/>
  <circle cx="12" cy="17.8" r="2.2" fill="#fff" fill-opacity=".94"/>
  <circle cx="20" cy="17.8" r="2.2" fill="#fff" fill-opacity=".94"/>
</svg>`;

const hudCss = `
:host {
  position: fixed; right: 18px; bottom: 18px; z-index: 2147483647;
  font: 500 12px/1.45 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif;
  color: #f5f3f0;
  user-select: none;
  -webkit-font-smoothing: antialiased;
}
* { box-sizing: border-box; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, monospace; font-size: 11px; }

/* Collapsed Glassy logo button */
.fab {
  position: relative;
  display: inline-flex; align-items: center; gap: 9px;
  padding: 7px 13px 7px 8px;
  border-radius: 999px;
  border: 1px solid rgb(255 255 255 / .2);
  background: linear-gradient(145deg, rgb(32 27 29 / .86), rgb(16 15 19 / .92));
  box-shadow: 0 14px 36px rgb(0 0 0 / .45), inset 0 1px 0 rgb(255 255 255 / .22);
  backdrop-filter: blur(20px) saturate(1.5);
  -webkit-backdrop-filter: blur(20px) saturate(1.5);
  color: #fff; font: 600 12.5px/1 inherit;
  cursor: pointer;
  transition: transform .18s cubic-bezier(.22,1,.36,1), border-color .18s, box-shadow .18s;
}
.fab:hover {
  transform: translateY(-2px);
  border-color: rgb(255 141 102 / .55);
  box-shadow: 0 18px 42px rgb(0 0 0 / .55), 0 0 0 3px rgb(255 107 74 / .16), inset 0 1px 0 rgb(255 255 255 / .28);
}
.dot { width: 7px; height: 7px; border-radius: 50%; background: #34d399; box-shadow: 0 0 8px rgb(52 211 153 / .75); }
.dot.warn { background: #fbbf24; box-shadow: 0 0 8px rgb(251 191 36 / .75); }

/* Expanded Glassy panel */
.panel {
  width: 348px; max-height: 82vh; display: flex; flex-direction: column;
  border-radius: 20px;
  border: 1px solid rgb(255 255 255 / .16);
  background: linear-gradient(160deg, rgb(30 25 27 / .86), rgb(15 14 18 / .93));
  box-shadow: 0 24px 64px rgb(0 0 0 / .58), inset 0 1px 0 rgb(255 255 255 / .2);
  backdrop-filter: blur(24px) saturate(1.5);
  -webkit-backdrop-filter: blur(24px) saturate(1.5);
  overflow: hidden;
}
.head {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 12px 14px 10px;
  border-bottom: 1px solid rgb(255 255 255 / .08);
}
.brand { display: flex; align-items: center; gap: 9px; font-weight: 700; font-size: 13px; letter-spacing: -.01em; color: #fff; }
.brand-sub { font-size: 10px; font-weight: 600; color: #ff9a7a; background: rgb(255 107 74 / .16); padding: 2px 7px; border-radius: 999px; }
.actions { display: flex; align-items: center; gap: 4px; }
.icon-btn {
  display: inline-grid; place-items: center;
  height: 26px; min-width: 26px; padding: 0 6px; border-radius: 8px;
  border: 1px solid transparent; background: rgb(255 255 255 / .04);
  color: rgb(255 255 255 / .72); cursor: pointer; font: 600 11px/1 inherit;
  transition: background .14s, color .14s, border-color .14s;
}
.icon-btn:hover { background: rgb(255 255 255 / .12); color: #fff; }
.icon-btn.active { background: linear-gradient(135deg, #ff855e, #e94927); color: #fff; border-color: rgb(255 255 255 / .25); }

.toolbar {
  display: flex; align-items: center; gap: 6px;
  padding: 8px 14px;
  border-bottom: 1px solid rgb(255 255 255 / .07);
}
.select {
  flex: 1; min-width: 0; height: 28px;
  background: rgb(255 255 255 / .06); color: #fff;
  border: 1px solid rgb(255 255 255 / .12); border-radius: 9px;
  padding: 0 10px; font: 500 11.5px/1 inherit; outline: none;
}
.select:focus { border-color: rgb(255 133 94 / .6); }

.tabs {
  display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px;
  margin: 8px 14px 4px; padding: 3px;
  border-radius: 11px; background: rgb(255 255 255 / .05);
  border: 1px solid rgb(255 255 255 / .06);
}
.tab {
  background: none; border: 0; border-radius: 8px;
  color: rgb(255 255 255 / .62); padding: 6px 8px; cursor: pointer;
  font: 600 11.5px/1 inherit; transition: background .15s, color .15s;
}
.tab:hover { color: #fff; }
.tab.active { background: rgb(255 255 255 / .14); color: #fff; box-shadow: inset 0 1px 0 rgb(255 255 255 / .18); }

.body { padding: 10px 14px 14px; overflow: auto; }
.sec { margin-top: 11px; padding-top: 11px; border-top: 1px solid rgb(255 255 255 / .08); }
.label {
  font-size: 10.5px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase;
  color: rgb(255 255 255 / .52); margin-bottom: 7px;
  display: flex; justify-content: space-between; align-items: center;
}

.chips { display: flex; flex-wrap: wrap; gap: 5px; }
.chip {
  border: 1px solid rgb(255 255 255 / .12); background: rgb(255 255 255 / .05);
  color: rgb(255 255 255 / .8); border-radius: 8px; padding: 4px 9px;
  cursor: pointer; font: 600 11px/1.1 inherit; transition: all .14s;
}
.chip:hover { border-color: rgb(255 255 255 / .28); color: #fff; }
.chip.active { background: linear-gradient(135deg, #ff855e, #e94927); color: #fff; border-color: transparent; box-shadow: 0 4px 12px rgb(233 73 39 / .35); }
.chip.static { cursor: default; font-weight: 500; }

/* Backdrop Preview Card */
.preview-box {
  position: relative; width: 100%; aspect-ratio: 16 / 9;
  border-radius: 12px; overflow: hidden;
  border: 1px solid rgb(255 255 255 / .14);
  background: repeating-conic-gradient(rgb(255 255 255 / .07) 0% 25%, rgb(0 0 0 / .2) 0% 50%) 50% / 14px 14px;
  box-shadow: inset 0 2px 10px rgb(0 0 0 / .35);
}
.preview-canvas { width: 100%; height: 100%; display: block; }
.preview-meta {
  position: absolute; left: 8px; bottom: 8px;
  padding: 3px 8px; border-radius: 999px;
  background: rgb(12 12 16 / .76); border: 1px solid rgb(255 255 255 / .14);
  backdrop-filter: blur(8px);
  color: #fff; font: 600 10px/1.2 ui-monospace, monospace;
}

.metrics {
  display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-bottom: 8px;
}
.metric {
  background: rgb(255 255 255 / .045); border: 1px solid rgb(255 255 255 / .07);
  border-radius: 10px; padding: 7px 9px;
}
.metric-k { font-size: 10px; color: rgb(255 255 255 / .5); margin-bottom: 2px; }
.metric-v { font: 700 12px/1.2 ui-monospace, monospace; color: #fff; }

.spark { width: 100%; height: 28px; display: block; background: rgb(255 255 255 / .03); border-radius: 8px; margin-bottom: 8px; }
.warn { color: #fbbf24; font-size: 11.5px; margin-bottom: 4px; }
.ok { color: #34d399; font-size: 11.5px; font-weight: 600; }
.muted { color: rgb(255 255 255 / .55); font-size: 11.5px; }

/* Tune sliders */
.row { display: grid; grid-template-columns: 86px 1fr 40px; align-items: center; gap: 8px; margin-bottom: 8px; }
.row input[type=range] { width: 100%; accent-color: #ff6b4a; margin: 0; }
.row .val { text-align: right; color: #fff; }
.copy-btn {
  border: 1px solid rgb(255 255 255 / .16); background: rgb(255 255 255 / .07);
  color: #fff; border-radius: 8px; padding: 4px 10px; cursor: pointer; font: 600 11px/1 inherit;
}
.copy-btn:hover { background: rgb(255 255 255 / .15); }

/* Visual Isometric Layer Stack */
.stack-viz {
  position: relative; width: 100%; height: 116px;
  display: flex; align-items: center; justify-content: center;
  border-radius: 14px; margin-bottom: 10px;
  background: radial-gradient(circle at 50% 60%, rgb(255 107 74 / .12), rgb(255 255 255 / .02) 70%);
  border: 1px solid rgb(255 255 255 / .08);
  overflow: hidden;
}
.stack-plane {
  position: absolute; width: 150px; height: 52px; border-radius: 14px;
  border: 1.5px solid rgb(255 255 255 / .22);
  background: linear-gradient(135deg, rgb(255 255 255 / .14), rgb(255 255 255 / .04));
  box-shadow: 0 8px 20px rgb(0 0 0 / .32);
  display: flex; align-items: center; justify-content: space-between; padding: 0 12px;
  font: 600 10.5px/1 ui-monospace, monospace; color: rgb(255 255 255 / .82);
  cursor: pointer; transition: all .18s cubic-bezier(.22,1,.36,1);
}
.stack-plane:hover { border-color: rgb(255 255 255 / .5); }
.stack-plane.active {
  border-color: #ff7a59;
  background: linear-gradient(135deg, rgb(255 122 89 / .38), rgb(233 73 39 / .16));
  color: #fff;
  box-shadow: 0 10px 26px rgb(233 73 39 / .35);
}
.stack-plane.under { border-color: rgb(244 114 182 / .55); }
.stack-plane.above { border-color: rgb(96 165 250 / .55); }

.el-item {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  width: 100%; text-align: left; padding: 8px 10px; margin-bottom: 5px;
  border-radius: 10px; border: 1px solid rgb(255 255 255 / .08);
  background: rgb(255 255 255 / .035); color: #f5f3f0; cursor: pointer; font: inherit;
  transition: background .14s, border-color .14s;
}
.el-item:hover { background: rgb(255 255 255 / .08); }
.el-item.active { border-color: #ff7a59; background: rgb(255 107 74 / .15); }
.badges { display: inline-flex; align-items: center; gap: 4px; }
.badge { font: 600 10px/1.2 ui-monospace, monospace; padding: 2px 7px; border-radius: 999px; background: rgb(52 211 153 / .18); color: #34d399; }
.badge.css { background: rgb(251 191 36 / .2); color: #fbbf24; }
.badge.above { background: rgb(96 165 250 / .22); color: #93c5fd; }
.badge.under { background: rgb(244 114 182 / .22); color: #f472b6; }

.highlight {
  position: fixed; pointer-events: none; z-index: 2147483646;
  border: 1.5px dashed #ff7a59; background: rgb(255 107 74 / .08);
  border-radius: 12px; transition: all .08s ease-out;
}
.highlight-tag {
  position: absolute; left: 0; top: -22px;
  background: linear-gradient(135deg, #ff855e, #e94927); color: #fff;
  padding: 2px 7px; border-radius: 6px;
  font: 700 10px/1.4 ui-monospace, monospace; white-space: nowrap;
  box-shadow: 0 4px 12px rgb(0 0 0 / .35);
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

/** Opt-in developer mode HUD for inspecting Glassy render stages, backdrop preview, visual layers, and conflicts. */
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
  let activeTab: Tab = "overview";
  let activeMode: DebugMode = "off";
  let copiedAt = 0;
  const history: number[] = [];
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
    highlight.innerHTML = `<span class="highlight-tag">${describeElement(target, idx)} · ${Math.round(r.width)}×${Math.round(r.height)}</span>`;
  };

  const sparkline = (values: number[]) => {
    if (!values.length) return "";
    const max = Math.max(16, ...values);
    const step = 300 / Math.max(1, values.length - 1);
    const pts = values.map((v, i) => `${(i * step).toFixed(1)},${(25 - (v / max) * 20).toFixed(1)}`).join(" ");
    const budgetY = (25 - (16.6 / max) * 20).toFixed(1);
    return `<svg class="spark" viewBox="0 0 300 28" preserveAspectRatio="none">
      <line x1="0" y1="${budgetY}" x2="300" y2="${budgetY}" stroke="#34d399" stroke-opacity=".32" stroke-dasharray="3 3"/>
      <polyline fill="none" stroke="#ff7a59" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" points="${pts}"/>
    </svg>`;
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
    // Preserve exact aspect ratio (object-fit: contain) so the preview is never stretched
    const scale = Math.min(cw / iw, ch / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    const dx = (cw - dw) * 0.5;
    const dy = (ch - dh) * 0.5;
    try {
      ctx.drawImage(img, dx, dy, dw, dh);
    } catch {}
  };

  const render = () => {
    const all = getAll();
    if (!selected || !selected.isConnected) selected = all[0] ?? null;

    const anyIssues = all.some((el) => el.inspect().issues.length > 0);

    if (collapsed) {
      highlight.hidden = true;
      box.innerHTML = `<button class="fab" data-expand title="Open Glassy DevTools">
        ${glassyLogoSvg(22)}
        <span>Glassy</span>
        <span class="dot${anyIssues ? " warn" : ""}"></span>
        <span class="mono muted">${all.length}</span>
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
        const backdropLabel = info.backdrop
          ? `${info.backdrop.kind} · ${info.backdrop.width}×${info.backdrop.height}${info.backdrop.live ? " · live" : ""}`
          : "none";
        const skippedHtml = info.skippedEffects.length ? info.skippedEffects.join(", ") : "none";
        const sourceEntries = Object.entries(info.materialSources);
        const sourcesHtml = sourceEntries.length
          ? sourceEntries.map(([k, src]) => `<span class="chip static">${k}: <b>${src}</b></span>`).join("")
          : `<span class="muted">all defaults</span>`;
        const issuesHtml = info.issues.length
          ? info.issues.map((i) => `<div class="warn">⚠ ${i}</div>`).join("")
          : `<div class="ok">✓ No visual or pipeline conflicts</div>`;

        bodyHtml = `
          <div class="metrics">
            <div class="metric"><div class="metric-k">Engine</div><div class="metric-v">${info.engine}</div></div>
            <div class="metric"><div class="metric-k">Frame</div><div class="metric-v">${info.lastFrameMs} ms</div></div>
            <div class="metric"><div class="metric-k">Quality</div><div class="metric-v">${info.quality}</div></div>
          </div>
          ${sparkline(history)}
          <div class="label">Render Stage</div>
          <div class="chips">${modeBtns}</div>
          ${info.backdropImage ? `<div class="sec"><div class="label">Backdrop</div><div class="preview-box"><canvas class="preview-canvas" width="320" height="180" data-preview></canvas><span class="preview-meta">${backdropLabel}</span></div></div>` : ""}
          <div class="sec">
            <div class="label">Quality Policy</div>
            <div class="chips">${qBtns}</div>
          </div>
          <div class="sec"><div class="label">Material Sources</div><div class="chips">${sourcesHtml}</div></div>
          <div class="sec"><div class="label">Skipped Effects</div><div class="muted">${skippedHtml}</div></div>
          <div class="sec"><div class="label">Conflicts &amp; Diagnostics</div>${issuesHtml}</div>
        `;
      } else if (activeTab === "tune") {
        const m = info.material;
        const rows = tuneFields
          .map((f) => {
            const val = m[f.key];
            return `<label class="row">
              <span class="muted">${f.key}</span>
              <input type="range" data-tune="${f.attr}" min="${f.min}" max="${f.max}" step="${f.step}" value="${val}">
              <span class="val mono">${f.step >= 1 ? Math.round(val) : val.toFixed(2)}</span>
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
        const visibleStack = all.slice(0, 5);
        const stepY = visibleStack.length > 1 ? Math.min(20, 64 / (visibleStack.length - 1)) : 0;
        const startY = 58 - ((visibleStack.length - 1) * stepY) / 2;
        // Draw bottom-to-top so top layers visually sit in front
        const planes = [...visibleStack]
          .reverse()
          .map((el) => {
            const idx = all.indexOf(el);
            const r = el.getBoundingClientRect();
            const isSel = el === selected;
            const relCls = !isSel && overlapsRect(r, selRect) ? (idx < selIndex ? " above" : " under") : "";
            const y = startY + idx * stepY;
            const zOrder = visibleStack.length - idx;
            return `<div class="stack-plane${isSel ? " active" : ""}${relCls}" data-select="${idx}" style="top:${y - 26}px; z-index:${zOrder}; transform: perspective(420px) rotateX(46deg) rotateZ(-14deg)${isSel ? " translateZ(8px) scale(1.04)" : ""};">
              <span>${describeElement(el, idx)}</span>
              <span>z:${el.inspect().layer}</span>
            </div>`;
          })
          .join("");

        const listHtml = all
          .map((el, i) => {
            const st = el.inspect();
            const r = el.getBoundingClientRect();
            const rel = el !== selected && overlapsRect(r, selRect)
              ? (i < selIndex ? `<span class="badge above">above</span>` : `<span class="badge under">under</span>`)
              : "";
            return `<button class="el-item${el === selected ? " active" : ""}" data-select="${i}">
              <span>${describeElement(el, i)} <span class="mono muted">z:${st.layer} · ${Math.round(r.width)}×${Math.round(r.height)}</span></span>
              <span class="badges">${rel}<span class="badge${st.engine === "css" ? " css" : ""}">${st.engine}</span></span>
            </button>`;
          })
          .join("");

        bodyHtml = `<div class="stack-viz">${planes}</div>${listHtml}`;
      }
    }

    box.innerHTML = `<div class="panel">
      <div class="head">
        <div class="brand">${glassyLogoSvg(20)}<span>Glassy</span><span class="brand-sub">DEV</span></div>
        <div class="actions">
          <button class="icon-btn${picking ? " active" : ""}" data-pick title="Pick glass element">⌖</button>
          <button class="icon-btn${showOutline ? " active" : ""}" data-outline title="Toggle outline">□</button>
          <button class="icon-btn" data-recapture title="Force backdrop recapture">↻</button>
          <button class="icon-btn${simulateFallback ? " active" : ""}" data-fallback title="Simulate CSS fallback">CSS</button>
          <button class="icon-btn" data-collapse title="Minimize to Glassy logo">✕</button>
        </div>
      </div>
      <div class="toolbar">
        <select class="select" data-el-select>${optionsHtml}</select>
      </div>
      <div class="tabs">
        <button class="tab${activeTab === "overview" ? " active" : ""}" data-tab="overview">Overview</button>
        <button class="tab${activeTab === "tune" ? " active" : ""}" data-tab="tune">Tune</button>
        <button class="tab${activeTab === "layers" ? " active" : ""}" data-tab="layers">Layers (${all.length})</button>
      </div>
      <div class="body">${bodyHtml}</div>
    </div>`;

    if (info && activeTab === "overview") drawBackdropPreview(info);
    updateHighlight();
  };

  const select = (el: EdinstvoGlass | null) => {
    if (selected === el) return;
    restoreDebug(selected);
    selected = el;
    history.length = 0;
    if (selected && activeMode !== "off" && !collapsed) selected.setAttribute("debug", activeMode);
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
    const target = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-expand],[data-collapse],[data-pick],[data-outline],[data-recapture],[data-fallback],[data-tab],[data-mode],[data-quality],[data-select],[data-copy]");
    if (!target) return;
    if (target.hasAttribute("data-expand")) { expand(); return; }
    if (target.hasAttribute("data-collapse")) { collapse(); return; }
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
    const target = event.target as HTMLSelectElement | null;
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
