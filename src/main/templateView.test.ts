import { beforeEach, describe, expect, it, vi } from "vitest";

const electron = vi.hoisted(() => {
  const state = {
    loadURL: vi.fn<(path: string) => Promise<void>>(),
    created: 0,
    send: vi.fn(),
    handlers: new Map<string, () => void>(),
  };
  /** An offscreen BrowserWindow that records what the host does with it. */
  class FakeWindow {
    readonly options: Record<string, unknown>;
    readonly webContents = {
      setWindowOpenHandler: vi.fn(),
      on: (event: string, handler: () => void) => {
        state.handlers.set(event, handler);
      },
      send: (channel: string, card: unknown) => state.send(channel, card),
      loadURL: (path: string) => state.loadURL(path),
      isDestroyed: () => false,
      invalidate: vi.fn(),
    };
    /** @param options the BrowserWindow options */
    constructor(options: Record<string, unknown>) {
      this.options = options;
      state.created++;
      views.push(this);
    }
    isDestroyed = () => false;
    setContentSize = vi.fn();
    destroy = vi.fn();
  }
  const views: FakeWindow[] = [];
  const session = {
    setPermissionCheckHandler: vi.fn(),
    setPermissionRequestHandler: vi.fn(),
    setDevicePermissionHandler: vi.fn(),
    webRequest: { onBeforeRequest: vi.fn() },
  };
  return { state, FakeWindow, session, views };
});

vi.mock("electron", () => ({
  ipcMain: { on: vi.fn() },
  BrowserWindow: electron.FakeWindow,
  session: { fromPartition: () => electron.session },
}));

import { TemplateHost } from "./templateView";
import { setLayoutRound } from "./viewLayout";

// Accepts only { kind: "ok", n: number } and strips everything else (like a Zod object schema).
const fakeSchema = {
  safeParse: (value: unknown) =>
    typeof value === "object" &&
    value !== null &&
    (value as { kind?: unknown }).kind === "ok" &&
    typeof (value as { n?: unknown }).n === "number"
      ? { success: true, data: { kind: "ok", n: (value as { n: number }).n } }
      : { success: false, error: { issues: [{ code: "invalid_type", path: [typeof value] }] } },
};

function makeHost(log?: (message: string) => void): TemplateHost {
  return new TemplateHost({
    preloadPath: "preload.js",
    pageUrl: "index.html",
    cardSchema: fakeSchema,
    ...(log ? { log } : {}),
  });
}

describe("TemplateHost.open", () => {
  beforeEach(() => {
    electron.state.created = 0;
    electron.state.loadURL = vi.fn();
  });

  it("drops the view when the template fails to load so the next open() retries", async () => {
    electron.state.loadURL.mockRejectedValueOnce(new Error("ERR_FILE_NOT_FOUND"));
    electron.state.loadURL.mockResolvedValueOnce(undefined);
    const host = makeHost();
    await expect(host.open()).rejects.toThrow("ERR_FILE_NOT_FOUND");
    await host.open();
    expect(electron.state.created).toBe(2);
  });

  it("keeps the view after a successful load", async () => {
    electron.state.loadURL.mockResolvedValue(undefined);
    const host = makeHost();
    await host.open();
    await host.open();
    expect(electron.state.created).toBe(1);
  });
});

async function openedHost(log?: (message: string) => void): Promise<TemplateHost> {
  const host = makeHost(log);
  await host.open();
  electron.state.handlers.get("did-finish-load")?.(); // the page is ready
  return host;
}

describe("TemplateHost.sendCard", () => {
  beforeEach(() => {
    electron.state.created = 0;
    electron.state.loadURL = vi.fn().mockResolvedValue(undefined);
    electron.state.send = vi.fn();
    electron.state.handlers.clear();
  });

  it("sends a card that matches the schema, without the keys the schema does not know", async () => {
    const host = await openedHost();
    host.sendCard({ kind: "ok", n: 1, extra: "<script>" });
    expect(electron.state.send).toHaveBeenCalledWith("template:card", { kind: "ok", n: 1 });
  });

  it("drops a card that does not match, keeps the previous one and reports it", async () => {
    const log = vi.fn();
    const host = await openedHost(log);
    host.sendCard({ kind: "ok", n: 1 });
    electron.state.send.mockClear();
    host.sendCard({ kind: "ok", n: "not a number" });
    host.sendCard("not even an object");
    expect(electron.state.send).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(2);
    // A reload of the page replays the last valid card, not the rejected one.
    electron.state.handlers.get("did-finish-load")?.();
    expect(electron.state.send).toHaveBeenCalledWith("template:card", { kind: "ok", n: 1 });
  });

  it("reports a repeated rejection once, and again after a good card, with the place in the schema", async () => {
    const log = vi.fn();
    const host = await openedHost(log);
    expect(host.sendCard("bad")).toBe(false);
    host.sendCard("bad");
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("at string (invalid_type)"));
    expect(host.sendCard({ kind: "ok", n: 1 })).toBe(true);
    host.sendCard("bad");
    expect(log).toHaveBeenCalledTimes(2);
  });

  it("drops an invalid card without a log sink as well", async () => {
    const host = await openedHost();
    host.sendCard(null);
    expect(electron.state.send).not.toHaveBeenCalled();
  });
});

describe("TemplateHost details", () => {
  beforeEach(() => {
    electron.state.created = 0;
    electron.state.loadURL = vi.fn().mockResolvedValue(undefined);
    electron.state.send = vi.fn();
    electron.state.handlers.clear();
    electron.views.length = 0;
  });

  it("blocks every network scheme of the template partition, ftp included", () => {
    makeHost();
    const filter = electron.session.webRequest.onBeforeRequest.mock.calls.at(-1)?.[0] as { urls: string[] };
    expect(filter.urls).toEqual(["http://*/*", "https://*/*", "ws://*/*", "wss://*/*", "ftp://*/*"]);
  });

  it("gives the window a black background", async () => {
    await makeHost().open();
    expect(electron.views[0]!.options).toMatchObject({ backgroundColor: "#000000" });
  });

  it("reports a rejected card with a message", async () => {
    const log = vi.fn();
    const host = await openedHost(log);
    host.sendCard(null);
    expect(typeof log.mock.calls[0]?.[0]).toBe("string");
    expect(log.mock.calls[0]?.[0]).not.toBe("");
  });

  it("repaints the open view and leaves a destroyed one alone", async () => {
    const host = await openedHost();
    host.invalidate();
    const contents = electron.views[0]!.webContents;
    expect(contents.invalidate).toHaveBeenCalledTimes(1);
    contents.isDestroyed = () => true;
    host.invalidate();
    expect(contents.invalidate).toHaveBeenCalledTimes(1);
  });

  it("does not fail to repaint without a view", () => {
    expect(() => makeHost().invalidate()).not.toThrow();
  });
});

describe("TemplateHost and a round display", () => {
  beforeEach(() => {
    electron.state.loadURL = vi.fn().mockResolvedValue(undefined);
    electron.state.send = vi.fn();
    electron.state.handlers.clear();
    setLayoutRound(false);
  });

  it("tells the page about the shape only once it is loaded and while it is open", async () => {
    const host = makeHost();
    setLayoutRound(true);
    setLayoutRound(false);
    await host.open();
    // The hosts of the tests before listen too: only this window's page is watched.
    const send = vi.fn();
    electron.views.at(-1)!.webContents.send = send;
    setLayoutRound(true);
    expect(send).not.toHaveBeenCalled();
    electron.state.handlers.get("did-finish-load")?.();
    expect(send).toHaveBeenLastCalledWith("template:round", true);
    setLayoutRound(false);
    expect(send).toHaveBeenLastCalledWith("template:round", false);
    host.close();
    send.mockClear();
    setLayoutRound(true);
    expect(send).not.toHaveBeenCalled();
  });

  it("survives an error of the page without a log sink", async () => {
    await openedHost();
    const report = electron.state.handlers.get("console-message") as unknown as (details: object) => void;
    expect(() => report({ level: "error", lineNumber: 1, sourceId: "card.js" })).not.toThrow();
  });
});
