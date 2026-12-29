/**
 * The start of an answer of a panel for a log line. The log goes into a public report, so each protocol has its own limit:
 * only the bytes its driver reads, none of which can hold a serial number.
 */

import type { PanelProtocol } from "../display/panelModels";

/** The most bytes of an answer that are shown; 0 for a protocol whose answer is not read. */
const REPLY_BYTES: Readonly<Record<PanelProtocol, number>> = {
  // The answer to HELLO: one byte six times.
  revA: 6,
  // The answer to HELLO: the command, "HELLO", the variant.
  revB: 10,
  // The identification: a model and firmware text.
  revC: 23,
  revD: 0,
  weAct: 0,
  turingUsb: 0,
  // Only the Status-Link header: the data behind it describes the device.
  beadaPanel: 20,
};

/**
 * The start of an answer as hex.
 * @param protocol the protocol of the panel
 * @param bytes what the panel sent
 * @returns for example `02 02 02`; empty when nothing may be shown or nothing came
 */
export function replyExcerpt(protocol: PanelProtocol, bytes: Uint8Array): string {
  return Array.from(bytes.subarray(0, REPLY_BYTES[protocol]), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join(" ");
}
