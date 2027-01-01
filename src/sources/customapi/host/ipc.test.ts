import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../shared/i18n/translate";
import { connectionText } from "../connection";
import type { Connection } from "../connection";
import type { CustomapiCard } from "../model";
import { CustomapiStatusSchema, takeOutKeptCards } from "../keptCards";
import { newerCard, numberDisplay, pathOf, valuesSetup } from "../testData";
import { memorySettings } from "./testSettings";
import { registerCustomapiIpc } from "./ipc";

type Handler = (event: unknown, ...args: unknown[]) => unknown;
const CONNECTION: Connection = {
  address: "http://192.0.2.1:8080/private",
  login: { type: "header", name: "X-API-Key", value: "token" },
};
const TEXT = connectionText(CONNECTION);
const OWN = connectionText({ address: "http://127.0.0.1/", login: { type: "none" } });
const SETUP = valuesSetup([{ label: "Power", path: pathOf("power"), display: numberDisplay("figure") }]);
const START = ["main", SETUP, 1, 2, "dark", 0] as const;

const handlers = new Map<string, Handler>();
const listeners = new Map<string, Handler>();
const log = { info: vi.fn(), notice: vi.fn(), warn: vi.fn() };
const sent: unknown[][] = [];
const cards: CustomapiCard[] = [];
const isMainRenderer = vi.fn(() => true);
const fetchFn = vi.fn();
let dataDir = "";
let settings = memorySettings();

const call = (channel: string, ...args: unknown[]): Promise<unknown> =>
  Promise.resolve().then(() => handlers.get(channel)?.({}, ...args));
/**
 * Save a card with its address.
 * @param id the card
 * @param connection the address and the login
 * @returns what became of it
 */
const save = (id: string, connection: string): Promise<unknown> => {
  const isNew = settings.get().customapiCards.every((card) => card.id !== id);
  return call("customapi:change", {
    action: "save",
    id,
    isNew,
    setup: { ...SETUP, title: `Card ${id}` },
    connection,
  });
};
const remove = (id: string): Promise<unknown> => call("customapi:change", { action: "remove", id });
const answerOf = (status: number, body: string) => ({
  ok: status === 200,
  status,
  headers: { get: () => null },
  arrayBuffer: () => Promise.resolve(new TextEncoder().encode(body).buffer),
});

/**
 * Register the channels again.
 * @param allowLoopback whether this computer may be asked
 */
function register(allowLoopback: boolean): void {
  handlers.clear();
  listeners.clear();
  registerCustomapiIpc(
    {
      isMainRenderer,
      getMainWindow: () => ({
        isDestroyed: () => false,
        webContents: { send: (...args) => sent.push(args) },
      }),
      host: {
        isTemplateContents: () => true,
        open: vi.fn(() => Promise.resolve()),
        close: vi.fn(),
        sendCard: (card: unknown) => void cards.push(card as CustomapiCard),
        capture: () => Promise.resolve(null),
      },
      pageUrl: "index.html",
      log,
    },
    {
      ipc: {
        handle: (channel: string, handler: Handler) => handlers.set(channel, handler),
        on: (channel: string, listener: Handler) => listeners.set(channel, listener),
      },
      fetchFn,
      allowLoopback,
      dataDir,
      settings,
      safeStorage: {
        isAsyncEncryptionAvailable: () => Promise.resolve(true),
        encryptStringAsync: (text: string) => Promise.resolve(Buffer.from(text)),
        decryptStringAsync: (bytes: Buffer) => Promise.resolve({ result: bytes.toString() }),
      },
    } as never,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  for (const list of [sent, cards]) list.length = 0;
  isMainRenderer.mockReturnValue(true);
  fetchFn.mockImplementation(() => Promise.resolve(answerOf(200, '{"power":42}')));
  settings = memorySettings();
  dataDir = mkdtempSync(join(tmpdir(), "customapi-"));
  register(false);
});
afterEach(() => {
  listeners.get("customapi:stop")?.({});
  rmSync(dataDir, { recursive: true, force: true });
});

describe("the stored connection", () => {
  it("is saved encrypted, reported without its content and deleted", async () => {
    expect(await call("customapi:status")).toMatchObject({ hasKey: false });
    await save("main", TEXT);
    expect(await call("customapi:status")).toEqual({
      hasKey: true,
      encryptionAvailable: true,
      stored: ["main"],
      kept: [],
    });
    expect(readdirSync(dataDir)).toEqual(["customapi-connection.bin"]);
    await remove("main");
    expect(await call("customapi:status")).toMatchObject({ hasKey: false });
  });

  it("says so when it cannot be deleted, without the path", async () => {
    // A folder in place of the file cannot be deleted like one.
    mkdirSync(join(dataDir, "customapi-connection.bin", "x"), { recursive: true });
    const outcome = await remove("main");
    expect(outcome).toMatchObject({ ok: false, error: "address", message: expect.stringMatching(/\S/) });
    expect((outcome as { message: string }).message).not.toContain(dataDir);
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it("says so when it cannot be saved, without the path", async () => {
    mkdirSync(join(dataDir, "customapi-connection.bin", "x"), { recursive: true });
    const outcome = await save("main", TEXT);
    expect(outcome).toMatchObject({ ok: false, error: "address", message: expect.stringMatching(/\S/) });
    expect((outcome as { message: string }).message).not.toContain(dataDir);
  });

  it("is not saved for an address that may not be asked", async () => {
    expect(await save("main", OWN)).toMatchObject({ ok: false, error: "address" });
    expect(await call("customapi:status")).toMatchObject({ hasKey: false });
    register(true);
    await save("main", OWN);
    expect(await call("customapi:status")).toMatchObject({ hasKey: true });
  });
});

describe("a sample", () => {
  const sample = {
    ok: true,
    host: "192.0.2.1:8080",
    format: "json",
    data: { power: 42 },
    cut: false,
    slow: [],
  };

  it("comes from the typed connection, which is not stored", async () => {
    expect(await call("customapi:sample", "main", TEXT, [])).toEqual(sample);
    expect(fetchFn.mock.calls[0]?.[0]).toBe(CONNECTION.address);
    expect(fetchFn.mock.calls[0]?.[1]).toMatchObject({
      headers: { "X-API-Key": "token" },
      redirect: "error",
    });
    expect(await call("customapi:status")).toMatchObject({ hasKey: false });
  });

  it("comes from the stored connection when none was typed", async () => {
    expect(await call("customapi:sample", "main", null, [])).toEqual({
      ok: false,
      problem: "missing",
      status: 0,
    });
    await save("main", TEXT);
    const login = { type: "header", name: "X-API-Key" };
    expect(await call("customapi:sample", "main", null, [])).toEqual({ ...sample, login });
    // The kind of the login is known without a sample as well.
    fetchFn.mockResolvedValueOnce(answerOf(503, ""));
    expect(await call("customapi:sample", "main", null, [])).toMatchObject({ ok: false, login });
  });

  it("names the expressions that take too long on it", async () => {
    fetchFn.mockResolvedValueOnce(answerOf(200, JSON.stringify({ text: `${"a".repeat(60)}!` })));
    const answer = await call("customapi:sample", "main", TEXT, ["^(a+)+$", "a"]);
    expect(answer).toMatchObject({ ok: true, slow: ["^(a+)+$"] });
  });

  it("asks no address that may not be asked, neither typed nor stored", async () => {
    const refused = { ok: false, problem: "address", status: 0 };
    expect(await call("customapi:sample", "main", OWN, [])).toEqual(refused);
    register(true);
    await save("main", OWN);
    register(false);
    expect(await call("customapi:sample", "main", null, [])).toEqual(refused);
    await expect(call("customapi:start", ...START)).rejects.toThrow();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("tells a damaged record from a refused address", async () => {
    const damaged = '{"address":"http://192.0.2.1/","login":{"type":"other"}}';
    expect(await call("customapi:sample", "main", damaged, [])).toEqual({
      ok: false,
      problem: "damaged",
      status: 0,
    });
    const [first, second] = [await save("main", damaged), await save("main", OWN)] as { message: string }[];
    expect(first!.message).toBe(t("customapi.problem.damaged"));
    expect(second!.message).toBe(t("customapi.addressRefused"));
  });

  it("is warned about in the log without the address or a value", async () => {
    fetchFn.mockResolvedValueOnce(answerOf(503, "secret"));
    await call("customapi:sample", "main", TEXT, []);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn.mock.calls[0]?.[0]).toContain("server 503");
    expect(JSON.stringify(log.warn.mock.calls)).not.toMatch(/192\.0|private|token|secret/);
  });

  it("says why there is none", async () => {
    fetchFn.mockResolvedValueOnce(answerOf(404, ""));
    expect(await call("customapi:sample", "main", TEXT, [])).toEqual({
      ok: false,
      problem: "notFound",
      status: 404,
    });
    fetchFn.mockRejectedValueOnce(Object.assign(new Error("x"), { code: "DEPTH_ZERO_SELF_SIGNED_CERT" }));
    expect(await call("customapi:sample", "main", TEXT, [])).toMatchObject({
      ok: false,
      problem: "certificate",
    });
  });

  it("does not hide an error of its own", async () => {
    fetchFn.mockResolvedValueOnce({
      ...answerOf(200, "{}"),
      headers: {
        get: (name: string) => {
          if (name === "content-type") throw new TypeError("bug");
          return null;
        },
      },
    });
    await expect(call("customapi:sample", "main", TEXT, [])).rejects.toThrow();
  });

  it("asks one after the other: another page does not end the request, nor does a failure stop the next", async () => {
    const answered = new AbortController();
    fetchFn.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          answered.signal.addEventListener("abort", () => reject(new Error("gone")));
        }),
    );
    const first = call("customapi:sample", "main", TEXT, []);
    const second = call("customapi:sample", "main", TEXT, []);
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setImmediate(resolve));
    expect(fetchFn).toHaveBeenCalledTimes(1);
    answered.abort();
    expect(await first).toMatchObject({ ok: false, problem: "network" });
    expect(await second).toEqual(sample);
  });

  it("goes on after an error of its own", async () => {
    fetchFn.mockResolvedValueOnce(null);
    const first = call("customapi:sample", "main", TEXT, []);
    const second = call("customapi:sample", "main", TEXT, []);
    await expect(first).rejects.toThrow();
    expect(await second).toEqual(sample);
  });
});

describe("the card", () => {
  it("starts with the stored connection, is recoloured and lights the badge", async () => {
    await save("main", TEXT);
    await call("customapi:start", ...START);
    await vi.waitFor(() => expect(cards).toHaveLength(1));
    expect(cards[0]).toMatchObject({
      style: { hue: 1, hue2: 2, theme: "dark" },
      roundSection: 0,
      body: { kind: "data" },
    });
    expect(sent).toContainEqual(["customapi:connected", true]);
    listeners.get("customapi:setStyle")?.({}, 9, 8, "light", 2);
    expect(cards.at(-1)).toMatchObject({ style: { hue: 9, hue2: 8, theme: "light" }, roundSection: 2 });
  });

  it("does not start without a stored connection", async () => {
    await expect(call("customapi:start", ...START)).rejects.toThrow(t("customapi.problem.missing"));
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("asks again after a refused login once a sample of the stored connection was answered", async () => {
    await save("main", TEXT);
    fetchFn.mockResolvedValueOnce(answerOf(401, ""));
    await call("customapi:start", ...START);
    await vi.waitFor(() => expect(cards.at(-1)?.body.kind).toBe("message"));
    // Nothing real is on the card.
    expect(sent).not.toContainEqual(["customapi:connected", true]);
    // A sample with other data says nothing about the stored one.
    await call("customapi:sample", "main", TEXT, []);
    await call("customapi:start", ...START);
    // A request would come with the next timer.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(cards.at(-1)?.body.kind).toBe("message");
    expect(fetchFn).toHaveBeenCalledTimes(2);
    await call("customapi:sample", "main", null, []);
    await call("customapi:start", ...START);
    await vi.waitFor(() => expect(cards.at(-1)?.body.kind).toBe("data"));
  });

  it("asks again after a refused login once the connection was saved again", async () => {
    await save("main", TEXT);
    fetchFn.mockResolvedValueOnce(answerOf(401, ""));
    await call("customapi:start", ...START);
    await vi.waitFor(() => expect(cards.at(-1)?.body.kind).toBe("message"));
    await save("main", TEXT);
    await call("customapi:start", ...START);
    await vi.waitFor(() => expect(cards.at(-1)?.body.kind).toBe("data"));
  });

  it("ends when the connection is deleted", async () => {
    await save("main", TEXT);
    await call("customapi:start", ...START);
    await vi.waitFor(() => expect(cards).toHaveLength(1));
    await remove("main");
    listeners.get("customapi:setStyle")?.({}, 9, 8, "light", 0);
    expect(cards).toHaveLength(1);
  });
});

it("the status names the cards this version cannot read, and nothing else of them", async () => {
  settings = memorySettings([], {}, takeOutKeptCards({ customapiCards: [newerCard("0000000a")] }).kept);
  register(false);
  expect(await call("customapi:status")).toMatchObject({ kept: [{ id: "0000000a", name: "Newer" }] });
  expect(CustomapiStatusSchema.parse(await call("customapi:status"))).toEqual(await call("customapi:status"));
});

describe("two cards", () => {
  const OTHER = connectionText({ address: "http://192.0.2.2/", login: { type: "none" } });

  it("ask their own address, and only the deleted one ends", async () => {
    await save("main", TEXT);
    await save("00000001", OTHER);
    expect(await call("customapi:status")).toMatchObject({
      stored: expect.arrayContaining(["main", "00000001"]),
    });
    await call("customapi:start", "00000001", SETUP, 1, 2, "dark", 1);
    await vi.waitFor(() => expect(cards).toHaveLength(1));
    expect(fetchFn.mock.calls.map(([url]) => url)).toEqual(["http://192.0.2.2/"]);
    await remove("main");
    // The card on the display goes on.
    listeners.get("customapi:setStyle")?.({}, 9, 8, "light", 0);
    expect(cards).toHaveLength(2);
    expect(await call("customapi:status")).toMatchObject({ stored: ["00000001"] });
    await expect(call("customapi:start", ...START)).rejects.toThrow();
  });
});

it("every channel authorizes its sender and refuses malformed arguments", async () => {
  await expect(call("customapi:sample", "main", "http://plain.example/")).rejects.toThrow();
  await expect(call("customapi:start", "main", { ...SETUP, cards: [] }, 1, 2, "dark")).rejects.toThrow();
  isMainRenderer.mockReturnValue(false);
  const calls: [string, ...unknown[]][] = [
    ["customapi:status"],
    ["customapi:change", { action: "remove", id: "main" }],
    ["customapi:sample", "main", TEXT],
    ["customapi:start", ...START],
  ];
  for (const [channel, ...args] of calls) await expect(call(channel, ...args)).rejects.toThrow();
  expect(fetchFn).not.toHaveBeenCalled();
});

it("logs no address, login, name or value", async () => {
  await save("main", TEXT);
  await call("customapi:sample", "main", null, []);
  await call("customapi:start", ...START);
  await vi.waitFor(() => expect(cards).toHaveLength(1));
  await remove("main");
  const lines = JSON.stringify([log.info, log.notice, log.warn].map(({ mock }) => mock.calls));
  expect(lines).not.toMatch(/192\.0|private|token|X-API|power|42/i);
});

const badge = () => sent.findLast(([channel]) => channel === "customapi:connected")?.[1];

describe("the badge", () => {
  afterEach(() => vi.useRealTimers());

  it("goes out when the values on the card are outdated", async () => {
    await save("main", TEXT);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    await call("customapi:start", ...START);
    await vi.advanceTimersByTimeAsync(0);
    expect(badge()).toBe(true);
    fetchFn.mockRejectedValue(new Error("down"));
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(cards.at(-1)?.body).toMatchObject({ kind: "data", stale: true });
    expect(badge()).toBe(false);
  });
});
