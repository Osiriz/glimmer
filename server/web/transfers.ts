/**
 * The last transfers as the page knows them: the list of the state, and every transfer the server tells about after it.
 * Their times are the server's, whose clock may differ from the one of the browser.
 */

import * as z from "zod";
import {
  MAX_TRANSFERS,
  type TransferRecord,
  type TransferStart,
} from "../../src/shared/display/transferHistory";
import { type PageState, TransferSchema } from "./state";

const AreaSchema = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });

/** The regions of a transfer that starts. */
const StartSchema = z.object({
  areas: z.array(AreaSchema).max(4096),
  frame: z.object({ w: z.number(), h: z.number() }),
});

/**
 * Read the data of an event.
 * @param schema what it has to look like
 * @param data the text of the event
 * @returns the value, null when the page cannot read it
 */
function parse<T>(schema: z.ZodType<T>, data: string): T | null {
  try {
    return schema.parse(JSON.parse(data));
  } catch {
    return null;
  }
}

/**
 * The regions of a `regions` event.
 * @param data the text of the event
 * @returns the regions, null when the page cannot read them
 */
export function parseTransferStart(data: string): TransferStart | null {
  return parse(StartSchema, data);
}

/** The last transfers on the page. */
export class PageTransfers {
  private records: readonly TransferRecord[] = [];
  /** How far the clock of the server is ahead of the one of the browser, in milliseconds. */
  private ahead = 0;
  private readonly clock: () => number;

  /** @param clock the time of the browser (`Date.now`) */
  constructor(clock: () => number) {
    this.clock = clock;
  }

  /** @returns the time of the server */
  now(): number {
    return this.clock() + this.ahead;
  }

  /** @returns the transfers, oldest first */
  list(): readonly TransferRecord[] {
    return this.records;
  }

  /**
   * Take over the transfers of a state. One that arrived while the state was on its way stays.
   * @param state the state
   */
  takeState(state: Pick<PageState, "transfers" | "now">): void {
    this.ahead = state.now - this.clock();
    const later = this.records.filter((record) => record.at > state.now);
    this.records = [...state.transfers, ...later].slice(-MAX_TRANSFERS);
  }

  /**
   * Add the transfer of a `transfer` event.
   * @param data the text of the event
   * @returns whether it could be read
   */
  add(data: string): boolean {
    const record = parse(TransferSchema, data);
    if (record === null) return false;
    this.records = [...this.records, record].slice(-MAX_TRANSFERS);
    return true;
  }
}
