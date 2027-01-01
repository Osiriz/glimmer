import { beforeEach, describe, expect, it, vi } from "vitest";

const { exposed, ipcRenderer } = vi.hoisted(() => ({
  exposed: new Map<string, unknown>(),
  ipcRenderer: { on: vi.fn(), send: vi.fn() },
}));

vi.mock("electron", () => ({
  contextBridge: { exposeInMainWorld: (name: string, api: unknown) => exposed.set(name, api) },
  ipcRenderer,
}));

interface TemplateBridge {
  onCard(callback: (card: unknown) => void): void;
  rendered(): void;
  onRound(callback: (round: boolean) => void): void;
}

/**
 * A fresh load of the preload script.
 * @returns the bridge it exposes and the "template:card" listener it registered
 */
async function load() {
  vi.resetModules();
  exposed.clear();
  ipcRenderer.on.mockClear();
  await import("./templatePreload");
  const onCard = ipcRenderer.on.mock.calls.find((call) => call[0] === "template:card")![1] as (
    event: unknown,
    card: unknown,
  ) => void;
  return {
    bridge: exposed.get("templateBridge") as TemplateBridge,
    deliver: (card: unknown) => onCard({}, card),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("templatePreload", () => {
  it("exposes exactly one bridge to the page", async () => {
    await load();
    expect([...exposed.keys()]).toEqual(["templateBridge"]);
  });

  it("tells the page whether the display is round, at once and on every change", async () => {
    const { bridge } = await load();
    const told = ipcRenderer.on.mock.calls.find((call) => call[0] === "template:round")![1] as (
      event: unknown,
      value: unknown,
    ) => void;
    told({}, true);
    const handler = vi.fn();
    bridge.onRound(handler);
    told({}, "yes");
    told({}, true);
    expect(handler.mock.calls).toEqual([[true], [false], [true]]);
  });

  it("takes the display for one with corners until it is told", async () => {
    const { bridge } = await load();
    const handler = vi.fn();
    bridge.onRound(handler);
    expect(handler).toHaveBeenCalledWith(false);
  });

  it("passes every card to the registered handler", async () => {
    const { bridge, deliver } = await load();
    const handler = vi.fn();
    bridge.onCard(handler);
    deliver({ kind: "a" });
    deliver({ kind: "b" });
    expect(handler.mock.calls).toEqual([[{ kind: "a" }], [{ kind: "b" }]]);
  });

  it("replays the latest card to a handler that registers late", async () => {
    const { bridge, deliver } = await load();
    deliver({ kind: "a" });
    deliver({ kind: "b" });
    const handler = vi.fn();
    bridge.onCard(handler);
    expect(handler.mock.calls).toEqual([[{ kind: "b" }]]);
  });

  it("calls a handler that registers before any card only for cards that follow", async () => {
    const { bridge } = await load();
    const handler = vi.fn();
    bridge.onCard(handler);
    expect(handler).not.toHaveBeenCalled();
  });

  it("keeps the cards when no handler is registered yet", async () => {
    const { deliver } = await load();
    expect(() => deliver({ kind: "a" })).not.toThrow();
  });

  it("reports a painted card to the main process, and nothing else", async () => {
    const { bridge, deliver } = await load();
    deliver({ kind: "a" });
    bridge.rendered();
    expect(ipcRenderer.send).toHaveBeenCalledWith("template:rendered");
    expect(Object.keys(bridge).toSorted()).toEqual(["onCard", "onRound", "rendered"]);
  });

  it("does not report a page that has no card yet: an empty card would reach the display", async () => {
    const { bridge } = await load();
    bridge.rendered();
    expect(ipcRenderer.send).not.toHaveBeenCalled();
  });
});
