// Runs the integration tests (integration/) in the image: the pictures of the cards and the configuration page.
// Needs Docker. The options of the container are those of docker/compose.yaml.
// Usage: node scripts/integration.mjs [--update] [--no-build]
//   --update    write the pictures of this run into integration/references instead of comparing
//   --no-build  use the image glimmer:integration as it is (the CI builds it before)
// Pictures that differ are in integration/output afterwards.
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const IMAGE = "glimmer:integration";
const CONTAINER = "glimmer-integration";
// A network without a way out: no test reaches the internet, but the container has an address that is not loopback,
// which the test of the webpage setup needs (the website mode refuses loopback addresses).
const NETWORK = "glimmer-integration";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const update = process.argv.includes("--update");

/**
 * Run docker and show what it prints.
 * @param {string[]} args the arguments
 * @returns {number} the exit code
 */
function docker(...args) {
  const { status, error } = spawnSync("docker", args, { cwd: root, stdio: "inherit" });
  if (error) throw error;
  return status ?? 1;
}

if (!process.argv.includes("--no-build")) {
  const built = docker("build", "-f", "docker/Dockerfile", "--target", "integration", "-t", IMAGE, "..");
  if (built !== 0) process.exit(built);
}

const target = path.join(root, "integration", update ? "references" : "output");
rmSync(path.join(root, "integration", "output"), { recursive: true, force: true });
// One that an aborted run left behind.
spawnSync("docker", ["network", "rm", NETWORK]);
if (docker("network", "create", "--internal", NETWORK) !== 0) process.exit(1);
let status = 1;
try {
  status = docker(
    ...[
      "run",
      "--name",
      CONTAINER,
      "--network",
      NETWORK,
      "--init",
      "--shm-size",
      "512m",
      "--memory",
      "2g",
      "--pids-limit",
      "512",
    ],
    ...["--cap-drop", "ALL", "--cap-add", "SYS_CHROOT", "--security-opt", "no-new-privileges:true"],
    ...["--security-opt", `seccomp=${path.join(root, "docker", "seccomp-chromium.json")}`],
    ...(update ? ["-e", "UPDATE_REFERENCES=1"] : []),
    IMAGE,
  );
  if (status !== 0 || update) {
    mkdirSync(target, { recursive: true });
    docker("cp", "-q", `${CONTAINER}:/out/.`, target);
  }
} finally {
  spawnSync("docker", ["rm", "-f", CONTAINER]);
  spawnSync("docker", ["network", "rm", NETWORK]);
}
process.exit(status);
