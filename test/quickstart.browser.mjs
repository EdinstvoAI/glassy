import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const [noBuild = "http://127.0.0.1:8000", vite = "http://127.0.0.1:5173", output = "dist/quickstart-evidence"] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ["--enable-unsafe-swiftshader"] });
await mkdir(output, { recursive: true });

try {
  for (const [kind, url] of [["no-build", noBuild], ["vite", vite]]) {
    for (const blocked of [false, true]) {
      const fixture = await browser.newContext({ viewport: { width: 620, height: 340 } });
      if (blocked) await fixture.addInitScript(() => {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function(type, ...rest) {
          return ["webgl", "webgl2", "experimental-webgl"].includes(type) ? null : get.call(this, type, ...rest);
        };
      });
      const page = await fixture.newPage();
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.goto(url);
      await page.waitForFunction(mode => document.querySelector("#status").textContent.startsWith(mode), blocked ? "CSS fallback" : "WebGL");
      const diagnostics = await page.evaluate(() => {
        const glass = document.querySelector("edinstvo-glass");
        const lens = glass.shadowRoot.querySelector("canvas");
        const content = glass.shadowRoot.querySelector(".content");
        const scene = document.querySelector("#scene");
        const alpha = lens.getContext("2d").getImageData(lens.width >> 1, lens.height >> 1, 1, 1).data[3];
        return {
          status: document.querySelector("#status").textContent,
          registered: Boolean(customElements.get("edinstvo-glass")),
          label: content.querySelector("slot").assignedNodes()[0].textContent,
          cssBackground: getComputedStyle(glass).backgroundColor,
          foreground: getComputedStyle(content).color,
          canvas: [scene.width, scene.height],
          lensAlpha: alpha,
          hidden: lens.hidden,
        };
      });
      if (errors.length || !diagnostics.registered || (blocked ? !diagnostics.hidden : diagnostics.lensAlpha < 240)) {
        throw new Error(JSON.stringify({ kind, blocked, errors, ...diagnostics }));
      }
      console.log(JSON.stringify({ kind, blocked, ...diagnostics }));
      await page.screenshot({ path: join(output, `quickstart-${kind}-${blocked ? "css" : "webgl"}.jpg`), quality: 85 });
      await fixture.close();
    }
  }
} finally {
  await browser.close();
}
