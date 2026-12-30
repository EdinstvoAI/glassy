import type { EdinstvoGlass } from "./element.js";
import type { DebugMode, GlassInspection } from "./surface.js";

export interface GlassDebuggerOptions {
  target?: EdinstvoGlass | null;
}

export interface GlassDebuggerHandle {
  select(element: EdinstvoGlass | null): void;
  destroy(): void;
}

const modes: readonly DebugMode[] = ["off", "normals", "displacement", "bevel", "fresnel"];

const hudCss = `
:host {
  position: fixed; right: 16px; bottom: 16px; z-index: 2147483647;
  font: 500 12px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace;
  color: #e5e7eb;
}
.panel {
  width: 320px; max-height: 76vh; overflow: auto;
  background: rgb(13 15 22 / .92);
  border: 1px solid rgb(255 255 255 / .14);
  border-radius: 14px; padding: 12px 14px;
  box-shadow: 0 18px 48px rgb(0 0 0 / .45);
  backdrop-filter: blur(12px);
}
.head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
.title { font-weight: 700; color: #fff; font-size: 12px; }
.close { background: none; border: 0; color: #9ca3af; cursor: pointer; font: inherit; padding: 2px 6px; }
.close:hover { color: #fff; }
.modes { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 10px; }
.mode {
  border: 1px solid rgb(255 255 255 / .16); background: rgb(255 255 255 / .06);
  color: #d1d5db; border-radius: 6px; padding: 3px 8px; cursor: pointer; font: inherit;
}
.mode.active { background: #fff; color: #111; border-color: #fff; font-weight: 700; }
.kv { display: grid; grid-template-columns: 104px 1fr; gap: 3px 8px; margin-bottom: 8px; }
.k { color: #9ca3af; }
.v { color: #f9fafb; word-break: break-word; }
.sec { margin-top: 8px; padding-top: 8px; border-top: 1px solid rgb(255 255 255 / .1); }
.label { color: #93c5fd; font-weight: 700; margin-bottom: 4px; }
.warn { color: #fbbf24; }
.muted { color: #9ca3af; }
`;

function isInspectable(el: Element | null): el is EdinstvoGlass {
  return Boolean(el && typeof (el as Partial<EdinstvoGlass>).inspect === "function");
}

/** Opt-in floating HUD for inspecting Glassy render stages, effective materials, and pipeline issues. */
export function enableGlassDebugger(options: GlassDebuggerOptions = {}): GlassDebuggerHandle {
  if (typeof document === "undefined") {
    return { select() {}, destroy() {} };
  }

  const host = document.createElement("div");
  host.setAttribute("data-engine", "debug");
  const root = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = hudCss;
  const panel = document.createElement("div");
  panel.className = "panel";
  root.append(style, panel);
  document.body.append(host);

  let selected: EdinstvoGlass | null = options.target ?? null;
  let activeMode: DebugMode = "off";
  let timer = 0;

  const restoreDebug = (el: EdinstvoGlass | null) => {
    if (el) el.removeAttribute("debug");
  };

  const render = () => {
    if (!selected || !selected.isConnected) {
      const first = document.querySelector("edinstvo-glass, edinstvo-glass-group");
      selected = isInspectable(first) ? first : null;
    }
    if (!selected) {
      panel.innerHTML = `<div class="head"><span class="title">Glassy Optical Debugger</span><button class="close" data-close>✕</button></div><div class="muted">Click any &lt;edinstvo-glass&gt; on the page to inspect.</div>`;
      return;
    }
    const info: GlassInspection = selected.inspect();
    const m = info.material;
    const modeBtns = modes
      .map((mode) => `<button class="mode${info.debug === mode ? " active" : ""}" data-mode="${mode}">${mode === "off" ? "final" : mode}</button>`)
      .join("");
    const backdropText = info.backdrop ? `${info.backdrop.kind} ${info.backdrop.width}×${info.backdrop.height}${info.backdrop.live ? " (live)" : ""}` : "none";
    const skippedHtml = info.skippedEffects.length ? info.skippedEffects.join(", ") : "none";
    const issuesHtml = info.issues.length ? info.issues.map((i) => `<div class="warn">• ${i}</div>`).join("") : `<div class="muted">No issues detected</div>`;

    panel.innerHTML = `
      <div class="head"><span class="title">Glassy Optical Debugger</span><button class="close" data-close>✕</button></div>
      <div class="modes">${modeBtns}</div>
      <div class="kv">
        <span class="k">engine</span><span class="v">${info.engine}${info.ready ? " (ready)" : ""}</span>
        <span class="k">quality</span><span class="v">${info.quality}</span>
        <span class="k">lastFrameMs</span><span class="v">${info.lastFrameMs} ms</span>
        <span class="k">backdrop</span><span class="v">${backdropText}</span>
        <span class="k">overlaps</span><span class="v">${info.overlaps}</span>
      </div>
      <div class="sec">
        <div class="label">Effective Material</div>
        <div class="kv">
          <span class="k">frost / ior</span><span class="v">${m.frost.toFixed(2)} / ${m.ior.toFixed(2)}</span>
          <span class="k">refraction</span><span class="v">${m.refraction.toFixed(2)} (depth ${m.depth.toFixed(0)}px)</span>
          <span class="k">transparency</span><span class="v">${m.transparency.toFixed(2)}</span>
          <span class="k">envLight</span><span class="v">${m.envLight.toFixed(2)}</span>
          <span class="k">adaptation</span><span class="v">${m.adaptation}</span>
        </div>
      </div>
      <div class="sec"><div class="label">Skipped Effects</div><div class="muted">${skippedHtml}</div></div>
      <div class="sec"><div class="label">Diagnostics</div>${issuesHtml}</div>
    `;
  };

  const select = (el: EdinstvoGlass | null) => {
    if (selected === el) return;
    restoreDebug(selected);
    selected = el;
    if (selected && activeMode !== "off") selected.setAttribute("debug", activeMode);
    render();
  };

  const onPanelClick = (event: Event) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;
    if (target.hasAttribute("data-close")) {
      destroy();
      return;
    }
    const mode = target.getAttribute("data-mode") as DebugMode | null;
    if (mode && selected) {
      activeMode = mode;
      if (mode === "off") selected.removeAttribute("debug");
      else selected.setAttribute("debug", mode);
      render();
    }
  };

  const onDocClick = (event: MouseEvent) => {
    const path = event.composedPath();
    if (path.includes(host)) return;
    for (const node of path) {
      if (node instanceof Element && isInspectable(node)) {
        select(node);
        return;
      }
    }
  };

  panel.addEventListener("click", onPanelClick);
  document.addEventListener("click", onDocClick, true);
  timer = window.setInterval(render, 350);
  render();

  const destroy = () => {
    window.clearInterval(timer);
    restoreDebug(selected);
    panel.removeEventListener("click", onPanelClick);
    document.removeEventListener("click", onDocClick, true);
    host.remove();
  };

  return { select, destroy };
}
