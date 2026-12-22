import { beforeEach, describe, expect, it, vi } from "vitest";

const { windows, FakeWindow } = vi.hoisted(() => {
  const created: InstanceType<typeof Fake>[] = [];
  /** A BrowserWindow that records its options and size changes. */
  class Fake {
    readonly options: Record<string, unknown>;
    readonly setContentSize = vi.fn();
    readonly getContentBounds = vi.fn(() => ({ x: 0, y: 0, width: 600, height: 1024 }));
    readonly webContents = { id: 1 };

    /** @param options the window options */
    constructor(options: Record<string, unknown>) {
      this.options = options;
      created.push(this);
    }
  }
  return { windows: created, FakeWindow: Fake };
});

vi.mock("electron", () => ({ BrowserWindow: FakeWindow }));
vi.mock("./viewLayout", () => ({ getLayoutSize: () => ({ width: 600, height: 1024 }) }));

import { captureSourceOf, createOffscreenWindow } from "./offscreenWindow";

beforeEach(() => {
  windows.length = 0;
});

describe("createOffscreenWindow", () => {
  it("creates a hidden, inert window at the display size that renders offscreen", () => {
    createOffscreenWindow({ partition: "persist:x", sandbox: true });
    expect(windows[0]!.options).toEqual({
      show: false,
      frame: false,
      skipTaskbar: true,
      focusable: false,
      useContentSize: true,
      width: 600,
      height: 1024,
      backgroundColor: "#000000",
      webPreferences: { partition: "persist:x", sandbox: true, offscreen: true },
    });
  });

  it("sets the size again after creation, because Windows cuts a new window down to the screen", () => {
    const window = createOffscreenWindow({});
    expect(window).toBe(windows[0]);
    expect(windows[0]!.setContentSize).toHaveBeenCalledWith(600, 1024);
  });
});

describe("captureSourceOf", () => {
  it("captures the window's page at its content size", () => {
    const window = createOffscreenWindow({});
    const source = captureSourceOf(window);
    expect(source.webContents).toBe(windows[0]!.webContents);
    expect(source.getBounds()).toEqual({ x: 0, y: 0, width: 600, height: 1024 });
  });
});
