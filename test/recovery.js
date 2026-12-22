export async function checkRecovery(check, wait) {
  function source(id, color) {
    const canvas = document.createElement("canvas");
    Object.assign(canvas, { id, width: 128, height: 128 });
    const context = canvas.getContext("2d");
    context.fillStyle = color;
    context.fillRect(0, 0, canvas.width, canvas.height);
    document.body.append(canvas);
    return canvas;
  }
  const red = source("recovery-red", "#f00");
  const blue = source("recovery-blue", "#00f");
  const glass = document.createElement("edinstvo-glass");
  glass.style.cssText = "position:fixed;left:20px;top:20px;width:144px;height:64px";
  glass.material = { transparency: 1, frost: 0, glint: 0, rim: 0, bloom: 0, light: 0 };
  glass.setAttribute("source", "#recovery-red");
  document.body.append(glass);
  const lens = glass.shadowRoot.querySelector("canvas");
  const center = () => lens.getContext("2d").getImageData(lens.width >> 1, lens.height >> 1, 1, 1).data;
  try {
    await wait(250);
    check("valid first source paints red in WebGL", glass.dataset.engine === "webgl" && center()[0] > 220);
    glass.setAttribute("source", "[");
    await wait(250);
    check("invalid source switches to CSS and hides old canvas", glass.dataset.engine === "css" && lens.hidden);
    glass.setAttribute("source", "#recovery-blue");
    check("retry keeps CSS until a new frame is drawn", glass.dataset.engine === "css" && lens.hidden);
    await wait(250);
    check("corrected source paints blue without remounting", glass.dataset.engine === "webgl" && !lens.hidden && center()[2] > 220 && center()[0] < 30);
    glass.setAttribute("source", "#recovery-later");
    await wait(250);
    check("missing selector keeps CSS instead of a stale frame", glass.dataset.engine === "css" && lens.hidden);
    blue.id = "recovery-later";
    glass.invalidate();
    await wait(250);
    check("explicit invalidate retries a repaired selector", glass.dataset.engine === "webgl" && center()[2] > 220);
    glass.source = "auto";
    blue.style.pointerEvents = red.style.pointerEvents = "none";
    await wait(250);
    check("auto reports a solid source even in WebGL", glass.dataset.engine === "webgl" && glass.dataset.glassBackdrop === "solid 1×1");
    const target = document.createElement("div");
    target.id = "recovery-dom";
    target.style.cssText = "width:164px;height:84px;background:#0f0";
    document.body.append(target);
    const origGetImageData = CanvasRenderingContext2D.prototype.getImageData;
    try {
      CanvasRenderingContext2D.prototype.getImageData = function() { throw new DOMException("Temporary capture failure", "SecurityError"); };
      glass.source = "#recovery-dom";
      await wait(450);
      check("a failed DOM capture goes to CSS", glass.dataset.engine === "css" && lens.hidden);
      CanvasRenderingContext2D.prototype.getImageData = origGetImageData;
      glass.invalidate();
      await wait(450);
      check("explicit invalidate retries a previously failed DOM capture",
        glass.dataset.engine === "webgl" && glass.dataset.glassBackdrop?.startsWith("capture ") && center()[1] > 220);
    } finally {
      CanvasRenderingContext2D.prototype.getImageData = origGetImageData;
      target.remove();
    }

  } finally {
    glass.remove();
    red.remove();
    blue.remove();
  }
}
