import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CalendarAddedSchema } from "../model";
import type { CalendarCard } from "../model";
import { registerCalendarIpc } from "./ipc";
import { STORE_MAX_FILES } from "./store";

type Handler = (event: unknown, ...args: unknown[]) => unknown;
const ADDRESS = "https://example.org/private-KEY/basic.ics";
const style = [1, 2, "dark"] as const;

let dataDir: string;
const handlers = new Map<string, Handler>();
const listeners = new Map<string, Handler>();
const log = { info: vi.fn(), notice: vi.fn(), warn: vi.fn<(message: string) => void>() };
const sent: unknown[][] = [];
const cards: CalendarCard[] = [];
const host = {
  isTemplateContents: () => true,
  open: vi.fn(() => Promise.resolve()),
  close: vi.fn(),
  sendCard: (card: unknown) => void cards.push(card as CalendarCard),
  capture: () => Promise.resolve(null),
};
const isMainRenderer = vi.fn(() => true);
const encryption = vi.fn(() => Promise.resolve(true));
const fetchFn = vi.fn();

// An event that runs now, whenever the test does.
const TEXT = [
  "BEGIN:VCALENDAR",
  "X-WR-CALNAME:Bins",
  "BEGIN:VEVENT",
  "UID:1",
  "SUMMARY:Paper",
  "DTSTART;VALUE=DATE:20200101",
  "RRULE:FREQ=DAILY",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

function call(channel: string, ...args: unknown[]): Promise<unknown> {
  return Promise.resolve().then(() => handlers.get(channel)?.({}, ...args));
}
async function imported(text = TEXT, listed: string[] = []) {
  const answer = CalendarAddedSchema.parse(await call("calendar:import", "bins.ics", text, listed));
  if (!answer.ok) throw new Error(answer.reason);
  return answer.entry;
}

beforeEach(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "glimmer-calendar-ipc-"));
  vi.clearAllMocks();
  for (const list of [sent, cards]) list.length = 0;
  handlers.clear();
  listeners.clear();
  fetchFn.mockImplementation(() =>
    Promise.resolve({
      ok: true,
      status: 200,
      headers: { get: () => null },
      arrayBuffer: () => Promise.resolve(new TextEncoder().encode(TEXT).buffer),
    }),
  );
  registerCalendarIpc(
    {
      isMainRenderer,
      getMainWindow: () => ({
        isDestroyed: () => false,
        webContents: { send: (...args) => sent.push(args) },
      }),
      host,
      pageUrl: path.join(dataDir, "index.html"),
      log,
    },
    {
      ipc: {
        handle: (channel: string, handler: Handler) => handlers.set(channel, handler),
        on: (channel: string, listener: Handler) => listeners.set(channel, listener),
      },
      fetchFn,
      openWebSocket: () => {
        throw new Error("not used");
      },
      safeStorage: {
        isAsyncEncryptionAvailable: encryption,
        encryptStringAsync: (plain: string) => Promise.resolve(Buffer.from(plain)),
        decryptStringAsync: (encrypted: Buffer) => Promise.resolve({ result: encrypted.toString() }),
      },
      dataDir,
    } as never,
  );
});
afterEach(async () => {
  listeners.get("calendar:stop")?.({});
  await fs.rm(dataDir, { recursive: true, force: true });
});

describe("registerCalendarIpc", () => {
  it("answers nobody but its own window", async () => {
    isMainRenderer.mockReturnValue(false);
    const id = "a".repeat(32);
    for (const [channel, ...args] of [
      ["calendar:add", ADDRESS, []],
      ["calendar:import", "a.ics", TEXT, []],
      ["calendar:remove", id],
      ["calendar:start", [{ id, kind: "url", name: "A" }], ...style],
    ] as const) {
      await expect(call(channel, ...args)).rejects.toThrow();
    }
    expect(fetchFn).not.toHaveBeenCalled();
    expect(await fs.readdir(dataDir)).toEqual([]);
    isMainRenderer.mockReturnValue(true);
  });

  it.each([
    ["calendar:add", [42, []]],
    ["calendar:add", [ADDRESS, ["../x"]]],
    ["calendar:add", ["x".repeat(3000), []]],
    ["calendar:import", ["a.ics", "x".repeat(2 * 1024 * 1024 + 1), []]],
    ["calendar:remove", ["../../secret"]],
    ["calendar:start", [[], ...style]],
  ])("%s refuses malformed arguments (%#)", async (channel, args) => {
    await expect(call(channel, ...args)).rejects.toThrow();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("adds an address, shows its events and never hands the address out", async () => {
    const added = CalendarAddedSchema.parse(await call("calendar:add", ADDRESS, []));
    if (!added.ok) throw new Error(added.reason);
    expect(added.entry).toMatchObject({ kind: "url", name: "Bins" });
    await call("calendar:start", [added.entry], ...style);
    await vi.waitFor(() => expect(cards).toHaveLength(1));
    expect(cards[0]?.body).toMatchObject({ kind: "agenda", events: expect.any(Array) as unknown });
    expect(cards[0]?.style).toEqual({ hue: 1, hue2: 2, theme: "dark" });
    expect(sent).toContainEqual(["calendar:connected", true]);
    listeners.get("calendar:setStyle")?.({}, 9, 8, "light");
    expect(cards[1]?.style).toEqual({ hue: 9, hue2: 8, theme: "light" });
    expect(JSON.stringify([added, cards, sent, log.warn.mock.calls])).not.toContain("KEY");
  });

  it("is not connected while it only has a message", async () => {
    const entry = await imported("BEGIN:VCALENDAR\r\nEND:VCALENDAR");
    await call("calendar:start", [entry], ...style);
    await vi.waitFor(() => expect(cards).toHaveLength(1));
    expect(sent).toEqual([["calendar:connected", false]]);
  });

  it("logs a refused calendar without its address", async () => {
    fetchFn.mockRejectedValue(new Error(ADDRESS));
    await expect(call("calendar:add", ADDRESS, [])).resolves.toEqual({ ok: false, reason: "unreachable" });
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn.mock.calls[0]?.[0]).not.toMatch(/KEY|example/);
  });

  it("is not connected while a calendar may be out of date", async () => {
    const entry = await imported();
    await call("calendar:start", [entry, { ...entry, id: "0".repeat(32) }], ...style);
    await vi.waitFor(() => expect(cards).toHaveLength(1));
    expect(cards[0]?.body).toMatchObject({ kind: "agenda", stale: true });
    expect(sent).toEqual([["calendar:connected", false]]);
  });

  it("shows times in the time zone of the host", async () => {
    const options = new Intl.DateTimeFormat().resolvedOptions();
    const zone = vi
      .spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions")
      .mockReturnValue({ ...options, timeZone: "Asia/Tokyo" });
    try {
      const entry = await imported(TEXT.replace("DTSTART;VALUE=DATE:20200101", "DTSTART:20200101T000000Z"));
      await call("calendar:start", [entry], ...style);
      await vi.waitFor(() => expect(cards).toHaveLength(1));
      expect(cards[0]?.body).toMatchObject({
        events: expect.arrayContaining([expect.objectContaining({ startTime: "09:00" })]) as unknown,
      });
    } finally {
      zone.mockRestore();
    }
  });

  it("stores one calendar after the other", async () => {
    let release!: (available: boolean) => void;
    encryption.mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    const both = [imported(), imported()];
    await vi.waitFor(() => expect(encryption).toHaveBeenCalled());
    // Long enough for the second one to arrive there if it did not wait.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(encryption).toHaveBeenCalledTimes(1);
    release(true);
    await expect(Promise.all(both)).resolves.toHaveLength(2);
  });

  it("takes a removed calendar off the running card", async () => {
    const first = await imported();
    const second = await imported(TEXT.replace("Paper", "Glass"));
    await call("calendar:start", [first, second], ...style);
    await vi.waitFor(() => expect(cards).toHaveLength(1));
    await call("calendar:remove", first.id);
    const body = cards.at(-1)?.body;
    expect(body).toMatchObject({ calendars: 1 });
    expect(JSON.stringify(body)).toContain("Glass");
    expect(JSON.stringify(body)).not.toContain("Paper");
  });

  it("removes the stored calendar", async () => {
    const entry = await imported();
    expect(await fs.readdir(dataDir)).toHaveLength(1);
    await call("calendar:remove", entry.id);
    expect(await fs.readdir(dataDir)).toEqual([]);
  });

  it("words a failure of the store without a path, and goes on after it", async () => {
    encryption.mockResolvedValueOnce(false);
    const unsaved = await call("calendar:import", "a.ics", TEXT, []).catch((error: unknown) => String(error));
    // It has no code, but a text of its own.
    expect(unsaved).toMatch(/^Error: .+/);
    expect(unsaved).not.toContain("unknown");
    // A folder in place of the file cannot be deleted like one.
    const id = "a".repeat(32);
    await fs.mkdir(path.join(dataDir, `calendar-${id}.bin`));
    const failed = await call("calendar:remove", id).catch((error: unknown) => String(error));
    expect(failed).toMatch(/[A-Z_]{4,}/);
    expect(failed).not.toContain(dataDir);
    expect(log.warn.mock.calls.join()).not.toContain(dataDir);
    await expect(imported()).resolves.toMatchObject({ kind: "file" });
  });

  it("gives the code of a store that cannot be read, and keeps the error as the cause", async () => {
    await fs.rm(dataDir, { recursive: true });
    const failed = await call("calendar:import", "a.ics", TEXT, []).catch((error: unknown) => error);
    expect(failed).toMatchObject({
      message: expect.stringContaining("ENOENT") as unknown,
      cause: { code: "ENOENT" },
    });
  });

  it("adds again once unused calendars filled the store", async () => {
    for (let index = 0; index < STORE_MAX_FILES; index += 1) {
      const orphan = path.join(dataDir, `calendar-${String(index).padStart(32, "0")}.bin`);
      await fs.writeFile(orphan, "file:x");
      await fs.utimes(orphan, 1, 1);
    }
    await expect(imported()).resolves.toMatchObject({ kind: "file" });
    expect(await fs.readdir(dataDir)).toHaveLength(1);
  });

  it("keeps the newest list when an older start ends later", async () => {
    const first = await imported();
    const second = await imported(TEXT.replace("Paper", "Glass"));
    let opened!: () => void;
    host.open.mockReturnValueOnce(
      new Promise((resolve) => {
        opened = resolve;
      }),
    );
    const older = call("calendar:start", [first, second], ...style);
    await call("calendar:start", [second], ...style);
    opened();
    await older;
    await vi.waitFor(() => expect(cards).not.toHaveLength(0));
    expect(cards.map(({ body }) => body)).toEqual([expect.objectContaining({ calendars: 1 })]);
  });

  it("deletes stored calendars that are in no list when it starts", async () => {
    const entry = await imported();
    const orphan = path.join(dataDir, `calendar-${"0".repeat(32)}.bin`);
    await fs.writeFile(orphan, "file:x");
    // Both are old enough to be deleted: only the list decides.
    for (const file of await fs.readdir(dataDir)) await fs.utimes(path.join(dataDir, file), 1, 1);
    await call("calendar:start", [entry], ...style);
    await vi.waitFor(async () => expect(await fs.readdir(dataDir)).toEqual([`calendar-${entry.id}.bin`]));
  });
});
