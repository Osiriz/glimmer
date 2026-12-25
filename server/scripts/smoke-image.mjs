// Starts the built image with the options of compose.yaml (docker/compose.ci.yaml) and checks that it really shows a
// card: the health check alone stays green when Chromium cannot start. Needs Docker; Node only for this script.
// Usage: node scripts/smoke-image.mjs [image]   (default: glimmer:local)
import { spawnSync } from "node:child_process";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const PORT = "18099";
const BASE = `http://127.0.0.1:${PORT}`;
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
  const answer = await fetch(`${BASE}/healthz`).catch(() => null);
  if (answer?.status !== 200) return "an answer of /healthz";
  cookie ??= await setUpPin();
  if (cookie === null) return "the setup code in the log";
  const state = await fetch(`${BASE}/api/state`, { headers: { cookie } }).then((response) => response.json());
  return state.transfers?.length > 0 ? null : "a picture on the simulated display";
}

/**
 * Set up the PIN of the configuration page with the code of the log, as after the first start.
 * @returns {Promise<string | null>} the cookie of the login, null while the log has no code yet
 */
async function setUpPin() {
  const ask = async (body) => {
    const answer = await fetch(`${BASE}/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!answer.ok) throw new Error(`The login refused "${body.action}" (${answer.status}).`);
    return answer;
  };
  await ask({ action: "showCode" });
  const code = /configuration page is (\d{6}) /.exec(compose("logs", "--no-color"))?.[1];
  if (code === undefined) return null;
  const { ticket } = await (await ask({ action: "enterCode", code })).json();
  const created = await ask({ action: "create", ticket, pin: "904512" });
  return created.headers.get("set-cookie").split(";")[0];
}

let cookie = null;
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
