import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CalendarStore, ORPHAN_AGE_MS, STORE_MAX_FILES } from "./store";

let dataDir: string;
const log = { warn: vi.fn<(message: string) => void>() };
// Stands for the encryption of the system: the plain text must not be found in the file.
const safeStorage = {
  isAsyncEncryptionAvailable: vi.fn(() => Promise.resolve(true)),
  encryptStringAsync: (plain: string) => Promise.resolve(Buffer.from(Buffer.from(plain).toString("base64"))),
  decryptStringAsync: (encrypted: Buffer) =>
    Promise.resolve({ result: Buffer.from(encrypted.toString(), "base64").toString() }),
};
const ADDRESS = "https://example.org/private-KEY/basic.ics";
const files = async (): Promise<string[]> => (await fs.readdir(dataDir)).toSorted();
const store = (): CalendarStore => new CalendarStore({ dataDir, safeStorage }, log);

beforeEach(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "glimmer-calendar-"));
  vi.clearAllMocks();
});
afterEach(() => fs.rm(dataDir, { recursive: true, force: true }));

async function added(content = ADDRESS, kind: "url" | "file" = "url"): Promise<string> {
  const id = await store().add({ kind, content });
  if (id === null) throw new Error("not stored");
  return id;
}

describe("CalendarStore", () => {
  it("knows nothing in a file whose text only contains a stored calendar", async () => {
    const id = "c".repeat(32);
    await fs.writeFile(
      path.join(dataDir, `calendar-${id}.bin`),
      await safeStorage.encryptStringAsync("rubbish file:BEGIN"),
    );
    await expect(store().load(id)).resolves.toBeNull();
  });

  it("deletes an unused calendar from the age on at which it is an orphan", async () => {
    await added();
    const [name = ""] = await files();
    await fs.utimes(path.join(dataDir, name), 1000, 1000);
    await store().prune([], 1_000_000 + ORPHAN_AGE_MS - 1);
    expect(await files()).toEqual([name]);
    await store().prune([], 1_000_000 + ORPHAN_AGE_MS);
    expect(await files()).toEqual([]);
  });

  it("gives back an address and a text, and never writes them in plain text", async () => {
    const text = "BEGIN:VCALENDAR\r\nSUMMARY:a: b\r\nEND:VCALENDAR";
    const url = await added();
    const file = await added(text, "file");
    expect(url).toMatch(/^[0-9a-f]{32}$/);
    expect(file).not.toBe(url);
    await expect(store().load(url)).resolves.toEqual({ kind: "url", content: ADDRESS });
    await expect(store().load(file)).resolves.toEqual({ kind: "file", content: text });
    const plain = await added("http://192.0.2.1/a.ics");
    await expect(store().load(plain)).resolves.toEqual({ kind: "url", content: "http://192.0.2.1/a.ics" });
    for (const name of await files()) {
      expect(await fs.readFile(path.join(dataDir, name), "utf8")).not.toMatch(/KEY|VCALENDAR/);
    }
  });

  it("knows no calendar that was never stored or was removed", async () => {
    const id = await added();
    await store().remove(id);
    await expect(store().load(id)).resolves.toBeNull();
    await expect(store().load("0".repeat(32))).resolves.toBeNull();
    expect(await files()).toEqual([]);
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("reports a file that cannot be read without its name", async () => {
    const id = await added();
    await fs.writeFile(path.join(dataDir, `calendar-${id}.bin`), Buffer.from("rubbish"));
    const reader = store();
    await expect(reader.load(id)).resolves.toBeNull();
    await expect(reader.load(id)).resolves.toBeNull();
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn.mock.calls[0]?.[0]).not.toContain(id);
  });

  it("reports the same failure again after the file was readable", async () => {
    const id = await added();
    const file = path.join(dataDir, `calendar-${id}.bin`);
    const good = await fs.readFile(file);
    const reader = store();
    for (const content of [Buffer.from("rubbish"), good, Buffer.from("rubbish")]) {
      await fs.writeFile(file, content);
      await reader.load(id);
    }
    expect(log.warn).toHaveBeenCalledTimes(2);
  });

  it("stores nothing without encryption", async () => {
    safeStorage.isAsyncEncryptionAvailable.mockResolvedValueOnce(false);
    await expect(store().add({ kind: "url", content: ADDRESS })).rejects.toThrow();
    expect(await files()).toEqual([]);
  });

  it("is full at some point; other files do not count", async () => {
    await fs.writeFile(path.join(dataDir, "steam-key.bin"), "x");
    for (let index = 0; index < STORE_MAX_FILES; index += 1) {
      await fs.writeFile(path.join(dataDir, `calendar-${String(index).padStart(32, "0")}.bin`), "x");
    }
    await expect(store().add({ kind: "url", content: ADDRESS })).resolves.toBeNull();
    await store().remove("0".repeat(32));
    await expect(store().add({ kind: "url", content: ADDRESS })).resolves.not.toBeNull();
  });
});

describe("makeRoom", () => {
  it("deletes unused calendars only when the store is full", async () => {
    const listed = await added();
    const later = Date.now() + ORPHAN_AGE_MS + 60_000;
    for (let index = 0; index < STORE_MAX_FILES - 2; index += 1) {
      await fs.writeFile(path.join(dataDir, `calendar-${String(index).padStart(32, "0")}.bin`), "x");
    }
    await store().makeRoom([listed], later);
    expect(await files()).toHaveLength(STORE_MAX_FILES - 1);
    await added();
    await store().makeRoom([listed], later);
    expect(await files()).toEqual([`calendar-${listed}.bin`]);
  });
});

describe("prune", () => {
  it("deletes only old calendars that are in no list", async () => {
    const listed = await added();
    const orphan = await added();
    const others = [
      "settings.json",
      "calendar-list.bin",
      `calendar-${"0".repeat(31)}.bin`,
      `old-calendar-${"0".repeat(32)}.bin`,
      `calendar-${"0".repeat(32)}.bin.bak`,
    ];
    for (const name of others) await fs.writeFile(path.join(dataDir, name), "x");
    // What a crash while writing leaves behind, also of a calendar in the list.
    await fs.writeFile(path.join(dataDir, `calendar-${listed}.bin.tmp`), "x");

    await store().prune([listed], Date.now());
    expect(await files()).toHaveLength(3 + others.length);

    await store().prune([listed], Date.now() + ORPHAN_AGE_MS + 60_000);
    expect(await files()).toEqual([`calendar-${listed}.bin`, ...others].toSorted());
    await expect(store().load(orphan)).resolves.toBeNull();
  });

  it("reports a failure instead of throwing, without the path", async () => {
    await new CalendarStore({ dataDir: path.join(dataDir, "gone"), safeStorage }, log).prune([], 0);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn.mock.calls[0]?.[0]).toContain("ENOENT");
    expect(log.warn.mock.calls[0]?.[0]).not.toContain(dataDir);
  });
});
