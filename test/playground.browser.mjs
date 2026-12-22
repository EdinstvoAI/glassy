import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const [baseline, candidate, output = "dist/playground-evidence"] = process.argv.slice(2);
if (!baseline || !candidate) throw new Error("Provide the baseline and candidate Playground URLs.");
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ["--enable-unsafe-swiftshader"] });
const results = { browser: browser.version(), comparisons: {} };
await mkdir(output, { recursive: true });

try {
  for (const [label, url] of [["baseline", baseline], ["candidate", candidate]]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    await page.goto(url);
    const stage = page.locator("[data-playground] [data-stage]");
    await stage.locator("edinstvo-glass[data-engine=webgl]").first().waitFor();
    await stage.scrollIntoViewIfNeeded();
    const card = stage.locator(".card").first();
    await card.evaluate(element => { element.style.display = "none"; });
    await page.getByRole("button", { name: "Circle", exact: true }).click();
    const glass = stage.locator("[data-added-shape]");
    await glass.evaluate(element => Object.assign(element.style, { left: "calc(50% - 42px)", top: "115px" }));
    const waitForFrame = () => glass.evaluate(element => new Promise(resolve => {
      element.invalidate();
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    }));
    await waitForFrame();
    await page.waitForTimeout(500);
    const inspect = () => glass.evaluate(element => {
      const canvas = element.shadowRoot.querySelector("canvas");
      const source = element.parentElement.querySelector(":scope > canvas");
      const { x, y, width, height } = element.getBoundingClientRect();
      const bounds = source.getBoundingClientRect();
      const hitStack = document.elementsFromPoint(x + width / 2, y + height / 2).slice(0, 5).map(node => node.tagName.toLowerCase());
      const center = [...canvas.getContext("2d").getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data];
      return { viewport: [innerWidth, innerHeight], dpr: devicePixelRatio,
        glass: [x, y, width, height], engine: element.dataset.engine,
        selectedSource: element.source instanceof HTMLCanvasElement ? "explicit canvas" : element.source,
        actualSource: element.dataset.glassBackdrop ?? null, hitStack,
        sourcePixels: [source.width, source.height], canvasBounds: [bounds.x, bounds.y, bounds.width, bounds.height],
        effective: element.dataset.glassEffective ? JSON.parse(element.dataset.glassEffective) : null, center };
    });
    const auto = await inspect();
    if (auto.engine !== "webgl" || auto.center[3] < 250) throw new Error(`${label} did not draw when using source=auto`);
    await stage.screenshot({ path: join(output, `playground-${label}-auto.jpg`), quality: 85 });
    await glass.evaluate(element => { element.source = element.parentElement.querySelector(":scope > canvas"); });
    await waitForFrame();
    const explicit = await inspect();
    if (explicit.engine !== "webgl" || explicit.center[3] < 250) throw new Error(`${label} did not draw with an explicit canvas`);
    results.comparisons[label] = { auto, explicit };
    if (label === "candidate") {
      await glass.evaluate(async element => {
        const { materialPresets } = await import("/glass/index.js");
        element.source = "auto";
        element.material = materialPresets.clear;
      });
      await waitForFrame();
      await page.waitForTimeout(500);
      results.comparisons[label].clear = await inspect();
      await stage.screenshot({ path: join(output, "playground-candidate-clear.jpg"), quality: 85 });
    }
    await page.close();
  }
} finally {
  await writeFile(join(output, "playground-chrome.json"), JSON.stringify(results, null, 2) + "\n");
  await browser.close();
}
