import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { ipcRenderer } = vi.hoisted(() => ({
  ipcRenderer: { on: vi.fn(), send: vi.fn() },
}));

vi.mock("electron", () => ({ ipcRenderer }));

/** The page the preload sees: its scroll position, its listeners and the frame element. */
interface FakePage {
  scrollX: number;
  scrollY: number;
  readonly listeners: Map<string, { listener: () => void; options: unknown }>;
  readonly element: { style: { width: string; height: string } } | null;
}

let fake: FakePage;

/**
 * A fresh load of the preload script on a fake page.
 * @param withElement whether the page has its frame element
 * @returns the "setupFrame:size" listener it registered
 */
async function load(withElement = true) {
  vi.resetModules();
  ipcRenderer.on.mockClear();
  fake = {
    scrollX: 0,
    scrollY: 0,
    listeners: new Map(),
    element: withElement ? { style: { width: "", height: "" } } : null,
  };
  vi.stubGlobal("window", {
    get scrollX() {
      return fake.scrollX;
    },
    get scrollY() {
      return fake.scrollY;
    },
    addEventListener: (type: string, listener: () => void, options?: unknown) =>
      fake.listeners.set(type, { listener, options }),
  });
  vi.stubGlobal("document", {
    getElementById: (id: string) => (id === "page" ? fake.element : null),
  });
  await import("./setupFramePreload");
  const onSize = ipcRenderer.on.mock.calls.find((call) => call[0] === "setupFrame:size")![1] as (
    event: unknown,
    ...args: unknown[]
  ) => void;
  return (...args: unknown[]) => onSize({}, ...args);
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("setupFramePreload", () => {
  it("makes the frame as large as the display and reports where it is scrolled to", async () => {
    const size = await load();
    size(600, 1024);
    expect(fake.element!.style).toEqual({ width: "600px", height: "1024px" });
    expect(ipcRenderer.send).toHaveBeenCalledWith("setupFrame:scroll", 0, 0);
  });

  it.each([[[0, 1024]], [[600, 16385]], [[600.5, 1024]], [["600", 1024]], [[600]]])(
    "ignores the size %j",
    async (args) => {
      const size = await load();
      size(...args);
      expect(fake.element!.style).toEqual({ width: "", height: "" });
      expect(ipcRenderer.send).not.toHaveBeenCalled();
    },
  );

  it("takes the smallest and the largest side there is", async () => {
    const size = await load();
    size(1, 16384);
    expect(fake.element!.style).toEqual({ width: "1px", height: "16384px" });
  });

  it("does nothing on a page without its frame element", async () => {
    const size = await load(false);
    size(600, 1024);
    expect(ipcRenderer.send).not.toHaveBeenCalled();
  });

  it("reports every scroll, rounded and within the bounds, and listens passively", async () => {
    await load();
    const scroll = fake.listeners.get("scroll")!;
    expect(scroll.options).toEqual({ passive: true });
    fake.scrollX = 12.6;
    fake.scrollY = 99999;
    scroll.listener();
    expect(ipcRenderer.send).toHaveBeenLastCalledWith("setupFrame:scroll", 13, 16384);
    fake.scrollX = -3;
    fake.scrollY = 40;
    scroll.listener();
    expect(ipcRenderer.send).toHaveBeenLastCalledWith("setupFrame:scroll", 0, 40);
  });

  it("reports after a resize, which can change the scroll position", async () => {
    await load();
    fake.scrollY = 7;
    fake.listeners.get("resize")!.listener();
    expect(ipcRenderer.send).toHaveBeenLastCalledWith("setupFrame:scroll", 0, 7);
  });

  it("exposes nothing to the page and sends on no other channel", async () => {
    const size = await load();
    size(600, 1024);
    fake.listeners.get("scroll")!.listener();
    expect(new Set(ipcRenderer.send.mock.calls.map((call) => call[0]))).toEqual(
      new Set(["setupFrame:scroll"]),
    );
  });
});
