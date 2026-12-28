import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { connectionText } from "../connection";
import { cardOfFile, ConnectionStores } from "./connections";

const textOf = (host: string): string =>
  connectionText({ address: `http://${host}/`, login: { type: "none" } });

let dataDir = "";
beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "connections-"));
});
afterEach(() => rmSync(dataDir, { recursive: true, force: true }));

/**
 * The stores of a new start of the app.
 * @param folder the data folder
 * @returns the stores
 */
function stores(folder = dataDir): ConnectionStores {
  const env = {
    dataDir: folder,
    safeStorage: {
      isAsyncEncryptionAvailable: () => Promise.resolve(true),
      encryptStringAsync: (text: string) => Promise.resolve(Buffer.from(text)),
      decryptStringAsync: (bytes: Buffer) => Promise.resolve({ result: bytes.toString() }),
    },
  };
  return new ConnectionStores(env as never, { warn: vi.fn() });
}

describe("the files of the cards", () => {
  it("belong to one card each; the first keeps the file of 0.19.0", () => {
    expect(cardOfFile("customapi-connection.bin")).toBe("main");
    expect(cardOfFile("customapi-0123abcd.bin")).toBe("0123abcd");
    for (const file of [
      "customapi-main.bin",
      "customapi-x.bin",
      "steam-key.bin",
      "customapi-0123abcd.bin.tmp",
      "old-customapi-0123abcd.bin",
    ]) {
      expect(cardOfFile(file)).toBeNull();
    }
  });
});

describe("the stored addresses", () => {
  it("are kept apart, also over a restart, and deleted one by one", async () => {
    const first = stores();
    await first.of("main").save(textOf("192.0.2.1"));
    await first.of("0123abcd").save(textOf("192.0.2.2"));
    expect(readdirSync(dataDir).toSorted()).toEqual(["customapi-0123abcd.bin", "customapi-connection.bin"]);
    const second = stores();
    expect(await second.of("main").load()).toBe(textOf("192.0.2.1"));
    expect(await second.of("0123abcd").load()).toBe(textOf("192.0.2.2"));
    await second.of("main").clear();
    expect(await second.stored()).toEqual(["0123abcd"]);
  });

  it("have one store per card, so what one part saves the other reads", () => {
    const all = stores();
    expect(all.of("main")).toBe(all.of("main"));
    expect(all.of("main")).not.toBe(all.of("0123abcd"));
  });

  it("count only when they can be used", async () => {
    writeFileSync(join(dataDir, "customapi-0123abcd.bin"), "nonsense");
    expect(await stores().stored()).toEqual([]);
  });

  it("are none without the data folder", async () => {
    expect(await stores(join(dataDir, "missing")).stored()).toEqual([]);
  });
});
