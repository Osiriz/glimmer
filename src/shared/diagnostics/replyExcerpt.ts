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
  // The identification: a model and firmware text, which starts with `chs_`; see `limitOf`.
  revC: 23,
  revD: 0,
  weAct: 0,
  turingUsb: 0,
  // Only the Status-Link header: the data behind it describes the device.
  beadaPanel: 20,
  // The reply to the handshake: from byte 20 on there is a serial number.
  trofeo: 16,
};

/** How the identification of a Rev C panel starts, in ASCII. */
const REV_C_START: readonly number[] = [0x63, 0x68, 0x73, 0x5f];

/**
 * How much of an answer may be shown. Some Rev C USB IDs belong to any Linux board, whose console can answer with its
 * host name: only an answer that starts like a panel is shown further than its first bytes.
 * @param protocol the protocol of the panel
 * @param bytes what the device sent
 * @returns the number of bytes
 */
function limitOf(protocol: PanelProtocol, bytes: Uint8Array): number {
  if (protocol === "revC" && !REV_C_START.every((byte, index) => bytes[index] === byte))
    return REV_C_START.length;
  return REPLY_BYTES[protocol];
}

/**
 * The start of an answer as hex.
 * @param protocol the protocol of the panel
 * @param bytes what the panel sent
 * @returns for example `02 02 02`; empty when nothing may be shown or nothing came
 */
export function replyExcerpt(protocol: PanelProtocol, bytes: Uint8Array): string {
  return Array.from(bytes.subarray(0, limitOf(protocol, bytes)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join(" ");
}
