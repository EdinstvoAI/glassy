import type { EdinstvoGlass } from "./element.js";
import type { GlassQuality } from "./quality.js";
import type { DebugMode, GlassInspection } from "./surface.js";

export interface GlassDebuggerOptions {
  target?: EdinstvoGlass | null;
  /** Starts collapsed to the Glassy logo button by default (true). */
  collapsed?: boolean;
}

export interface GlassDebuggerHandle {
  select(element: EdinstvoGlass | EdinstvoGlass[] | null): void;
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

export const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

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
.highlight.hover { border-style: dashed; background: rgb(13 153 255 / .04); }
.highlight-tag {
  position: absolute; left: -1px; top: -18px;
  background: #0d99ff; color: #fff; padding: 1px 5px; border-radius: 2px;
  font: 500 10px/14px Inter, -apple-system, sans-serif; white-space: nowrap;
}
.selection-bar {
  display: flex; align-items: center; justify-content: space-between;
  padding: 6px 12px; border-bottom: 1px solid #3c3c3c;
  background: #262626; font-size: 10.5px; color: #aaa;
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
  const overlays = document.createElement("div");
  root.append(style, overlays, box);
  document.body.append(host);

  let selection = new Set<EdinstvoGlass>(options.target ? [options.target] : []);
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
    const items = [...document.querySelectorAll("[data-engine], [data-glass-group]")].filter(isInspectable);
    items.sort((a, b) => {
      const la = a.inspect().layer;
      const lb = b.inspect().layer;
      if (la !== lb) return lb - la;
      return (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) ? 1 : -1;
    });
    return items;
  };

  /** Targets currently affected by Stage / Quality / Tune / Recapture / CSS actions (all elements when nothing is selected). */
  const getTargets = (all = getAll()) => {
    const live = [...selection].filter((el) => el.isConnected);
    return live.length ? live : all;
  };

  const prevEngineAttr = new WeakMap<EdinstvoGlass, string | null>();
  const applyFallbackPreview = (el: EdinstvoGlass, active: boolean) => {
    if (active) {
      if (!prevEngineAttr.has(el)) prevEngineAttr.set(el, el.getAttribute("engine"));
      el.setAttribute("engine", "css");
    } else if (prevEngineAttr.has(el)) {
      const prev = prevEngineAttr.get(el);
      prevEngineAttr.delete(el);
      if (prev === null || prev === undefined) el.removeAttribute("engine");
      else el.setAttribute("engine", prev);
    }
  };

  const restoreAllDebug = () => {
    for (const el of getAll()) {
      el.removeAttribute("debug");
      if (simulateFallback) applyFallbackPreview(el, false);
    }
  };

  const applyStageToTargets = (mode: DebugMode) => {
    const all = getAll();
    const targets = new Set(getTargets(all));
    for (const el of all) {
      if (targets.has(el) && mode !== "off" && !collapsed) el.setAttribute("debug", mode);
      else el.removeAttribute("debug");
    }
  };

  const updateHighlight = () => {
    if (collapsed) {
      overlays.innerHTML = "";
      return;
    }
    const all = getAll();
    const items: { el: EdinstvoGlass; isHover: boolean }[] = [];
    if (showOutline) {
      for (const el of selection) {
        if (el.isConnected) items.push({ el, isHover: false });
      }
    }
    if (picking && hovered && hovered.isConnected && !selection.has(hovered)) {
      items.push({ el: hovered, isHover: true });
    }
    overlays.innerHTML = items
      .map(({ el, isHover }) => {
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return "";
        const idx = Math.max(0, all.indexOf(el));
        return `<div class="highlight${isHover ? " hover" : ""}" style="left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px">
          <span class="highlight-tag">${escapeHtml(describeElement(el, idx))} · ${Math.round(r.width)} × ${Math.round(r.height)}</span>
        </div>`;
      })
      .join("");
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
    for (const el of [...selection]) {
      if (!el.isConnected) selection.delete(el);
    }

    if (collapsed) {
      overlays.innerHTML = "";
      box.innerHTML = `<button class="fab" data-expand title="Open Glassy Inspector">
        ${glassyLogoSvg(18)}
        <span>Glassy</span>
        <span class="fab-count">${all.length}</span>
      </button>`;
      return;
    }

    const selectedList = [...selection];
    const primary = selectedList.length === 1 ? selectedList[0] : null;
    const targets = getTargets(all);
    const primaryInfo: GlassInspection | null = primary ? primary.inspect() : null;
    const selectionLabel = selectedList.length === 0
      ? `Page · All (${all.length})`
      : selectedList.length === 1
        ? describeElement(selectedList[0], Math.max(0, all.indexOf(selectedList[0])))
        : `${selectedList.length} selected`;

    let bodyHtml = `<div class="sec muted">No glass elements on page.</div>`;

    if (all.length) {
      const stageBtns = modes
        .map((m) => `<button class="seg-btn${activeMode === m.id ? " active" : ""}" data-mode="${m.id}">${m.label}</button>`)
        .join("");
      const firstQuality = (targets[0]?.getAttribute("quality") as GlassQuality | null) ?? "auto";
      const sameQuality = targets.every((el) => ((el.getAttribute("quality") as GlassQuality | null) ?? "auto") === firstQuality);
      const qBtns = (["auto", "high", "medium", "low"] as const)
        .map((q) => `<button class="seg-btn${sameQuality && firstQuality === q ? " active" : ""}" data-quality="${q}">${q}</button>`)
        .join("");

      if (activeTab === "inspect") {
        if (primary && primaryInfo) {
          const r = primary.getBoundingClientRect();
          const backdropMeta = primaryInfo.backdrop
            ? `${primaryInfo.backdrop.kind} · ${primaryInfo.backdrop.width}×${primaryInfo.backdrop.height}`
            : "none";
          const sourcesEntries = Object.entries(primaryInfo.materialSources);
          const sourcesHtml = sourcesEntries.length
            ? sourcesEntries.map(([k, src]) => `<div class="list-line"><span class="muted">${escapeHtml(k)}</span><span>${escapeHtml(String(src))}</span></div>`).join("")
            : `<div class="muted">All defaults</div>`;
          const skippedHtml = primaryInfo.skippedEffects.length ? escapeHtml(primaryInfo.skippedEffects.join(", ")) : "None";
          const issuesHtml = primaryInfo.issues.length
            ? primaryInfo.issues.map((i) => `<div class="warn">${escapeHtml(i)}</div>`).join("")
            : `<div class="ok">No conflicts detected</div>`;

          bodyHtml = `
            <div class="sec">
              <div class="sec-head"><span>Layout &amp; Pipeline</span><span class="muted num">${primaryInfo.lastFrameMs} ms</span></div>
              <div class="grid2">
                <div class="field"><span class="field-k">X</span><span class="field-v">${Math.round(r.left)}</span></div>
                <div class="field"><span class="field-k">Y</span><span class="field-v">${Math.round(r.top)}</span></div>
                <div class="field"><span class="field-k">W</span><span class="field-v">${Math.round(r.width)}</span></div>
                <div class="field"><span class="field-k">H</span><span class="field-v">${Math.round(r.height)}</span></div>
                <div class="field"><span class="field-k">Engine</span><span class="field-v">${primaryInfo.engine}</span></div>
                <div class="field"><span class="field-k">Quality</span><span class="field-v">${primaryInfo.quality}</span></div>
              </div>
            </div>
            <div class="sec">
              <div class="sec-head"><span>Stage</span></div>
              <div class="seg">${stageBtns}</div>
            </div>
            ${primaryInfo.backdropImage ? `<div class="sec">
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
        } else {
          // Scene / Multi-selection overview
          const infos = targets.map((el) => el.inspect());
          const webglCount = infos.filter((i) => i.engine === "webgl").length;
          const totalFrameMs = infos.reduce((sum, i) => sum + i.lastFrameMs, 0);
          const allIssues = infos.flatMap((info, idx) =>
            info.issues.map((msg) => `${describeElement(targets[idx], all.indexOf(targets[idx]))}: ${msg}`),
          );
          const issuesHtml = allIssues.length
            ? allIssues.map((i) => `<div class="warn">${escapeHtml(i)}</div>`).join("")
            : `<div class="ok">No conflicts across ${targets.length} surfaces</div>`;

          bodyHtml = `
            <div class="sec">
              <div class="sec-head"><span>${selectedList.length ? `Selection (${targets.length})` : `All Surfaces (${targets.length})`}</span><span class="muted num">${totalFrameMs.toFixed(1)} ms</span></div>
              <div class="grid2">
                <div class="field"><span class="field-k">WebGL</span><span class="field-v">${webglCount}</span></div>
                <div class="field"><span class="field-k">CSS</span><span class="field-v">${targets.length - webglCount}</span></div>
              </div>
            </div>
            <div class="sec">
              <div class="sec-head"><span>Stage (${selectedList.length ? "Selected" : "All"})</span></div>
              <div class="seg">${stageBtns}</div>
            </div>
            <div class="sec">
              <div class="sec-head"><span>Quality Policy (${selectedList.length ? "Selected" : "All"})</span></div>
              <div class="seg">${qBtns}</div>
            </div>
            <div class="sec">
              <div class="sec-head"><span>Conflicts</span><button class="text-btn" data-copy-json>${Date.now() - copiedAt < 1400 ? "Copied" : "Copy JSON"}</button></div>
              ${issuesHtml}
            </div>
          `;
        }
      } else if (activeTab === "tune") {
        const refMaterial = targets[0].inspect().material;
        const rows = tuneFields
          .map((f) => {
            const val = refMaterial[f.key];
            const mixed = targets.some((el) => Math.abs(el.inspect().material[f.key] - val) > 0.005);
            return `<label class="tune-row">
              <span class="muted">${f.key}</span>
              <input type="range" data-tune="${f.attr}" min="${f.min}" max="${f.max}" step="${f.step}" value="${val}">
              <span class="tune-val">${mixed ? "Mix" : (f.step >= 1 ? Math.round(val) : val.toFixed(2))}</span>
            </label>`;
          })
          .join("");
        const copied = Date.now() - copiedAt < 1400;
        bodyHtml = `<div class="sec">
          <div class="sec-head"><span>Material (${selectedList.length ? targets.length : "All"})</span><span><button class="text-btn" data-reset style="margin-right:10px;color:#aaa">Reset</button><button class="text-btn" data-copy>${copied ? "Copied" : "Copy attrs"}</button></span></div>
          ${rows}
        </div>`;
      } else {
        const selRect = primary?.getBoundingClientRect() ?? null;
        const selIndex = primary ? all.indexOf(primary) : -1;
        const overlapsRect = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        const rows = all
          .map((el, i) => {
            const st = el.inspect();
            const er = el.getBoundingClientRect();
            const isGroup = el.hasAttribute("data-glass-group") || el.tagName.toLowerCase().includes("group");
            const isNested = Boolean(el.parentElement?.closest("[data-glass-group]"));
            const rel = primary && selRect && el !== primary && overlapsRect(er, selRect) ? (i < selIndex ? "↑ " : "↓ ") : "";
            return `<button class="layer-row${selection.has(el) ? " active" : ""}" data-select="${i}">
              <span class="layer-left">
                ${isNested ? `<span class="layer-indent">└</span>` : ""}
                ${layerIconSvg(isGroup)}
                <span class="layer-name">${escapeHtml(describeElement(el, i))}</span>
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
          <button class="icon-btn${picking ? " active" : ""}" data-pick title="Pick elements (Shift+Click for multi)">⌖</button>
          <button class="icon-btn${showOutline ? " active" : ""}" data-outline title="Show bounds">□</button>
          <button class="icon-btn" data-recapture title="Recapture backdrop">↻</button>
          <button class="icon-btn${simulateFallback ? " active" : ""}" data-fallback title="Preview CSS fallback">CSS</button>
          <button class="icon-btn" data-collapse title="Collapse">✕</button>
        </div>
      </div>
      <div class="selection-bar">
        <span>${escapeHtml(selectionLabel)}</span>
        <span>${selection.size ? `<button class="text-btn" data-clear-sel>Clear</button>` : `<span class="muted">Shift+Click = multi</span>`}</span>
      </div>
      <div class="tabs">
        <button class="tab${activeTab === "inspect" ? " active" : ""}" data-tab="inspect">Inspect</button>
        <button class="tab${activeTab === "tune" ? " active" : ""}" data-tab="tune">Design</button>
        <button class="tab${activeTab === "layers" ? " active" : ""}" data-tab="layers">Layers (${all.length})</button>
      </div>
      <div class="body">${bodyHtml}</div>
    </div>`;

    if (primaryInfo && activeTab === "inspect") drawBackdropPreview(primaryInfo);
    updateHighlight();
  };

  const select = (input: EdinstvoGlass | EdinstvoGlass[] | null) => {
    if (input === null) selection = new Set();
    else if (Array.isArray(input)) selection = new Set(input);
    else selection = new Set([input]);
    applyStageToTargets(activeMode);
    render();
  };

  const toggleSelect = (el: EdinstvoGlass) => {
    if (selection.has(el)) selection.delete(el);
    else selection.add(el);
    applyStageToTargets(activeMode);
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
    restoreAllDebug();
    render();
  };

  const expand = () => {
    collapsed = false;
    applyStageToTargets(activeMode);
    render();
  };

  const onBoxClick = (event: MouseEvent) => {
    const target = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-expand],[data-collapse],[data-pick],[data-outline],[data-recapture],[data-fallback],[data-tab],[data-mode],[data-quality],[data-select],[data-clear-sel],[data-copy],[data-copy-json],[data-reset]");
    if (!target) return;
    if (target.hasAttribute("data-expand")) { expand(); return; }
    if (target.hasAttribute("data-collapse")) { collapse(); return; }
    if (target.hasAttribute("data-clear-sel")) { select(null); return; }
    if (target.hasAttribute("data-pick")) {
      setPicking(!picking);
      return;
    }
    if (target.hasAttribute("data-outline")) {
      showOutline = !showOutline;
      render();
      return;
    }
    const targets = getTargets();
    if (target.hasAttribute("data-recapture")) {
      for (const el of targets) el.invalidate();
      render();
      return;
    }
    if (target.hasAttribute("data-fallback")) {
      simulateFallback = !simulateFallback;
      for (const el of targets) applyFallbackPreview(el, simulateFallback);
      render();
      return;
    }
    const tab = target.getAttribute("data-tab") as Tab | null;
    if (tab) { activeTab = tab; render(); return; }
    const mode = target.getAttribute("data-mode") as DebugMode | null;
    if (mode) {
      activeMode = mode;
      applyStageToTargets(mode);
      render();
      return;
    }
    const quality = target.getAttribute("data-quality") as GlassQuality | null;
    if (quality) {
      for (const el of targets) el.setAttribute("quality", quality);
      render();
      return;
    }
    const selIdx = target.getAttribute("data-select");
    if (selIdx !== null) {
      const el = getAll()[Number(selIdx)] ?? null;
      if (el) {
        if (event.shiftKey || event.metaKey || event.ctrlKey) toggleSelect(el);
        else select(el);
      }
      return;
    }
    if (target.hasAttribute("data-copy") && targets.length) {
      const m = targets[0].inspect().material;
      const snippet = tuneFields.map((f) => `${f.attr}="${f.step >= 1 ? Math.round(m[f.key]) : m[f.key].toFixed(2)}"`).join(" ");
      navigator.clipboard?.writeText(snippet).catch(() => {});
      copiedAt = Date.now();
      render();
      return;
    }
    if (target.hasAttribute("data-copy-json") && targets.length) {
      const payload = targets.length === 1
        ? (({ backdropImage: _img, ...rest }) => rest)(targets[0].inspect())
        : targets.map((el) => (({ backdropImage: _img, ...rest }) => rest)(el.inspect()));
      navigator.clipboard?.writeText(JSON.stringify(payload, null, 2)).catch(() => {});
      copiedAt = Date.now();
      render();
      return;
    }
    if (target.hasAttribute("data-reset")) {
      for (const el of targets) {
        for (const f of tuneFields) el.removeAttribute(f.attr);
      }
      render();
    }
  };

  const onBoxInput = (event: Event) => {
    const target = event.target as HTMLInputElement | null;
    if (!target) return;
    const attr = target.getAttribute("data-tune");
    if (!attr) return;
    for (const el of getTargets()) el.setAttribute(attr, target.value);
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
      const closest = node.closest("[data-engine], [data-glass-group]");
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
    if (!el) {
      if (!event.shiftKey) select(null);
      return;
    }
    if (event.shiftKey || event.metaKey || event.ctrlKey) toggleSelect(el);
    else select(el);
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
    if (el) {
      if (event.shiftKey || event.metaKey || event.ctrlKey) toggleSelect(el);
      else select(el);
    }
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
    restoreAllDebug();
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
