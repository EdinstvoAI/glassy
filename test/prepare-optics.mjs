import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const snapshot = mkdtempSync(join(tmpdir(), "glass-optics-"));
try {
  for (const version of ["1.1.4", "1.1.5", "1.1.6"]) {
    const src = join(snapshot, version);
    mkdirSync(src);
    const archive = execFileSync("git", ["archive", `v${version}`, "src", "tsconfig.json"], { cwd: root });
    execFileSync("tar", ["-x", "-C", src], { input: archive });
    execFileSync(npm, ["run", "build", "--", "--project", join(src, "tsconfig.json"), "--outDir", join(root, "demo", "releases", version)], { cwd: root, stdio: "inherit" });
  }
} finally {
  rmSync(snapshot, { recursive: true, force: true });
}
