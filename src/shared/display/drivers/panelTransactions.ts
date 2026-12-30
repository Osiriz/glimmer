/**
 * The order on the wire, shared by all drivers: every command and every picture is one transaction, they run strictly one
 * after another, and in drain mode every write is transmitted before the next one starts (D26).
 */

import type { SerialWriter } from "../panelDriver";

/** The line rate the pause after a small command is taken from. */
const BAUD_RATE = 115200;

/** How much of what a panel sends is kept: more than any answer. A device that is no display may send without end. */
const INBOX_BYTES = 4096;

/** A question to the panel. */
export interface PanelRequest<T> {
  readonly data: Uint8Array;
  /** Reads the answer from everything received so far; null while it is not complete. `timeUp`: nothing more will come. */
  readonly parse: (received: Uint8Array, timeUp: boolean) => T | null;
  /** How often it is asked: a panel that has just been opened may miss the first request. */
  readonly attempts: number;
  /** How long each attempt waits for the answer. */
  readonly waitMs: number;
  /** Gets everything that came when no answer was found in it. */
  readonly unanswered?: (received: Uint8Array) => void;
}

/** Collects what a panel sends until somebody finds what they wait for in it. */
class Inbox<T> {
  received: Uint8Array = new Uint8Array(0);
  private wake: (() => void) | null = null;
  private readonly parse: PanelRequest<T>["parse"];

  constructor(parse: PanelRequest<T>["parse"]) {
    this.parse = parse;
  }

  /** @param data the bytes that came in */
  add(data: Uint8Array): void {
    const joined = new Uint8Array(this.received.length + data.length);
    joined.set(this.received);
    joined.set(data, this.received.length);
    this.received = joined.slice(-INBOX_BYTES);
    if (this.parse(this.received, false) !== null) this.wake?.();
  }

  /**
   * Wait for the answer; it may have come already, while the request was still being drained.
   * @param ms the longest wait
   * @returns the answer, null when it did not come in time
   */
  async wait(ms: number): Promise<T | null> {
    const early = this.parse(this.received, false);
    if (early !== null) return early;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      this.wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
    this.wake = null;
    return this.parse(this.received, true);
  }
}

/** The queue of one connection. */
export class PanelTransactions {
  private readonly port: SerialWriter;
  private queue: Promise<unknown> = Promise.resolve();
  private drain: (() => Promise<void>) | null = null;

  /** @param port the open connection */
  constructor(port: SerialWriter) {
    this.port = port;
  }

  /** @returns whether every write is drained */
  get draining(): boolean {
    return this.drain !== null;
  }

  /**
   * Drain mode: wait until every write has been transmitted before the next one, like the blocking writes of the Python
   * original, so each write becomes its own USB transfer.
   * @param on whether writes are drained
   */
  setDrain(on: boolean): void {
    if (!on) {
      this.drain = null;
      return;
    }
    const { port } = this;
    const { drain } = port;
    if (!drain) throw new Error("The serial transport cannot drain.");
    this.drain = () => drain.call(port);
  }

  /**
   * Run an operation once all earlier ones have ended; a failed one does not stop the later ones.
   * @param operation what to do
   * @returns its result
   */
  run<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation);
    this.queue = result.catch(() => undefined);
    return result;
  }

  /**
   * Write inside a transaction.
   * @param data the bytes
   * @param reportId the HID report's ID, where the display numbers its reports
   */
  async write(data: Uint8Array, reportId?: number): Promise<void> {
    await this.port.write(data, reportId);
    if (this.drain) await this.drain();
  }

  /**
   * Write a large block in pieces, each a write of its own.
   * @param data the bytes
   * @param chunkBytes the size of a piece
   */
  async writeChunks(data: Uint8Array, chunkBytes: number): Promise<void> {
    for (let i = 0; i < data.length; i += chunkBytes) {
      await this.write(data.subarray(i, Math.min(i + chunkBytes, data.length)));
    }
  }

  /**
   * Send a small command as a transaction of its own and wait its line time: cheap panels drop commands that follow
   * each other at once.
   * @param data the command
   * @param before what changes with it, when its turn has come
   * @returns resolves once it is sent
   */
  command(data: Uint8Array, before?: () => void): Promise<void> {
    return this.run(async () => {
      before?.();
      await this.write(data);
      await pause((data.byteLength * 10 * 1000) / BAUD_RATE);
    });
  }

  /**
   * Ask the panel something, inside a transaction.
   * @param request the question and how its answer is read
   * @returns the answer, null when the panel did not give one or cannot be heard
   */
  async ask<T>(request: PanelRequest<T>): Promise<T | null> {
    const inbox = new Inbox(request.parse);
    const stopListening = this.port.listen?.((data) => inbox.add(data));
    if (!stopListening) return null;
    try {
      for (let attempt = 0; attempt < request.attempts; attempt++) {
        await this.write(request.data);
        const answer = await inbox.wait(request.waitMs);
        if (answer !== null) return answer;
      }
      request.unanswered?.(inbox.received);
      return null;
    } finally {
      stopListening();
    }
  }

  /**
   * Write inside a transaction and give the panel time for an answer nobody looks at.
   * @param data the bytes
   * @param answerBytes the length of the answer
   * @param waitMs the longest wait for it
   * @param chunkBytes the size of one write
   */
  async writeAndRead(
    data: Uint8Array,
    answerBytes: number,
    waitMs: number,
    chunkBytes: number,
  ): Promise<void> {
    const inbox = new Inbox((received) => (received.length >= answerBytes ? true : null));
    const stopListening = this.port.listen?.((received) => inbox.add(received));
    try {
      await this.writeChunks(data, chunkBytes);
      if (stopListening) await inbox.wait(waitMs);
    } finally {
      stopListening?.();
    }
  }
}

/**
 * Wait.
 * @param ms how long
 * @returns resolves after the wait
 */
export function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
