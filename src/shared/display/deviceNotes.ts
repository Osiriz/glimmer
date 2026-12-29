/**
 * What a display wants its user to know once it is connected (decisions 3 and 4 of the display plan): close the
 * software of the maker, and that a round panel cuts the corners of a card. The texts are catalogue keys, the flags
 * come with the abilities of the connected panel, or from the state report of the server for its page.
 */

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
 * The notes a display with these flags gets.
 * @param flags the flags of the connected panel, or the part of the state report the page knows
 * @returns the notes, empty for a display without any
 */
export function deviceNotes(flags: DeviceNoteFlags): readonly DeviceNote[] {
  return NOTE_KEYS.filter((key) =>
    key === "device.note.makerSoftware" ? flags.makerSoftware === true : flags.round === true,
  );
}
