import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SendLoop } from "./sendLoop";
import { TransientWriteError, FatalSerialError } from "./serialErrors";

// Fake timers: the loop's backoff and flush polling run on virtual time, so no test waits for real.
const sleep = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** Deferred one-shot promise used to control transfer timing in tests.
 *  @returns a release function and the promise it resolves */
function deferredRelease(): { release: () => void; promise: Promise<void> } {
  const holder: { release: () => void } = { release: () => {} };
  const promise = new Promise<void>((resolve) => {
    holder.release = resolve;
  });
  return { release: () => holder.release(), promise };
}

describe("SendLoop", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("drops intermediate frames and keeps the newest (frame-dropping)", async () => {
    const sent: string[] = [];
    const first = deferredRelease();
    const second = deferredRelease();
    let gate: { release: () => void; promise: Promise<void> } = first;
    const loop = new SendLoop(async (frame) => {
      sent.push(Buffer.from(frame).toString("hex"));
      await gate.promise;
      gate = second;
    });

    for (let i = 1; i <= 5; i++) loop.submit(Uint8Array.of(i));
    expect(loop.queueDepth).toBe(1);

    first.release();
    await sleep(50);
    second.release();
    await sleep(50);
    loop.stop();

    const hexes = [...new Set(sent)];
    expect(hexes).toContain("01");
    expect(hexes).toContain("05");
    expect(hexes).not.toContain("02");
    expect(hexes).not.toContain("03");
    expect(hexes).not.toContain("04");
    expect(sent).toEqual(["01", "05"]);
  });

  it("retries transient failures after 10 ms and 20 ms and delivers the frame exactly once", async () => {
    const attemptsAt: number[] = [];
    const sent: number[] = [];
    const loop = new SendLoop(
      async (frame) => {
        attemptsAt.push(Date.now());
        if (attemptsAt.length <= 2) throw new TransientWriteError("device busy");
        sent.push(frame[0]!);
      },
      { retryBaseDelayMs: 10, maxRetries: 3 },
    );

    const start = Date.now();
    loop.submit(Uint8Array.of(42));
    await sleep(500);
    loop.stop();

    expect(attemptsAt.map((at) => at - start)).toEqual([0, 10, 30]);
    expect(sent).toEqual([42]);
  });

  it("tells about every retry, counted from 1 again after a success", async () => {
    const retries: number[] = [];
    const results = [false, false, true, false, true];
    const loop = new SendLoop(
      async () => {
        if (results.shift() === false) throw new Error("device busy");
      },
      {
        retryBaseDelayMs: 10,
        onRetry: (error, retry) => {
          expect(error).toBeInstanceOf(TransientWriteError);
          retries.push(retry);
        },
      },
    );
    loop.submit(Uint8Array.of(1));
    await sleep(100);
    loop.submit(Uint8Array.of(2));
    await sleep(100);
    expect(retries).toEqual([1, 2, 1]);
  });

  it("forgets earlier transient failures once a frame went through", async () => {
    // Every frame fails once and then goes through: never more than one failure in a row.
    let attempts = 0;
    const onFatalError = vi.fn();
    const sent: number[] = [];
    const loop = new SendLoop(
      async (frame) => {
        attempts++;
        if (attempts % 2 === 1) throw new TransientWriteError("device busy");
        sent.push(frame[0]!);
      },
      { retryBaseDelayMs: 10, maxRetries: 1, onFatalError },
    );

    for (let i = 1; i <= 4; i++) {
      loop.submit(Uint8Array.of(i));
      await sleep(50);
    }

    expect(onFatalError).not.toHaveBeenCalled();
    expect(sent).toEqual([1, 2, 3, 4]);
  });

  it("stops the loop on a fatal error and notifies the owner", async () => {
    const onFatalError = vi.fn();
    const loop = new SendLoop(
      async () => {
        throw new FatalSerialError("USB unplugged");
      },
      { onFatalError },
    );

    loop.submit(Uint8Array.of(1));
    await sleep(50);

    expect(onFatalError).toHaveBeenCalledOnce();
    expect(onFatalError.mock.calls[0]![0]).toBeInstanceOf(FatalSerialError);
    expect(loop.queueDepth).toBe(0);
    loop.submit(Uint8Array.of(2));
    expect(loop.queueDepth).toBe(0);
  });

  it("a fatal error drops a newer pending frame, so flush() cannot hang", async () => {
    const gate = deferredRelease();
    const loop = new SendLoop(
      async () => {
        await gate.promise;
        throw new FatalSerialError("USB unplugged");
      },
      { onFatalError: () => undefined },
    );
    loop.submit(Uint8Array.of(1));
    await sleep(20);
    loop.submit(Uint8Array.of(2)); // arrives while the doomed transfer runs
    const flushed = loop.flush();
    gate.release();
    await sleep(20);
    await expect(flushed).resolves.toBeUndefined();
    expect(loop.isBusy).toBe(false);
  });

  it("a retry does not overwrite a newer frame that arrived meanwhile", async () => {
    const sent: number[] = [];
    const gate = deferredRelease();
    let attempts = 0;
    const loop = new SendLoop(
      async (frame) => {
        attempts++;
        if (attempts === 1) {
          await gate.promise;
          throw new TransientWriteError("device busy");
        }
        sent.push(frame[0]!);
      },
      { retryBaseDelayMs: 5, maxRetries: 3 },
    );
    loop.submit(Uint8Array.of(1));
    await sleep(20);
    loop.submit(Uint8Array.of(2));
    gate.release();
    await sleep(100);
    loop.stop();
    expect(sent).toEqual([2]);
  });

  it("does not re-arm the failed frame when the loop was stopped meanwhile", async () => {
    const gate = deferredRelease();
    const loop = new SendLoop(
      async () => {
        await gate.promise;
        throw new TransientWriteError("device busy");
      },
      { retryBaseDelayMs: 5, maxRetries: 3 },
    );
    loop.submit(Uint8Array.of(1));
    await sleep(20);
    loop.stop();
    gate.release();
    await sleep(30);
    expect(loop.isBusy).toBe(false);
  });

  it("stops the loop after retry exhaustion", async () => {
    const onFatalError = vi.fn();
    const loop = new SendLoop(
      async () => {
        throw new TransientWriteError("always fails");
      },
      { retryBaseDelayMs: 5, maxRetries: 2, onFatalError },
    );

    loop.submit(Uint8Array.of(1));
    await sleep(150);

    expect(onFatalError).toHaveBeenCalledOnce();
    expect(loop.queueDepth).toBe(0);
  });

  it("isBusy is true from the submit until the transfer finished", async () => {
    const gate = deferredRelease();
    const loop = new SendLoop(async () => {
      await gate.promise;
    });
    expect(loop.isBusy).toBe(false);
    loop.submit(Uint8Array.of(1));
    await sleep(20);
    expect(loop.isBusy).toBe(true);
    gate.release();
    await sleep(20);
    expect(loop.isBusy).toBe(false);
  });

  it("flush resolves once no transfer is running and no frame is pending", async () => {
    const gate = deferredRelease();
    const loop = new SendLoop(async () => {
      await gate.promise;
    });

    // Nothing submitted: flush returns immediately.
    await loop.flush();

    // In-flight transfer: flush must wait until it completes.
    loop.submit(Uint8Array.of(1));
    await sleep(20); // let the pump pick up the frame and block on the gate
    const flushed = loop.flush();
    let resolved = false;
    void flushed.then(() => {
      resolved = true;
    });
    await sleep(20);
    expect(resolved).toBe(false);

    gate.release();
    await sleep(20);
    await flushed;
    expect(resolved).toBe(true);

    loop.stop();
  });

  it("flush waits for a pending frame that has not started transferring", async () => {
    const gate = deferredRelease();
    const loop = new SendLoop(async () => {
      await gate.promise;
    });

    loop.submit(Uint8Array.of(1));
    const flushed = loop.flush();

    gate.release();
    await sleep(20);
    await flushed;
    expect(loop.queueDepth).toBe(0);

    loop.stop();
  });
});

describe("SendLoop retry limits and backoff", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("tries once plus maxRetries times, then gives up", async () => {
    let attempts = 0;
    const onFatalError = vi.fn();
    const loop = new SendLoop(
      async () => {
        attempts++;
        throw new TransientWriteError("always fails");
      },
      { retryBaseDelayMs: 5, maxRetries: 2, onFatalError },
    );
    loop.submit(Uint8Array.of(1));
    await sleep(500);
    expect(attempts).toBe(3);
    expect(onFatalError).toHaveBeenCalledOnce();
  });

  it("defaults to three retries with a doubling delay that starts at one second", async () => {
    let attempts = 0;
    const onFatalError = vi.fn();
    const loop = new SendLoop(
      async () => {
        attempts++;
        throw new TransientWriteError("always fails");
      },
      { onFatalError },
    );
    loop.submit(Uint8Array.of(1));
    await sleep(999);
    expect(attempts).toBe(1);
    await sleep(1); // 1 s
    expect(attempts).toBe(2);
    await sleep(1999);
    expect(attempts).toBe(2);
    await sleep(1); // 3 s
    expect(attempts).toBe(3);
    await sleep(3999);
    expect(attempts).toBe(3);
    await sleep(1); // 7 s
    expect(attempts).toBe(4);
    expect(onFatalError).toHaveBeenCalledOnce();
  });

  it("stays stopped after giving up and accepts no further frame", async () => {
    let attempts = 0;
    const onFatalError = vi.fn();
    const loop = new SendLoop(
      async () => {
        attempts++;
        throw new FatalSerialError("USB unplugged");
      },
      { onFatalError },
    );
    loop.submit(Uint8Array.of(1));
    await sleep(20);
    loop.submit(Uint8Array.of(2));
    await sleep(20);
    expect(attempts).toBe(1);
    expect(onFatalError).toHaveBeenCalledOnce();
    expect(loop.isBusy).toBe(false);
  });

  it("gives up quietly when nobody listens for the fatal error", async () => {
    vi.useRealTimers();
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      const loop = new SendLoop(async () => {
        throw new FatalSerialError("USB unplugged");
      });
      loop.submit(Uint8Array.of(1));
      await new Promise<void>((resolve) => setImmediate(resolve));
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(unhandled).not.toHaveBeenCalled();
      expect(loop.isBusy).toBe(false);
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });
});
