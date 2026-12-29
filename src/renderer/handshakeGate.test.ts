import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllGlobals());

/**
 * The gate of a page that was just loaded.
 * @returns the module's gate
 */
async function loadPage() {
  vi.resetModules();
  return (await import("./handshakeGate")).handshakeGate;
}

/** @returns the storage of a new session */
function session() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

describe("the handshake memory of the app", () => {
  it("survives a reload of the page, and is empty with a new session", async () => {
    vi.stubGlobal("sessionStorage", session());
    (await loadPage()).failed("a");
    expect((await loadPage()).isBlocked("a")).toBe(true);
    vi.stubGlobal("sessionStorage", session());
    expect((await loadPage()).isBlocked("a")).toBe(false);
  });
});
