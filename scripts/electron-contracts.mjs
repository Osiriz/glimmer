// Runs the contracts of src/testContracts in a real Electron, without a window (npm run test:electron).
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { build } from "esbuild";

const dir = mkdtempSync(path.join(tmpdir(), "glimmer-contracts-build-"));
const outfile = path.join(dir, "main.cjs");
let status = 1;
try {
  await build({
    entryPoints: ["src/testContracts/electronMain.ts"],
    outfile,
    bundle: true,
    platform: "node",
    format: "cjs",
    external: ["electron"],
  });
  const electron = createRequire(import.meta.url)("electron");
  status = spawnSync(electron, [outfile], { stdio: "inherit", timeout: 60_000 }).status ?? 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
process.exit(status);
