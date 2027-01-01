import { beforeEach, describe, expect, it, vi } from "vitest";

const { listeners } = vi.hoisted(() => ({
  listeners: new Map<string, (event: unknown, ...args: unknown[]) => void>(),
}));

vi.mock("electron", () => ({
  ipcMain: {
    on: (channel: string, listener: (event: unknown, ...args: unknown[]) => void) => {
      listeners.set(channel, listener);
    },
  },
}));

import { TURING_3_5_SIZE } from "../shared/display/panelDriver";
import {
  getLayoutRound,
  getLayoutSize,
  onLayoutRoundChange,
  onLayoutSizeChange,
  registerViewLayoutIpc,
  setLayoutSize,
} from "./viewLayout";

const event = { sender: {}, senderFrame: null };
const changes = vi.fn();
onLayoutSizeChange(changes);

beforeEach(() => {
  setLayoutSize(TURING_3_5_SIZE);
  listeners.clear();
  changes.mockClear();
});

describe("the layout size", () => {
  it("is the default display until another size is announced", () => {
    expect(getLayoutSize()).toEqual(TURING_3_5_SIZE);
  });

  it("tells every listener about a new size", () => {
    const second = vi.fn();
    onLayoutSizeChange(second);
    setLayoutSize({ width: 600, height: 1024 });
    expect(getLayoutSize()).toEqual({ width: 600, height: 1024 });
    expect(changes).toHaveBeenCalledWith({ width: 600, height: 1024 });
    expect(second).toHaveBeenCalledWith({ width: 600, height: 1024 });
  });

  it("tells nobody when the size did not change (it is announced with every preview update)", () => {
    setLayoutSize({ width: 320, height: 480 });
    expect(changes).not.toHaveBeenCalled();
  });

  it("counts a turn as a change, and a change of one side only as well", () => {
    setLayoutSize({ width: 480, height: 320 });
    setLayoutSize({ width: 480, height: 800 });
    expect(changes).toHaveBeenCalledTimes(2);
  });
});

/**
 * Register the channel with a fixed sender check.
 * @param isMain what the sender check answers
 * @returns the listener of the channel
 */
function register(isMain: boolean): (event: unknown, ...args: unknown[]) => void {
  registerViewLayoutIpc(() => isMain);
  return listeners.get("view:setLayoutSize")!;
}

describe("registerViewLayoutIpc", () => {
  it("tells when the display gets round or gets its corners back, also at the same size", () => {
    const shape = vi.fn();
    onLayoutRoundChange(shape);
    const listener = register(true);
    listener(event, 480, 480, true);
    listener(event, 480, 480, true);
    listener(event, 480, 480, false);
    expect(shape.mock.calls).toEqual([[true], [false]]);
    expect(getLayoutRound()).toBe(false);
  });

  it("takes the size the main renderer announces", () => {
    register(true)(event, 480, 800, false);
    expect(getLayoutSize()).toEqual({ width: 480, height: 800 });
  });

  it("ignores another sender", () => {
    register(false)(event, 480, 800, false);
    expect(getLayoutSize()).toEqual(TURING_3_5_SIZE);
  });

  it("ignores a size of the wrong shape or beyond the largest panel", () => {
    const listener = register(true);
    listener(event, "480", 800);
    listener(event, 0, 800);
    listener(event, 480);
    listener(event, 480, 100_000);
    expect(getLayoutSize()).toEqual(TURING_3_5_SIZE);
    expect(changes).not.toHaveBeenCalled();
  });
});

it("counts a change of the width alone", () => {
  setLayoutSize({ width: 480, height: 480 });
  expect(changes).toHaveBeenCalledWith({ width: 480, height: 480 });
});
