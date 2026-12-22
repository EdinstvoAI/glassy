const params = new URLSearchParams(location.search);
const version = /^(1\.1\.[456])(?:-fixed)?$/.exec(params.get("value"));
const modules = version ? `/demo/releases/${version[1]}` : "/dist";
const status = document.querySelector("#status");
const scene = document.querySelector("#background");
const capsule = document.querySelector("#capsule");
const surfaces = [...document.querySelectorAll("[source]")];
const photo = new Image();
photo.src = "/demo/blue-marble.jpg";
const loaded = photo.decode().then(() => true, () => false);
const context = scene.getContext("2d");
const settings = { backdrop: params.get("backdrop") ?? "grid", angle: Number(params.get("angle") ?? -45), dispersion: params.get("dispersion") === "true" };
let photoReady = false;
let engine;
try {
  engine = await import(`${modules}/index.js`);
  await import(`${modules}/define.js`);
} catch (error) {
  status.value = version ? "Build release variants with node test/prepare-optics.mjs" : error.message;
  throw error;
}

const fixed = {
  thickness: 18, strokeThickness: 1, bloom: 0.08, light: 0.3, glint: 0.35,
  rim: 0.25, lift: 0.03, lightColor: "#fff", lightSoftness: 0, lightDiffusion: 0,
  reflection: 0, dynamicRefraction: 0, transparency: 0.96, refraction: 0.65,
  depth: 12, dispersion: 0.2, frost: 0.18, splay: 0, tint: "auto",
  adaptation: "off", adaptationStrength: 1, adaptationDuration: 300,
  foreground: "auto", ior: 1.5, dispersionMode: "artistic",
};
const variant = params.get("value");
const material = variant?.endsWith("fixed") ? fixed : engine.materialPresets?.[variant] ?? {};

function paint() {
  const { width, height } = scene.getBoundingClientRect();
  const scale = Math.min(devicePixelRatio, 2);
  scene.width = Math.round(width * scale);
  scene.height = Math.round(height * scale);
  context.setTransform(scale, 0, 0, scale, 0, 0);
  const { backdrop } = settings;
  document.body.dataset.backdrop = backdrop;
  if (backdrop === "photo" && photoReady) {
    const size = Math.max(width, 535);
    context.fillStyle = "#090b10";
    context.fillRect(0, 0, width, height);
    context.drawImage(photo, (width - size) / 2, -25, size, size);
  } else {
    const gradient = context.createLinearGradient(0, 0, width, 460);
    const colors = { grid: ["#e54d33", "#f2b134", "#1d4ed8"], light: ["#fafafa", "#f4f1e9", "#c5d3e2"], dark: ["#151c38", "#253243", "#3b253c"] };
    (colors[backdrop] ?? colors.dark).forEach((color, i) => gradient.addColorStop(i / 2, color));
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);
    context.strokeStyle = backdrop === "light" ? "#121c2d30" : backdrop === "dark" ? "#dff7ff58" : "#ffffffbb";
    context.lineWidth = 1.5;
    context.beginPath();
    for (let x = 10; x < width; x += 24) { context.moveTo(x, 0); context.lineTo(x, height); }
    for (let y = 10; y < height; y += 24) { context.moveTo(0, y); context.lineTo(width, y); }
    context.stroke();
    context.fillStyle = backdrop === "dark" ? "#eee" : "#161c21";
    context.font = "700 39px sans-serif";
    for (let y = 158; y < height; y += 166) context.fillText("Behind the lens", 16, y);
  }
  for (const surface of surfaces) surface.invalidate();
}

function applyMaterial() {
  for (const surface of surfaces) {
    const overrides = settings.dispersion ? {} : { dispersion: 0 };
    surface.material = { ...material, ...overrides, lightAngle: settings.angle };
  }
}

function diagnostics() {
  const { engine, glassBackdrop, glassFallback } = capsule.dataset;
  status.value = [engine, glassBackdrop ?? `canvas ${scene.width}×${scene.height}`, glassFallback].filter(Boolean).join(" · ");
}
new MutationObserver(diagnostics).observe(capsule, { attributes: true, attributeFilter: ["data-engine", "data-glass-backdrop", "data-glass-fallback"] });
document.querySelector("#capsule button").addEventListener("click", () => {
  capsule.hide();
  setTimeout(() => capsule.show(), 160);
});
for (const blob of document.querySelectorAll(".blob")) {
  let drag;
  blob.addEventListener("pointerdown", event => {
    blob.setPointerCapture(event.pointerId);
    drag = [event.clientX - blob.offsetLeft, event.clientY - blob.offsetTop];
  });
  blob.addEventListener("pointermove", event => {
    if (!drag) return;
    blob.style.left = `${event.clientX - drag[0]}px`;
    blob.style.top = `${event.clientY - drag[1]}px`;
  });
  for (const event of ["pointerup", "pointercancel"]) blob.addEventListener(event, () => { drag = null; });
}
addEventListener("message", event => {
  if (event.origin !== location.origin || event.source !== parent) return;
  const { action, backdrop, angle, dispersion } = event.data;
  if (action === "show") capsule.show();
  else if (action === "hide") capsule.hide();
  else if (action === "interrupt") {
    capsule.hide();
    setTimeout(() => capsule.show(), 85);
    setTimeout(() => capsule.hide(), 150);
    setTimeout(() => capsule.show(), 215);
  } else {
    if (backdrop !== settings.backdrop) { settings.backdrop = backdrop; paint(); }
    Object.assign(settings, { angle, dispersion });
    applyMaterial();
  }
});
photoReady = await loaded;
applyMaterial();
paint();
diagnostics();
addEventListener("resize", paint);
