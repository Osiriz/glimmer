/**
 * What a display wants its user to know (D137): close the software of the maker, and that a round panel cuts the
 * corners of a card. The texts are catalogue keys. The first note belongs to the recognised model, because that
 * software may be what keeps the display from opening; the second belongs to a connected panel.
 */

import type { DisplayFacts } from "../diagnostics/displayFacts";
import type { PanelCapabilities } from "./panelDriver";
import { corsairModelOf } from "./usb/corsairLcd";
import { textPanelOf } from "./usb/textPanels";
import { turingUsbModelOf } from "./usb/turingUsbModels";

/** The catalogue keys of the notes, in the order they are shown. */
const NOTE_KEYS = ["device.note.makerSoftware", "device.note.round"] as const;

/** One note for the user: its text as a catalogue key. */
export type DeviceNote = (typeof NOTE_KEYS)[number];

/** The flags a note is made from. */
export interface DeviceNoteFlags {
  /** Whether the maker's software must be closed. */
  readonly makerSoftware?: boolean | undefined;
  /** Whether the display is round. */
  readonly round?: boolean | undefined;
}

/**
 * The flags of the display a connection is about, whether it could be opened or not.
 * @param ids the USB IDs of that display, null without one
 * @param connected whether it is connected
 * @param capabilities what the connected panel can do
 * @returns the flags
 */
export function deviceNoteFlags(
  ids: DisplayFacts["ids"],
  connected: boolean,
  capabilities: Pick<PanelCapabilities, "round">,
): { makerSoftware: boolean; round: boolean } {
  return {
    makerSoftware:
      turingUsbModelOf(ids?.vendor, ids?.product)?.makerSoftware === true ||
      textPanelOf(ids?.vendor, ids?.product)?.makerSoftware === true ||
      // The caps sit on coolers: iCUE must be closed (D140).
      corsairModelOf(ids?.vendor, ids?.product) !== undefined,
    round: connected && capabilities.round === true,
  };
}

/**
 * The notes a display with these flags gets.
 * @param flags the flags of the display, or the part of the state report the page knows
 * @returns the notes, empty for a display without any
 */
export function deviceNotes(flags: DeviceNoteFlags): readonly DeviceNote[] {
  return NOTE_KEYS.filter((key) =>
    key === "device.note.makerSoftware" ? flags.makerSoftware === true : flags.round === true,
  );
}
