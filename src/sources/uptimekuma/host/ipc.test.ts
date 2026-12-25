import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UptimekumaCard } from "../model";
import { registerUptimekumaIpc } from "./ipc";

type Handler = (event: unknown, ...args: unknown[]) => unknown;
const URL = "http://192.168.1.10:3001/status/private-slug";
const style = [1, 2, "dark"] as const;

const handlers = new Map<string, Handler>();
const listeners = new Map<string, Handler>();
const log = { info: vi.fn(), notice: vi.fn(), warn: vi.fn() };
const sent: unknown[][] = [];
const cards: UptimekumaCard[] = [];
const isMainRenderer = vi.fn(() => true);
const fetchFn = vi.fn();
const host = {
  isTemplateContents: () => true,
  open: vi.fn(() => Promise.resolve()),
  close: vi.fn(),
  sendCard: (card: unknown) => void cards.push(card as UptimekumaCard),
  capture: () => Promise.resolve(null),
};

const call = (channel: string, ...args: unknown[]): Promise<unknown> =>
  Promise.resolve().then(() => handlers.get(channel)?.({}, ...args));
const body = () => {
  const time = new Date().toISOString().replace("T", " ").replace("Z", "");
  return {
    publicGroupList: [{ monitorList: [{ id: 1, name: "NAS" }] }],
    heartbeatList: { 1: [{ status: 1, time, ping: 3 }] },
  };
};

beforeEach(() => {
  vi.clearAllMocks();
  for (const list of [sent, cards]) list.length = 0;
  handlers.clear();
  listeners.clear();
  isMainRenderer.mockReturnValue(true);
  fetchFn.mockImplementation(() =>
    Promise.resolve({
      ok: true,
      status: 200,
      headers: { get: () => null },
      arrayBuffer: () => Promise.resolve(new TextEncoder().encode(JSON.stringify(body())).buffer),
    }),
  );
  registerUptimekumaIpc(
    {
      isMainRenderer,
      getMainWindow: () => ({
        isDestroyed: () => false,
        webContents: { send: (...args) => sent.push(args) },
      }),
      host,
      templateIndex: "index.html",
      log,
    },
    {
      ipc: {
        handle: (channel: string, handler: Handler) => handlers.set(channel, handler),
        on: (channel: string, listener: Handler) => listeners.set(channel, listener),
      },
      fetchFn,
    } as never,
  );
});
afterEach(() => {
  listeners.get("uptimekuma:stop")?.({});
});

describe("registerUptimekumaIpc", () => {
  it("starts with the server and the page of the address, and recolours the card", async () => {
    await call("uptimekuma:start", ` ${URL}/?x=1 `, ...style);
    await vi.waitFor(() => expect(cards).toHaveLength(1));
    expect(fetchFn.mock.calls.map(([url]) => String(url)).toSorted()).toEqual([
      "http://192.168.1.10:3001/api/status-page/heartbeat/private-slug",
      "http://192.168.1.10:3001/api/status-page/private-slug",
    ]);
    expect(cards[0]).toMatchObject({ style: { hue: 1, hue2: 2, theme: "dark" }, body: { kind: "status" } });
    expect(sent).toContainEqual(["uptimekuma:connected", true]);
    listeners.get("uptimekuma:setStyle")?.({}, 9, 8, "light");
    expect(cards[1]?.style).toEqual({ hue: 9, hue2: 8, theme: "light" });
  });

  it("is not connected while it only has a message", async () => {
    fetchFn.mockRejectedValue(new Error(URL));
    await call("uptimekuma:start", URL, ...style);
    await vi.waitFor(() => expect(cards).toHaveLength(1));
    expect(sent).toEqual([["uptimekuma:connected", false]]);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(String(log.warn.mock.calls[0]?.[0])).not.toMatch(/192|private/);
  });

  it("is not connected while the card is outdated", async () => {
    vi.useFakeTimers();
    try {
      await call("uptimekuma:start", URL, ...style);
      await vi.advanceTimersByTimeAsync(0);
      fetchFn.mockRejectedValue(new Error("down"));
      await vi.advanceTimersByTimeAsync(120_000);
      expect(cards[1]?.body).toMatchObject({ kind: "status", stale: true });
      expect(sent.at(-1)).toEqual(["uptimekuma:connected", false]);
      listeners.get("uptimekuma:stop")?.({});
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ["ftp://kuma.example/status/home"],
    ["http://a:b@kuma.example"],
    ["kuma.example/dashboard"],
    [""],
  ])("refuses the address %j, and says so", async (url) => {
    await expect(call("uptimekuma:start", url, ...style)).rejects.toThrow(/[a-z]/i);
    expect(host.open).not.toHaveBeenCalled();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it.each([
    [[]],
    [[5, ...style]],
    [["x".repeat(2049), ...style]],
    [[URL, 256, 2, "dark"]],
    [[URL, 1, 2, "neon"]],
    [[URL, ...style, "x"]],
  ])("refuses malformed arguments (%#)", async (args) => {
    await expect(call("uptimekuma:start", ...args)).rejects.toThrow();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("answers nobody but its own window", async () => {
    isMainRenderer.mockReturnValue(false);
    await expect(call("uptimekuma:start", URL, ...style)).rejects.toThrow();
    expect(host.open).not.toHaveBeenCalled();
  });
});
