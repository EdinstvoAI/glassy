import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const base = process.env.GLASS_URL ?? "http://127.0.0.1:4173";
const output = process.argv[2] ?? "dist/optics-evidence";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN,
  args: ["--enable-unsafe-swiftshader"],
});
const results = { browser: browser.version(), scenes: [] };
await mkdir(output, { recursive: true });

function collect() {
  const bg = document.querySelector("#background");
  const source = bg.getContext("2d");
  const scale = bg.width / bg.clientWidth;
  const background = document.body.dataset.backdrop;
  const data = {};
  for (const id of ["capsule", "panel"]) {
    const host = document.getElementById(id);
    const canvas = host.shadowRoot.querySelector("canvas");
    if (host.dataset.engine !== "webgl" || canvas.hidden) throw new Error(`${id} is not drawing on WebGL`);
    const context = canvas.getContext("2d");
    const box = canvas.getBoundingClientRect();
    const hostBox = host.getBoundingClientRect();
    const minX = Math.ceil((hostBox.left - box.left + 5) * scale);
    const maxX = Math.floor((hostBox.right - box.left - 5) * scale);
    const minY = Math.ceil((hostBox.top - box.top + 4) * scale);
    const maxY = Math.floor((hostBox.bottom - box.top - 4) * scale);
    const rendered = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const sourcePixels = source.getImageData(0, 0, bg.width, bg.height).data;
    let count = 0, clipped = 0, centerDelta = 0, centralCount = 0, edgeDelta = 0, edgeCount = 0;
    for (let y = minY; y < maxY; y += 2) {
      for (let x = minX; x < maxX; x += 2) {
        const pos = (y * canvas.width + x) * 4;
        if (rendered[pos + 3] < 254) continue;
        count++;
        if (rendered[pos] >= 254 && rendered[pos + 1] >= 254 && rendered[pos + 2] >= 254) clipped++;
        const sourceX = Math.floor(x + box.left * scale);
        const sourceY = Math.floor(y + (box.top + scrollY) * scale);
        const at = (sourceY * bg.width + sourceX) * 4;
        const delta = [0, 1, 2].reduce((total, c) => total + Math.abs(rendered[pos+c] - sourcePixels[at+c]), 0) / 3;
        const edge = Math.min(y - minY, maxY - y);
        if (edge < 5 * scale) { edgeCount++; edgeDelta += delta; }
        if (edge >= (maxY - minY) * 0.4) { centralCount++; centerDelta += delta; }
      }
    }
    const foreground = getComputedStyle(host.shadowRoot.querySelector(".content")).color;
    data[id] = { engine: host.dataset.engine, source: host.dataset.glassBackdrop ?? `canvas ${bg.width}×${bg.height}`,
      material: host.dataset.glassEffective ? JSON.parse(host.dataset.glassEffective) : null,
      clippedWhite: Number((clipped / count).toFixed(4)), centerDelta: Number((centerDelta / centralCount).toFixed(2)),
      edgeDelta: Number((edgeDelta / edgeCount).toFixed(2)), foreground };
  }
  return { background, dpr: devicePixelRatio, viewport: [innerWidth, innerHeight], ...data };
}

async function displacement(frame) {
  return frame.evaluate(async () => {
    const value = new URLSearchParams(location.search).get("value");
    const release = /^(1\.1\.[456])/.exec(value)?.[1];
    const modules = release ? `/demo/releases/${release}` : "/dist";
    const { Renderer } = await import(`${modules}/renderer.js`);
    const renderer = Renderer.shared;
    const draw = renderer.draw;
    const samples = {};
    for (const id of ["capsule", "panel"]) {
      const host = document.getElementById(id);
      const canvas = host.shadowRoot.querySelector("canvas");
      let thickness;
      renderer.draw = function(job) {
        if (job.target.canvas !== canvas) return draw.call(this, job);
        thickness = Math.max(job.material.thickness * job.dpr, 1);
        return draw.call(this, { ...job, diagnostic: 2 });
      };
      try {
        host.invalidate();
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
        let edgeMax = 0, centerMax = 0;
        for (let y = 0; y < canvas.height; y++) {
          for (let x = 0; x < canvas.width; x++) {
            const offset = (y * canvas.width + x) * 4;
            if (pixels[offset + 3] < 254) continue;
            const distance = Math.hypot((pixels[offset] - 127.5) / 127.5, (pixels[offset + 1] - 127.5) / 127.5);
            const cssPixels = distance * thickness / Math.min(devicePixelRatio, 2);
            edgeMax = Math.max(edgeMax, cssPixels);
            if (Math.abs(x - canvas.width / 2) <= 8 && Math.abs(y - canvas.height / 2) <= 6) centerMax = Math.max(centerMax, cssPixels);
          }
        }
        samples[id] = { maxEdgeCssPx: +edgeMax.toFixed(2), centerCssPx: +centerMax.toFixed(2) };
      } finally {
        renderer.draw = draw;
        host.invalidate();
      }
    }
    return samples;
  });
}

async function settle(page) {
  await page.waitForFunction(() => document.querySelectorAll("iframe").length === 2);
  const frames = page.frames().slice(1);
  for (const frame of frames) {
    await frame.waitForFunction(() => document.querySelector("#status")?.value.startsWith("webgl"), undefined, { timeout: 10000 });
  }
  await page.waitForTimeout(500);
  return frames;
}

try {
  for (const dpr of [1, 2]) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 720 }, deviceScaleFactor: dpr });
    page.on("pageerror", error => console.error(error.message));
    const pairs = [
      ["1.1.4", "1.1.5"], ["1.1.6", "native"], ["1.1.4-fixed", "1.1.5-fixed"],
      ["1.1.6-fixed", "fixed"], ["regular", "clear"],
    ];
    for (const backdrop of ["grid", "light", "dark", "photo"]) {
      for (const [left, right] of pairs) {
        const url = new URL("/demo/optics.html", base);
        url.search = new URLSearchParams({ left, right, backdrop });
        await page.goto(url.href);
        const frames = await settle(page);
        const capture = backdrop === "grid" || left === "regular";
        const file = `dpr${dpr}-${backdrop}-${left}-${right}.jpg`;
        const sides = await Promise.all(frames.map(frame => frame.evaluate(collect)));
        results.scenes.push({ ...(capture ? { file } : {}), left, right, sides });
        if (backdrop === "grid") {
          for (const [index, frame] of frames.entries()) sides[index].displacement = await displacement(frame);
          await page.waitForTimeout(100);
        }
        if (capture) await page.screenshot({ path: join(output, file), quality: 82, scale: "css" });
      }
    }
    await page.goto(`${base}/demo/optics.html?left=1.1.6&right=regular&backdrop=grid&dispersion=off`);
    const frames = await settle(page);
    const measure = frame => frame.evaluate(async () => {
      const surface = document.querySelector("#panel");
      const canvas = surface.shadowRoot.querySelector("canvas");
      const { Renderer } = await import(location.search.includes("value=1.1.6") ? "/demo/releases/1.1.6/renderer.js" : "/dist/renderer.js");
      const renderer = Renderer.shared;
      const draw = renderer.draw;
      const draws = [];
      renderer.draw = function(job) {
        const start = performance.now();
        const result = draw.call(this, job);
        if (job.target.canvas === canvas) draws.push(performance.now() - start);
        return result;
      };
      try {
        for (let i = 0; i < 32; i++) {
          surface.style.translate = `calc(-50% + ${Math.sin(i / 5) * 16}px) 0`;
          surface.invalidate();
          await new Promise(resolve => requestAnimationFrame(resolve));
        }
      } finally { renderer.draw = draw; }
      const sorted = draws.slice(3).sort((a, b) => a - b);
      return { samples: sorted.length, medianDrawMs: sorted[Math.floor(sorted.length / 2)], p90DrawMs: sorted[Math.floor(sorted.length * 0.9)] };
    });
    const performance = [];
    for (const frame of frames) performance.push(await measure(frame));
    results.scenes.push({ dpr, performance, order: ["1.1.6", "regular"] });
    await page.locator("#light").fill("135");
    const panel = await frames[1].locator("#panel").boundingBox();
    await page.mouse.move(panel.x + panel.width - 14, panel.y + 16);
    for (const frame of frames) await frame.evaluate(() => window.scrollTo(0, 180));
    await page.waitForTimeout(550);
    await page.screenshot({ path: join(output, `dpr${dpr}-scrolled-light.jpg`), quality: 82, scale: "css" });
    if (dpr === 1) {
      for (const background of ["light", "dark"]) {
        await page.goto(`${base}/demo/optics.html?left=1.1.6&right=regular&backdrop=${background}`);
        await settle(page);
        await page.locator("#interrupt").click();
        await page.waitForTimeout(120);
        await page.screenshot({ path: join(output, `motion-${background}-in-flight.jpg`), quality: 82, scale: "css" });
        await page.waitForTimeout(1000);
        await page.screenshot({ path: join(output, `motion-${background}-settled.jpg`), quality: 82, scale: "css" });
      }
    }
    await page.close();
  }
} finally {
  await writeFile(join(output, "browser-metrics.json"), JSON.stringify(results, null, 2) + "\n");
  await browser.close();
}
