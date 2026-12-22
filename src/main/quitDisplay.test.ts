import { describe, expect, it, vi } from "vitest";
import { registerQuitDisplay } from "./quitDisplay";

/**
 * Register the channel on fakes.
 * @param hasWindow whether a main window exists
 * @returns the function under test, the fakes and a way to answer as the renderer
 */
function setup(hasWindow = true) {
  const listeners = new Map<string, (event: never, ...args: unknown[]) => void>();
  const send = vi.fn();
  const isMainRenderer = vi.fn(() => true);
  const turnOff = registerQuitDisplay({
    ipc: { on: (channel: string, listener: never) => void listeners.set(channel, listener) } as never,
    isMainRenderer,
    hasWindow: () => hasWindow,
    send,
  });
  const answer = (...args: unknown[]): void => listeners.get("app:displayReleased")!({} as never, ...args);
  return { turnOff, send, isMainRenderer, answer };
}

/**
 * Whether a promise has resolved by now.
 * @param promise the promise
 * @returns true once it is resolved
 */
async function isDone(promise: Promise<void>): Promise<boolean> {
  let done = false;
  void promise.then(() => (done = true));
  await new Promise((resolve) => setTimeout(resolve, 0));
  return done;
}

describe("registerQuitDisplay", () => {
  it("asks the renderer and waits for its answer", async () => {
    const { turnOff, send, answer } = setup();
    expect(send).not.toHaveBeenCalled();
    const waiting = turnOff();
    expect(send.mock.calls).toEqual([["system:quit"]]);
    expect(await isDone(waiting)).toBe(false);
    answer();
    expect(await isDone(waiting)).toBe(true);
  });

  it("does not wait without a window", async () => {
    const { turnOff, send } = setup(false);
    expect(await isDone(turnOff())).toBe(true);
    expect(send).not.toHaveBeenCalled();
  });

  it("ignores an answer from another sender", async () => {
    const { turnOff, isMainRenderer, answer } = setup();
    isMainRenderer.mockReturnValue(false);
    const waiting = turnOff();
    answer();
    expect(await isDone(waiting)).toBe(false);
  });

  it("ignores an answer with unexpected arguments", async () => {
    const { turnOff, answer } = setup();
    const waiting = turnOff();
    answer("unexpected");
    expect(await isDone(waiting)).toBe(false);
  });
});
