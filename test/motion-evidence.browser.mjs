import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const base = process.env.GLASS_URL ?? "http://127.0.0.1:4173";
const output = process.argv[2] ?? "dist/optics-evidence";
const scratch = await mkdtemp(join(tmpdir(), "glass-motion-"));
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ["--enable-unsafe-swiftshader"] });
await mkdir(output, { recursive: true });

async function ready(page, backdrop, right = "native") {
  await page.goto(`${base}/demo/optics.html?left=1.1.6&right=${right}&backdrop=${backdrop}`);
  const frames = page.frames().slice(1);
  for (const frame of frames) await frame.waitForFunction(() => document.querySelector("#status")?.value.startsWith("webgl"));
  return frames;
}

try {
  for (const backdrop of ["light", "dark"]) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 720 }, deviceScaleFactor: 1 });
    await page.clock.install();
    await ready(page, backdrop);
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 100);
    await page.evaluate(() => document.getElementById("interrupt").click());
    for (let frame = 0; frame < 24; frame++) {
      if (frame) await page.clock.runFor(40);
      const file = join(scratch, `frame-${String(frame).padStart(2, "0")}.jpg`);
      await page.screenshot({ path: file, quality: 85 });
    }
    execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-framerate", "25", "-i", join(scratch, "frame-%02d.jpg"),
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "faststart", join(output, `motion-${backdrop}.mp4`)]);
    await page.close();
  }

  const page = await browser.newPage({ viewport: { width: 1200, height: 720 }, deviceScaleFactor: 1 });
  const frames = await ready(page, "grid");
  for (const frame of frames) {
    const first = await frame.locator(".blob").first().boundingBox();
    const second = await frame.locator(".blob").last().boundingBox();
    await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
    await page.mouse.down();
    await page.mouse.move(second.x - 19, second.y + second.height / 2, { steps: 14 });
    await page.mouse.up();
  }
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(output, "motion-merge-grid.jpg"), quality: 85 });
  await page.close();
} finally {
  await browser.close();
  await rm(scratch, { recursive: true, force: true });
}
