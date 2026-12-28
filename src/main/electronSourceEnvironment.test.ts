import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PathPickRequest } from "../sourcekit/host/sourceEnvironment";

const electron = vi.hoisted(() => ({
  app: { getPath: vi.fn(() => "C:\\userData") },
  dialog: { showOpenDialog: vi.fn() },
  ipcMain: { handle: vi.fn(), on: vi.fn() },
  net: {
    fetch: vi.fn(),
    WebSocket: class {
      readonly url: string;
      constructor(url: string) {
        this.url = url;
      }
    },
  },
  safeStorage: { kind: "safeStorage" },
}));

vi.mock("electron", () => electron);

import { electronSourceEnvironment } from "./electronSourceEnvironment";

let window: { isDestroyed: () => boolean } | null;
const settings = { get: vi.fn(), update: vi.fn(), kept: vi.fn(), dropKept: vi.fn() };
const getMainWindow = vi.fn(() => window as never);

/**
 * Pick with a fresh environment.
 * @param request the pick request
 * @returns the picked path or null
 */
function pick(request: PathPickRequest): Promise<string | null> {
  return electronSourceEnvironment(getMainWindow, settings).pickPath!(request);
}

beforeEach(() => {
  vi.clearAllMocks();
  window = { isDestroyed: () => false };
});

describe("electronSourceEnvironment", () => {
  it("registers on ipcMain and encrypts with Electron's safeStorage", () => {
    const env = electronSourceEnvironment(getMainWindow, settings);
    expect(env.ipc).toBe(electron.ipcMain);
    expect(env.safeStorage).toBe(electron.safeStorage);
    expect(env.settings).toBe(settings);
  });

  it("lets a source ask this computer: only its user types the address", () => {
    expect(electronSourceEnvironment(getMainWindow, settings).allowLoopback).toBe(true);
  });

  it("stores the secrets in the app's data folder", () => {
    expect(electronSourceEnvironment(getMainWindow, settings).dataDir).toBe("C:\\userData");
    expect(electron.app.getPath).toHaveBeenCalledWith("userData");
  });

  it("fetches through Chromium's network stack and hands over the answer", async () => {
    electron.net.fetch.mockImplementation(
      async () => new Response('{"a":1}', { status: 201, headers: { x: "y" } }),
    );
    const { fetchFn } = electronSourceEnvironment(getMainWindow, settings);
    const init = { method: "GET", redirect: "error", signal: new AbortController().signal } as const;
    const answer = await fetchFn("https://x", init);
    expect(electron.net.fetch).toHaveBeenCalledWith("https://x", {
      ...init,
      cache: "no-store",
      credentials: "omit",
      signal: expect.any(AbortSignal),
    });
    expect([answer.ok, answer.status, answer.headers.get("x")]).toEqual([true, 201, "y"]);
    await expect(answer.json()).resolves.toEqual({ a: 1 });
    const bytes = await (await fetchFn("https://x", init)).arrayBuffer();
    expect(new TextDecoder().decode(bytes)).toBe('{"a":1}');
    const reader = (await fetchFn("https://x", init)).body!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('{"a":1}');
  });

  it("ends the request when its signal is aborted or its body is dropped, not before", async () => {
    electron.net.fetch.mockImplementation(async () => new Response("rest"));
    const { fetchFn } = electronSourceEnvironment(getMainWindow, settings);
    const signalOf = (call: number): AbortSignal => electron.net.fetch.mock.calls[call]![1].signal;
    const outer = new AbortController();
    await fetchFn("https://x", { signal: outer.signal });
    expect(signalOf(0).aborted).toBe(false);
    outer.abort();
    expect(signalOf(0).aborted).toBe(true);

    const answer = await fetchFn("https://x", { signal: new AbortController().signal });
    expect(signalOf(1).aborted).toBe(false);
    await answer.body!.getReader().cancel();
    expect(signalOf(1).aborted).toBe(true);
  });

  it("hands over an answer without a body", async () => {
    electron.net.fetch.mockResolvedValue(new Response(null, { status: 204 }));
    const { fetchFn } = electronSourceEnvironment(getMainWindow, settings);
    expect((await fetchFn("https://x", { signal: new AbortController().signal })).body).toBeNull();
  });

  it("opens the gateway socket through Chromium's network stack", () => {
    const socket = electronSourceEnvironment(getMainWindow, settings).openWebSocket("wss://x") as unknown as {
      url: string;
    };
    expect(socket).toBeInstanceOf(electron.net.WebSocket);
    expect(socket.url).toBe("wss://x");
  });
});

describe("pickPath", () => {
  it("opens a file dialog on the main window and returns the chosen file", async () => {
    electron.dialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: ["C:\\c.json"] });
    const filters = [{ name: "JSON", extensions: ["json"] }];
    await expect(pick({ kind: "file", title: "T", defaultPath: "C:\\d.json", filters })).resolves.toBe(
      "C:\\c.json",
    );
    expect(electron.dialog.showOpenDialog).toHaveBeenCalledWith(window, {
      title: "T",
      properties: ["openFile"],
      defaultPath: "C:\\d.json",
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
  });

  it("opens a folder dialog without a start path or filters when none are asked for", async () => {
    electron.dialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: ["C:\\pictures"] });
    await expect(pick({ kind: "folder", title: "T" })).resolves.toBe("C:\\pictures");
    expect(electron.dialog.showOpenDialog).toHaveBeenCalledWith(window, {
      title: "T",
      properties: ["openDirectory"],
    });
  });

  it.each([
    ["cancelled", { canceled: true, filePaths: ["C:\\c.json"] }],
    ["without a path", { canceled: false, filePaths: [] }],
  ])("returns null when the dialog was %s", async (_name, result) => {
    electron.dialog.showOpenDialog.mockResolvedValue(result);
    await expect(pick({ kind: "file", title: "T" })).resolves.toBeNull();
  });

  it("returns null without a usable main window, without opening a dialog", async () => {
    window = null;
    await expect(pick({ kind: "file", title: "T" })).resolves.toBeNull();
    window = { isDestroyed: () => true };
    await expect(pick({ kind: "folder", title: "T" })).resolves.toBeNull();
    expect(electron.dialog.showOpenDialog).not.toHaveBeenCalled();
  });
});
