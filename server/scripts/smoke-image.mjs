// Starts the built image with the options of compose.yaml (docker/compose.ci.yaml) and checks that it really shows a
// card: the health check alone stays green when Chromium cannot start. Needs Docker; Node only for this script.
// Usage: node scripts/smoke-image.mjs [image]   (default: glimmer:local)
import { spawnSync } from "node:child_process";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const PORT = "18099";
const LIMIT_MS = 60_000;
const dockerDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "docker");
const env = {
  ...process.env,
  GLIMMER_IMAGE: process.argv[2] ?? "glimmer:local",
  GLIMMER_PORTS: `127.0.0.1:${PORT}:8080`,
};

/**
 * Run docker compose for the test container.
 * @param {...string} args the arguments
 * @returns {string} what it printed
 */
function compose(...args) {
  const files = ["-p", "glimmer-smoke", "-f", "compose.yaml", "-f", "compose.ci.yaml"];
  const { status, stdout, stderr, error } = spawnSync("docker", ["compose", ...files, ...args], {
    cwd: dockerDir,
    env,
    encoding: "utf8",
  });
  if (error) throw error;
  if (status !== 0) throw new Error(`docker compose ${args[0]} failed: ${stderr}`);
  return stdout + stderr;
}

/**
 * What is still missing.
 * @returns {Promise<string | null>} null when the container shows the clock and is healthy
 */
async function missing() {
  const log = compose("logs", "--no-color");
  for (const line of ["Chromium", "Clock started", "Display: connected"])
    if (!log.includes(line)) return `"${line}" in the log`;
  const answer = await fetch(`http://127.0.0.1:${PORT}/healthz`).catch(() => null);
  if (answer?.status !== 200) return "an answer of /healthz";
  const state = await fetch(`http://127.0.0.1:${PORT}/api/state`).then((response) => response.json());
  return state.transfers?.length > 0 ? null : "a picture on the simulated display";
}

let reason = "a start";
try {
  compose("up", "-d", "--no-build");
  const end = Date.now() + LIMIT_MS;
  while (Date.now() < end) {
    reason = await missing();
    if (reason === null) break;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  console.log(compose("logs", "--no-color"));
} finally {
  compose("down", "-v");
}
if (reason !== null) {
  console.error(`The image did not start properly: ${reason} is missing.`);
  process.exit(1);
}
console.log("The image shows the clock.");
