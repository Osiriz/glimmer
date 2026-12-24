/** Helpers for the server's unit tests. Not part of the server (no entry point imports this file). */

import { vi } from "vitest";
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
