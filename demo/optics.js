const params = new URLSearchParams(location.search);
const names = { native: "Candidate defaults", regular: "Regular", clear: "Clear", fixed: "Fixed parameters", ...Object.fromEntries(["1.1.4", "1.1.5", "1.1.6"].flatMap(v => [[v, v], [`${v}-fixed`, `${v} fixed parameters`]])) };
const config = Object.fromEntries(["left", "right", "backdrop", "light", "dispersion"].map(id => [id, document.getElementById(id)]));
const sides = [...document.querySelectorAll("section")];
const frames = sides.map(side => side.querySelector("iframe"));
let visible = true;

for (const side of ["left", "right"]) {
  for (const [value, title] of Object.entries(names)) config[side].add(new Option(title, value));
  const requested = params.get(side);
  config[side].value = Object.hasOwn(names, requested) ? requested : side === "left" ? "1.1.6" : "regular";
}
if (["grid", "light", "dark", "photo"].includes(params.get("backdrop"))) config.backdrop.value = params.get("backdrop");
config.light.value = params.get("light") ?? -45;
config.dispersion.checked = params.get("dispersion") !== "off";

function send() {
  const values = { backdrop: config.backdrop.value, angle: Number(config.light.value), dispersion: config.dispersion.checked };
  frames.forEach(frame => frame.contentWindow.postMessage(values, location.origin));
}

function load() {
  for (const [index, side] of ["left", "right"].entries()) {
    const value = config[side].value;
    sides[index].querySelector("h2").textContent = names[value];
    const query = new URLSearchParams({ value, backdrop: config.backdrop.value, angle: config.light.value, dispersion: config.dispersion.checked });
    frames[index].src = `/demo/optics-scene.html?${query}`;
  }
  visible = true;
  toggle.textContent = "Hide capsules";
}

for (const side of ["left", "right"]) config[side].addEventListener("change", load);
for (const key of ["backdrop", "light", "dispersion"]) config[key].addEventListener("input", send);
const toggle = document.querySelector("#toggle");
toggle.addEventListener("click", () => {
  visible = !visible;
  frames.forEach(frame => frame.contentWindow.postMessage({ action: visible ? "show" : "hide" }, location.origin));
  toggle.textContent = visible ? "Hide capsules" : "Show capsules";
});
document.querySelector("#interrupt").addEventListener("click", () => {
  frames.forEach(frame => frame.contentWindow.postMessage({ action: "interrupt" }, location.origin));
  visible = true;
  toggle.textContent = "Hide capsules";
});
load();
