import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PanelTransactions } from "./panelTransactions";

/**
 * Ask a panel that sends something while the request is written, and once more while the answer is awaited.
 * @param first what it sends first
 * @param second what it sends then
 * @returns what the reader of the answer was given, call by call
 */
async function readsOf(first: Uint8Array, second: Uint8Array) {
  const reads: { received: Uint8Array; timeUp: boolean }[] = [];
  let send: ((data: Uint8Array) => void) | undefined;
  const transactions = new PanelTransactions({
    write: async () => send?.(first),
    listen: (onData) => {
      send = onData;
      return () => undefined;
    },
  });
  const answer = transactions.ask({
    data: new Uint8Array([1]),
    parse: (received, timeUp) => {
      reads.push({ received, timeUp });
      return null;
    },
    attempts: 1,
    waitMs: 100,
  });
  await vi.advanceTimersByTimeAsync(50);
  send?.(second);
  await vi.advanceTimersByTimeAsync(50);
  expect(await answer).toBeNull();
  return reads;
}

describe("PanelTransactions.ask", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("says that nothing more will come only once the time is up", async () => {
    const reads = await readsOf(new Uint8Array([7]), new Uint8Array([8]));
    expect(reads.map(({ timeUp }) => timeUp)).toEqual([false, false, false, true]);
    expect(reads.at(-1)?.received).toEqual(new Uint8Array([7, 8]));
  });

  it("keeps only the end of what a device sends that never stops", async () => {
    const reads = await readsOf(new Uint8Array(5000).fill(7), new Uint8Array([8, 9]));
    const last = reads.at(-1)!.received;
    expect(last).toHaveLength(4096);
    expect([...last.subarray(-3)]).toEqual([7, 8, 9]);
  });
});
