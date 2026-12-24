/** A serial port for the driver tests: it keeps what is written and can answer like a panel. */

import type { SerialWriter } from "../shared/display/panelDriver";

/** A port that records and answers. */
export class FakePort implements SerialWriter {
  /** Every write, in its order. */
  readonly writes: Uint8Array[] = [];
  /** How many writes were followed by a drain before the next one. */
  drains = 0;
  private readonly listeners = new Set<(data: Uint8Array) => void>();
  private readonly answer: ((data: Uint8Array) => Uint8Array | null) | undefined;

  /** @param answer what the panel sends after a write; null for nothing */
  constructor(answer?: (data: Uint8Array) => Uint8Array | null) {
    this.answer = answer;
  }

  /** @returns how many listen to the panel */
  get listening(): number {
    return this.listeners.size;
  }

  async write(data: Uint8Array): Promise<void> {
    this.writes.push(data.slice());
    const reply = this.answer?.(data);
    if (reply) this.say(reply);
  }

  async drain(): Promise<void> {
    this.drains++;
  }

  listen(onData: (data: Uint8Array) => void): () => void {
    this.listeners.add(onData);
    return () => void this.listeners.delete(onData);
  }

  /**
   * Let the panel send something.
   * @param data what it sends
   */
  say(data: Uint8Array): void {
    for (const listener of this.listeners) listener(data);
  }

  /** @returns everything written since the last call, joined */
  take(): Uint8Array {
    return Uint8Array.from(Buffer.concat(this.writes.splice(0)));
  }
}
