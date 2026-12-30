export async function checkMotion(check, wait) {
  const { Renderer } = await import("/dist/renderer.js");
  const source = document.createElement("canvas");
  source.width = source.height = 64;
  source.getContext("2d").fillRect(0, 0, 64, 64);
  const lens = document.createElement("edinstvo-glass");
  lens.style.cssText = "position:fixed;left:25px;top:15px;width:145px;height:44px;border-radius:22px";
  lens.textContent = "Glass control";
  lens.source = source;
  const renderer = Renderer.shared;
  const lensCanvas = lens.shadowRoot.querySelector("canvas");
  const frames = [];
  const draw = renderer.draw;
  renderer.draw = function (job) {
    if (job.target.canvas === lensCanvas) frames.push({ lensing: job.lensing, visibility: job.visibility, halfWidth: job.boxes[2], ripple: job.ripple?.[3] ?? 0, touch: job.touch[2], frost: job.material.frost });
    return draw.call(this, job);
  };
  const settle = async promise => Promise.race([promise.then(() => true), wait(2500).then(() => false)]);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  try {
    document.body.append(lens);
    await wait(250);
    frames.length = 0;
    check("hide promise settles at the hidden endpoint", await settle(lens.hide()) && lens.hasAttribute("data-glass-hidden"));
    if (!reduced) {
      check("lens remains opaque through intermediate geometry", frames.some(frame => frame.visibility === 1 && frame.lensing > 0.1 && frame.lensing < 0.9));
      check("appearance changes geometry and reaches a transparent endpoint",
        frames.some(frame => frame.halfWidth < frames[0].halfWidth - 5) && frames.at(-1)?.visibility === 0);
    }
    frames.length = 0;
    check("show promise settles at the visible endpoint", await settle(lens.show()) && !lens.hasAttribute("data-glass-hidden"));
    if (reduced) {
      await wait(120);
      check("reduced motion presents only fully formed frames", frames.length > 0 && frames.every(frame => frame.visibility === 1 && frame.lensing === 1));
    }
    const hide = lens.hide();
    await wait(32);
    const show = lens.show();
    const hideAgain = lens.hide();
    await wait(32);
    const finish = lens.show();
    check("superseded show and hide promises all resolve", await settle(Promise.all([hide, show, hideAgain, finish])));
    check("interruption leaves the capsule fully visible",
      !lens.hasAttribute("data-glass-hidden") && getComputedStyle(lens.shadowRoot.querySelector(".content")).opacity === "1");
    await wait(120);
    const atRest = frames.length;
    await wait(220);
    check("settled appearance stops drawing", atRest === frames.length);

    // #28 right-click does not stick pressed, and #34 ripple activates on primary click and settles
    lens.setAttribute("ripple", "");
    await wait(60);
    frames.length = 0;
    lens.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, isPrimary: true, pointerType: "mouse", button: 2, pointerId: 9, clientX: 60, clientY: 30 }));
    await wait(120);
    check("right-click does not trigger press glow or ripple", frames.every(f => f.touch === 0 && f.ripple === 0));
    frames.length = 0;
    lens.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, isPrimary: true, pointerType: "mouse", button: 0, pointerId: 10, clientX: 60, clientY: 30 }));
    lens.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, isPrimary: true, pointerType: "mouse", button: 0, pointerId: 10, clientX: 60, clientY: 30 }));
    await wait(180);
    if (!reduced) check("primary click triggers optical ripple", frames.some(f => f.ripple > 0.5));
    await wait(700);
    const afterRipple = frames.length;
    await wait(150);
    check("ripple settles back to idle", afterRipple === frames.length);

    // #40 material-to-material transitions (frosted -> clear with interruption)
    frames.length = 0;
    const toFrosted = lens.transitionTo({ frost: 0.72, transparency: 0.8, tint: "#1e293b" }, { duration: 220, easing: "ease" });
    await wait(70);
    const midBack = lens.transitionTo("clear", { duration: 200, easing: "spring" });
    check("interrupted material transitions both resolve", await settle(Promise.all([toFrosted, midBack])));
    check("transition to clear reaches frost=0 and clears transitioning state", !lens.hasAttribute("data-glass-transitioning") && frames.at(-1)?.frost === 0);
    if (!reduced) check("material transition produces intermediate frost values", frames.some(f => f.frost > 0.05 && f.frost < 0.7));
    const afterTransition = frames.length;
    await wait(150);
    check("settled material transition stops drawing", afterTransition === frames.length);

    const pending = lens.hide();
    lens.remove();
    check("disconnect resolves pending appearance", await settle(pending));
  } finally {
    renderer.draw = draw;
    lens.remove();
  }
}
