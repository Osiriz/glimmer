/**
 * Runs the contracts in a real Electron (`npm run test:electron`): Chromium's network stack and the encryption of the
 * operating system, which the unit tests can only replace. No window, no display, a data folder of its own.
 */

import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { app } from "electron";
import { electronSourceEnvironment } from "../main/electronSourceEnvironment";
import { DEFAULT_SETTINGS } from "../shared/settings";
import type { ContractCase } from "./contract";
import { FETCH_CONTRACT, startContractServer } from "./fetchContract";
import { SAFE_STORAGE_CONTRACT } from "./safeStorageContract";

/** A case that does not end counts as failed after this time. */
const LIMIT_MS = 10_000;

/**
 * Run one case.
 * @param entry the case
 * @param subject what it checks
 * @returns whether the promise was kept
 */
async function passes<Subject>(entry: ContractCase<Subject>, subject: Subject): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("no result in time")), LIMIT_MS);
  });
  try {
    await Promise.race([entry.check(subject), limit]);
    console.log(`ok      ${entry.name}`);
    return true;
  } catch (error) {
    console.log(`FAILED  ${entry.name}\n        ${String(error)}`);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** @returns whether every case passed */
async function run(): Promise<boolean> {
  const dir = await fs.mkdtemp(path.join(tmpdir(), "glimmer-contracts-"));
  app.setPath("userData", dir);
  await app.whenReady();
  const { fetchFn, safeStorage: safe } = electronSourceEnvironment(() => null, {
    get: () => DEFAULT_SETTINGS,
    update: () => Promise.resolve({ ok: false, reason: "refused" }),
    kept: () => [],
    dropKept: () => Promise.resolve(false),
  });
  let passed = true;
  for (const entry of FETCH_CONTRACT) {
    const server = await startContractServer();
    passed = (await passes(entry, { fetchFn, server })) && passed;
    await server.close();
  }
  for (const entry of SAFE_STORAGE_CONTRACT) passed = (await passes(entry, { safe, dir })) && passed;
  return passed;
}

run().then(
  (passed) => app.exit(passed ? 0 : 1),
  (error: unknown) => {
    console.log(String(error));
    app.exit(1);
  },
);
