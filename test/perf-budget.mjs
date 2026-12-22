import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const budget = JSON.parse(readFileSync(join(root, "test/budget.json"), "utf8"));
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const chrome =
  process.env.CHROME_BIN ??
  (["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p) => existsSync(p)) ??
    "google-chrome");

const harnessHtml = `<!doctype html>
<meta charset="utf-8">
<style>
  body { margin: 0; background: linear-gradient(135deg, #ff7e5f, #feb47b); min-height: 100vh; }
  .grid { display: flex; gap: 16px; padding: 24px; }
  edinstvo-glass { width: 140px; height: 80px; }
</style>
<div class="grid">
  <edinstvo-glass frost="0.3" refraction="0.5">A</edinstvo-glass>
  <edinstvo-glass frost="0.3" refraction="0.5">B</edinstvo-glass>
  <edinstvo-glass frost="0.3" refraction="0.5">C</edinstvo-glass>
  <edinstvo-glass frost="0.3" refraction="0.5">D</edinstvo-glass>
</div>
<script type="module">
  let contexts = 0;
  let uploads = 0;
  const origGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function(type, opts) {
    if (type === "webgl2") contexts++;
    return origGetContext.call(this, type, opts);
  };
  const origTexImage = WebGL2RenderingContext.prototype.texImage2D;
  WebGL2RenderingContext.prototype.texImage2D = function(...args) {
    uploads++;
    return origTexImage.apply(this, args);
  };
  await import("/dist/define.js");
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(450);
  const settledUploadsStart = uploads;
  const t0 = performance.now();
  let frames = 0;
  await new Promise((done) => {
    const step = () => {
      frames++;
      if (frames >= 20) done();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  const avgFrameMs = (performance.now() - t0) / frames;
  const uploadsAfterSettle = uploads - settledUploadsStart;
  await fetch("/perf-result", {
    method: "POST",
    body: JSON.stringify({ contexts, uploadsAfterSettle, avgFrameMs }),
  });
</script>`;

function runDpr(dpr) {
  return new Promise((resolve, reject) => {
    let child;
    const server = createServer((req, res) => {
      if (req.url === "/perf-result") {
        let body = "";
        req.on("data", (c) => (body += c));
        req.on("end", () => {
          res.end();
          child?.kill();
          server.close();
          resolve(JSON.parse(body));
        });
        return;
      }
      if (req.url === "/perf.html") {
        res.writeHead(200, { "content-type": "text/html" });
        res.end(harnessHtml);
        return;
      }
      const file = join(root, normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)));
      if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) return res.writeHead(404).end();
      res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" });
      createReadStream(file).pipe(res);
    });
    server.listen(0, () => {
      const url = `http://127.0.0.1:${server.address().port}/perf.html`;
      child = spawn(
        chrome,
        ["--headless=new", "--use-gl=angle", "--enable-webgl", `--force-device-scale-factor=${dpr}`, "--window-size=1280,900", url],
        { stdio: "ignore" },
      );
    });
    setTimeout(() => {
      child?.kill();
      server.close();
      reject(new Error(`Performance budget timed out at DPR=${dpr}`));
    }, 20000);
  });
}

let failed = false;
for (const dpr of [1, 2]) {
  const m = await runDpr(dpr);
  const okCtx = m.contexts <= budget.maxWebglContexts;
  const okUp = m.uploadsAfterSettle <= budget.maxTextureUploadsAfterSettle;
  const okMs = m.avgFrameMs <= budget.maxAverageFrameMs;
  console.log(
    `DPR=${dpr}: contexts=${m.contexts}/${budget.maxWebglContexts}, uploadsAfterSettle=${m.uploadsAfterSettle}/${budget.maxTextureUploadsAfterSettle}, avgFrameMs=${m.avgFrameMs.toFixed(2)}/${budget.maxAverageFrameMs}`,
  );
  if (!okCtx || !okUp || !okMs) failed = true;
}
process.exit(failed ? 1 : 0);
