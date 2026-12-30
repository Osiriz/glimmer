import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { exposed, ipcRenderer, listeners } = vi.hoisted(() => ({
  exposed: new Map<string, Record<string, (...args: unknown[]) => unknown>>(),
  ipcRenderer: {
    invoke: vi.fn(() => Promise.resolve("reply")),
    send: vi.fn(),
    on: vi.fn(),
    sendSync: vi.fn(() => ({ preference: "de", language: "de", systemLanguage: "en" })),
  },
  listeners: new Map<string, (event: unknown, ...args: unknown[]) => void>(),
}));

vi.mock("electron", () => ({
  contextBridge: {
    exposeInMainWorld: (name: string, api: Record<string, (...args: unknown[]) => unknown>) =>
      exposed.set(name, api),
  },
  ipcRenderer,
}));

import { IpcArgsSchemas } from "./shared/ipc";

/** Everything the preload used on ipcRenderer while it was loaded, for the channel contract. */
const channelsUsed = new Set<string>();
/** What the preload asked synchronously while it was loaded (the mocks are reset between tests). */
const syncAsked: unknown[][] = [];

beforeAll(async () => {
  ipcRenderer.on.mockImplementation((channel: string, listener: never) => {
    channelsUsed.add(channel);
    listeners.set(channel, listener);
  });
  await import("./preload");
  syncAsked.push(...ipcRenderer.sendSync.mock.calls);
});

beforeEach(() => {
  ipcRenderer.invoke.mockClear();
  ipcRenderer.send.mockClear();
});

/**
 * A bridge by name.
 * @param name the global the preload exposes
 * @returns the bridge object
 */
function bridge(name: string) {
  return exposed.get(name)!;
}

describe("the exposed bridges", () => {
  it("exposes the expected globals and no others", () => {
    expect([...exposed.keys()].toSorted()).toEqual(
      [
        "appInfo",
        "appLanguage",
        "updates",
        "gallery",
        "logger",
        "settings",
        "startup",
        "system",
        "tray",
        "cardSources",
        "websiteCapture",
        "viewLayout",
      ].toSorted(),
    );
  });
});

it("bundles no package: the preload hands unchecked answers on, and the renderer validates them", async () => {
  const { metafile } = await build({
    entryPoints: [fileURLToPath(new URL("preload.ts", import.meta.url))],
    bundle: true,
    write: false,
    metafile: true,
    platform: "node",
    external: ["electron"],
    logLevel: "silent",
  });
  expect(Object.keys(metafile.inputs).filter((file) => file.includes("node_modules"))).toEqual([]);
});

describe("the language bridge", () => {
  it("asks the main process once, synchronously, before the page draws", () => {
    expect(syncAsked).toEqual([["app:getLanguage"]]);
    expect(bridge("appLanguage")["state"]).toEqual({
      preference: "de",
      language: "de",
      systemLanguage: "en",
    });
  });

  it("sends a new choice to the main process", async () => {
    await (bridge("appLanguage")["set"] as (preference: string) => Promise<void>)("en");
    expect(ipcRenderer.invoke).toHaveBeenCalledWith("app:setLanguage", "en");
  });
});

describe("request/response calls", () => {
  const cases: Array<[string, string, unknown[], string, unknown[]]> = [
    ["cardSources", "invoke", ["steam:start", "id"], "steam:start", ["id"]],
    ["cardSources", "invoke", ["lhm:status"], "lhm:status", []],
    ["websiteCapture", "load", ["https://x", 0, 800], "website:load", ["https://x", 0, 800]],
    ["websiteCapture", "capture", [], "website:capture", []],
    ["websiteCapture", "setup", ["https://x", 0, 300], "website:setup", ["https://x", 0, 300]],
    ["gallery", "pickFolder", [], "gallery:pickFolder", []],
    ["gallery", "useFolder", ["C:\\p"], "gallery:useFolder", ["C:\\p"]],
    ["gallery", "readImage", ["C:\\p\\a.png"], "gallery:readImage", ["C:\\p\\a.png"]],
    ["settings", "load", [], "settings:load", []],
    ["settings", "save", [{ brightness: 20 }], "settings:save", [{ brightness: 20 }]],
    ["appInfo", "isPackaged", [], "app:isPackaged", []],
    ["appInfo", "getVersion", [], "app:getVersion", []],
    ["appInfo", "getRendering", [], "app:getRendering", []],
    ["appInfo", "setSoftwareRendering", [true], "app:setSoftwareRendering", [true]],
    ["appInfo", "restart", [], "app:restart", []],
    ["updates", "status", [], "update:status", []],
    ["updates", "setAutomatic", [false], "update:setAutomatic", [false]],
    ["updates", "check", [], "update:check", []],
    ["updates", "openRelease", [], "update:openRelease", []],
    ["system", "getAccentColor", [], "app:getAccentColor", []],
    [
      "appInfo",
      "copyReport",
      [{ mode: "clock", connected: true }],
      "app:copyReport",
      [{ mode: "clock", connected: true }],
    ],
    [
      "appInfo",
      "openIssue",
      [{ mode: "clock", connected: true }],
      "app:openIssue",
      [{ mode: "clock", connected: true }],
    ],
    [
      "appInfo",
      "openExternal",
      ["https://steamcommunity.com/dev/apikey"],
      "app:openExternal",
      ["https://steamcommunity.com/dev/apikey"],
    ],
  ];

  it.each(cases)("%s.%s invokes %s", async (name, method, args, channel, sent) => {
    await expect(bridge(name)[method]!(...args)).resolves.toBe("reply");
    expect(ipcRenderer.invoke).toHaveBeenCalledWith(channel, ...sent);
    channelsUsed.add(channel);
  });
});

describe("one-way messages", () => {
  const cases: Array<[string, string, unknown[], string, unknown[]]> = [
    ["cardSources", "send", ["rss:setPageSeconds", 100], "rss:setPageSeconds", [100]],
    ["websiteCapture", "clear", [], "website:clear", []],
    ["viewLayout", "setLayoutSize", [600, 1024, true], "view:setLayoutSize", [600, 1024, true]],
    ["viewLayout", "fitWindow", [1470], "view:fitWindow", [1470]],
    ["startup", "reportReady", [], "app:settings-ready", []],
    ["system", "displayReleased", [], "app:displayReleased", []],
    ["tray", "reportModes", [["test"], "test", []], "tray:modes", [["test"], "test", []]],
    ["logger", "append", ["warn", "hi"], "log:append", ["warn", "hi"]],
  ];

  it.each(cases)("%s.%s sends %s", (name, method, args, channel, sent) => {
    bridge(name)[method]!(...args);
    expect(ipcRenderer.send).toHaveBeenCalledWith(channel, ...sent);
    channelsUsed.add(channel);
  });
});

describe("events from the main process", () => {
  it("forwards an event of a card source with its values and without the event object", () => {
    const callback = vi.fn();
    bridge("cardSources")["on"]!("pihole:connected", callback);
    listeners.get("pihole:connected")!({ sender: "secret" }, true);
    expect(callback.mock.calls).toEqual([[true]]);
  });

  it.each(["website:load", "app:restart", "log:append", "", ":start", "constructor:start"])(
    "refuses %j on the bridge of the card sources when it is no channel of one",
    (channel) => {
      const { invoke, send, on } = bridge("cardSources") as Record<string, (...args: unknown[]) => unknown>;
      expect(() => invoke!(channel)).toThrow("Not a channel");
      expect(() => send!(channel)).toThrow("Not a channel");
      expect(() => on!(channel, vi.fn())).toThrow("Not a channel");
      expect(ipcRenderer.invoke).not.toHaveBeenCalled();
      expect(ipcRenderer.send).not.toHaveBeenCalled();
    },
  );

  it("forwards the mode picked in the tray menu unchanged", () => {
    const callback = vi.fn();
    bridge("tray")["onSelectMode"]!(callback);
    listeners.get("tray:selectMode")!({}, "gallery");
    expect(callback).toHaveBeenCalledWith("gallery");
  });

  it.each([
    ["onSuspend", "system:suspend"],
    ["onResume", "system:resume"],
    ["onQuit", "system:quit"],
    ["onDisplayChanged", "display:changed"],
  ])("system.%s forwards %s without arguments", (method, channel) => {
    const callback = vi.fn();
    bridge("system")[method]!(callback);
    listeners.get(channel)!({}, "ignored");
    expect(callback).toHaveBeenCalledWith();
  });

  it("updates.onAvailable forwards update:available without arguments", () => {
    const callback = vi.fn();
    bridge("updates")["onAvailable"]!(callback);
    listeners.get("update:available")!({}, "ignored");
    expect(callback).toHaveBeenCalledWith();
  });

  it("system.onAccentColorChanged passes the colour on unchanged (the renderer validates it)", () => {
    const callback = vi.fn();
    bridge("system")["onAccentColorChanged"]!(callback);
    listeners.get("system:accentColor")!({}, "0078D4FF");
    listeners.get("system:accentColor")!({}, null);
    expect(callback.mock.calls).toEqual([["0078D4FF"], [null]]);
  });

  it.each([
    [true, true],
    [false, false],
    ["true", false],
    [undefined, false],
  ])("system.onVisibilityChanged passes %j on as %j (only a real true counts)", (sent, received) => {
    const callback = vi.fn();
    bridge("system")["onVisibilityChanged"]!(callback);
    listeners.get("system:visibility")!({}, sent);
    expect(callback).toHaveBeenCalledWith(received);
  });
});

describe("the channel contract", () => {
  it("only uses channels the main process validates", () => {
    // Channels the renderer sends or invokes must have an argument schema; the rest are
    // main-to-renderer events ("<source>:rendered", "<source>:connected", "tray:selectMode", ...).
    const outgoing = [...channelsUsed].filter(
      (channel) =>
        !/:(rendered|connected)$/.test(channel) &&
        channel !== "update:available" &&
        !/^(system:|display:|tray:selectMode)/.test(channel),
    );
    expect(outgoing.length).toBeGreaterThan(20);
    for (const channel of outgoing) expect(IpcArgsSchemas).toHaveProperty([channel]);
  });
});
