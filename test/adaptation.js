export async function checkAdaptation(check, wait) {
  const { setSceneMaterial } = await import("/dist/index.js");
  const source = document.createElement("canvas");
  source.width = source.height = 64;
  const context = source.getContext("2d");
  const paint = color => { context.fillStyle = color; context.fillRect(0, 0, 64, 64); };
  paint("white");
  const glass = document.createElement("edinstvo-glass");
  glass.style.cssText = "position:fixed;left:260px;top:20px;width:160px;height:90px";
  glass.source = source;
  glass.setAttribute("adaptation-duration", "0");
  glass.textContent = "Adaptive glass";
  document.body.append(glass);
  try {
    await wait(200);
    check("adaptation stays off by default", !glass.hasAttribute("data-glass-contrast"));
    setSceneMaterial({ adaptation: "full" });
    await wait(250);
    check("scene material enables adaptation", Number(glass.dataset.glassContrast) >= 4.49);
    check("light backdrop gets dark foreground", glass.style.getPropertyValue("--glass-foreground") === "rgb(0 0 0)");
    check("light backdrop sets data-glass-tone=light and --glass-ink", glass.dataset.glassTone === "light" && glass.style.getPropertyValue("--glass-ink") === "rgb(0 0 0)");
    paint("black"); glass.invalidate(); await wait(250);
    check("dark backdrop gets light foreground", glass.style.getPropertyValue("--glass-foreground") === "rgb(255 255 255)");
    check("dark backdrop sets data-glass-tone=dark and --glass-ink", glass.dataset.glassTone === "dark" && glass.style.getPropertyValue("--glass-ink") === "rgb(255 255 255)");
    glass.setAttribute("adaptation", "off");
    await wait(150);
    check("local off overrides scene adaptation", !glass.hasAttribute("data-glass-contrast") && !glass.hasAttribute("data-glass-tone") && !glass.style.getPropertyValue("--glass-foreground") && !glass.style.getPropertyValue("--glass-ink"));
    setSceneMaterial(null);
    glass.style.color = "white"; paint("white");
    glass.setAttribute("adaptation-duration", "300");
    glass.setAttribute("adaptation", "full");
    await wait(80);
    check("adaptation interpolates instead of switching instantly", glass.hasAttribute("data-glass-adapting") && glass.style.getPropertyValue("--glass-foreground") !== "rgb(0 0 0)");
    await wait(1100);
    check("adaptive animation settles", !glass.hasAttribute("data-glass-adapting"));
    const { Renderer } = await import("/dist/renderer.js");
    const renderer = Renderer.shared, draw = renderer.draw;
    let draws = 0;
    renderer.draw = function(job) { if (job.target.canvas === glass.shadowRoot.querySelector("canvas")) draws++; return draw.call(this, job); };
    try { await wait(200); check("settled adaptation stops drawing", draws === 0); }
    finally { renderer.draw = draw; }

    // #30 material="clear" / "regular" attribute & #35 reactive CSS variables on root class change
    const themed = document.createElement("edinstvo-glass");
    themed.style.cssText = "position:fixed;left:200px;top:200px;width:120px;height:60px";
    themed.setAttribute("adaptation-duration", "0");
    themed.setAttribute("material", "clear");
    themed.source = source;
    const styleEl = document.createElement("style");
    styleEl.textContent = ".test-dark-theme edinstvo-glass.reactive-test { --glass-frost: 0.42; }";
    themed.className = "reactive-test";
    document.head.append(styleEl);
    document.body.append(themed);
    try {
      await wait(180);
      const effClear = JSON.parse(themed.dataset.glassEffective || "{}");
      check("material='clear' attribute sets frost=0 and adaptation='off'", effClear.frost === 0 && effClear.adaptation === "off");
      themed.setAttribute("material", "regular");
      await wait(180);
      const effReg = JSON.parse(themed.dataset.glassEffective || "{}");
      check("material='regular' attribute enables adaptation='full'", effReg.adaptation === "full");
      themed.removeAttribute("material");
      document.documentElement.classList.add("test-dark-theme");
      await wait(180);
      const effDark = JSON.parse(themed.dataset.glassEffective || "{}");
      check("root class toggle reactively updates --glass-frost", Math.abs(effDark.frost - 0.42) < 0.01);
      themed.setAttribute("quality", "low");
      await wait(120);
      check("quality='low' sets data-glass-quality='low'", themed.dataset.glassQuality === "low");
      themed.setAttribute("quality", "high");
      await wait(120);
      check("quality='high' sets data-glass-quality='high'", themed.dataset.glassQuality === "high");
      themed.setAttribute("debug", "bevel");
      await wait(100);
      const info = themed.inspect();
      check("inspect() reports engine, backdrop, debug mode and skipped effects", info.engine === "webgl" && info.ready && info.debug === "bevel" && info.backdrop !== null && Array.isArray(info.skippedEffects) && info.materialSources.frost === "css");
      themed.style.overflow = "hidden";
      const conflictInfo = themed.inspect();
      check("inspect() detects visual CSS overflow:hidden conflict", conflictInfo.issues.some(i => i.includes("overflow")));
      themed.style.overflow = "";
      themed.removeAttribute("debug");
      const { enableGlassDebugger } = await import("/dist/debug.js");
      const dbg = enableGlassDebugger({ target: themed });
      check("enableGlassDebugger mounts HUD isolated with data-engine='debug'", Boolean(document.querySelector('[data-engine="debug"]')));
      dbg.destroy();
      check("debugger destroy() removes HUD cleanly", !document.querySelector('[data-engine="debug"]'));
    } finally {
      document.documentElement.classList.remove("test-dark-theme");
      styleEl.remove();
      themed.remove();
    }
  } finally { setSceneMaterial(null); glass.remove(); }
}
