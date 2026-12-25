/** Helpers for the server's unit tests. Not part of the server (no entry point imports this file). */

import { randomBytes } from "node:crypto";
import { vi } from "vitest";
import { createPinRecord } from "./auth/pinHash";
import { dataLayout } from "./config/dataDir";
import { createFileSafeStorage } from "./secrets/fileSafeStorage";
import type { ServerDeps } from "./serverDeps";

/**
 * Wait until an assertion holds. For the tests that run the server on real sockets, where nothing can be advanced by
 * hand: the limit is long, so a busy machine does not fail them, and costs nothing when the assertion holds at once.
 * @param assertion the assertion, tried again until it passes
 * @returns resolves with what the assertion returned
 */
export function eventually<T>(assertion: () => T | Promise<T>): Promise<T> {
  return vi.waitFor(assertion, { timeout: 10_000, interval: 10 });
}

/**
 * The update check's part of the process for a server under test: a start-up file in memory, and no network.
 * @returns the fakes
 */
export function offlineUpdates() {
  const files = new Map<string, string>();
  return {
    startupFs: {
      readFileSync: (file) => {
        const text = files.get(file);
        if (text === undefined) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
        return text;
      },
      writeFileSync: (file, data) => void files.set(file, data),
      renameSync: (from, to) => {
        files.set(to, files.get(from) ?? "");
        files.delete(from);
      },
    },
    fetchFn: () => Promise.reject(new Error("offline")),
  } satisfies Pick<ServerDeps, "startupFs" | "fetchFn">;
}

/** The PIN of a server under test. */
export const TEST_PIN = "4711";

/**
 * The files of a data folder whose page has {@link TEST_PIN} (with a hash that costs next to nothing).
 * @param dataDir the data folder
 * @returns the key file and the PIN's record
 */
export async function pinFiles(dataDir: string): Promise<Record<string, Buffer>> {
  const { secretKeyFile, pinFile } = dataLayout(dataDir);
  const key = randomBytes(32).toString("hex");
  const safe = createFileSafeStorage({
    keyFile: secretKeyFile,
    fs: { readFile: async () => key, writeFile: async () => undefined },
    randomBytes,
    log: { warn: () => undefined },
  });
  return {
    [secretKeyFile]: Buffer.from(key),
    [pinFile]: await safe.encryptStringAsync(createPinRecord(TEST_PIN, randomBytes, 1).text),
  };
}

/**
 * Log in to a server under test.
 * @param port its port
 * @returns the cookie for the requests that follow
 */
export async function logIn(port: number): Promise<string> {
  const answer = await fetch(`http://127.0.0.1:${port}/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "login", pin: TEST_PIN }),
  });
  const cookie = answer.headers.get("set-cookie")?.split(";")[0];
  if (cookie === undefined) throw new Error(`The login failed (${answer.status}).`);
  return cookie;
}
