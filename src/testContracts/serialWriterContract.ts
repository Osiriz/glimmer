/** The contract of `SerialWriter`: Web Serial in the app, node-serialport on the server. */

import * as assert from "node:assert/strict";
import type { SerialWriter } from "../shared/display/panelDriver";
import { classifySerialError, FatalSerialError } from "../shared/display/serialErrors";
import type { ContractCase } from "./contract";

/** An open port with a device whose behaviour the case controls. Time is simulated. */
export interface SerialSubject {
  readonly writer: SerialWriter;
  /** Every byte the device got, in order. */
  readonly received: () => number[];
  /** The device takes no more data (flow control held). */
  readonly stall: () => void;
  /** The device is unplugged. */
  readonly unplug: () => void;
  readonly advance: (ms: number) => Promise<unknown>;
}

/** Longer than the time limit of both transports (5 s). */
const LIMIT_MS = 5001;

/**
 * What an operation rejects with.
 * @param operation the operation
 * @returns the reason; an AssertionError when it did not fail
 */
async function reasonOf(operation: Promise<void>): Promise<unknown> {
  return operation.then(
    () => assert.fail("The operation should have failed."),
    (error: unknown) => error,
  );
}

/** What the shared protocol class and the send loop rely on. */
export const SERIAL_WRITER_CONTRACT: readonly ContractCase<SerialSubject>[] = [
  {
    name: "sends the bytes in the order of the writes, and only the part a view shows",
    check: async ({ writer, received }) => {
      await writer.write(new Uint8Array([1, 2]));
      await writer.write(new Uint8Array([9, 3, 4, 9]).subarray(1, 3));
      assert.deepEqual(received(), [1, 2, 3, 4]);
    },
  },
  {
    name: "goes on after a drain",
    check: async ({ writer, received }) => {
      await writer.write(new Uint8Array([1]));
      await writer.drain?.();
      await writer.write(new Uint8Array([2]));
      await writer.drain?.();
      assert.deepEqual(received(), [1, 2]);
    },
  },
  {
    name: "gives up on a device that takes no data, as a fatal error",
    check: async ({ writer, stall, advance }) => {
      stall();
      const reason = reasonOf(writer.write(new Uint8Array([1])));
      await advance(LIMIT_MS);
      assert.ok((await reason) instanceof FatalSerialError);
    },
  },
  {
    name: "fails a write after an unplug with an error that ends the connection",
    check: async ({ writer, unplug }) => {
      unplug();
      const reason = await reasonOf(writer.write(new Uint8Array([1])));
      assert.ok(classifySerialError(reason) instanceof FatalSerialError);
    },
  },
];
