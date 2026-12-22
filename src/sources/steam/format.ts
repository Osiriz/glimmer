/**
 * Dependency-free helpers of the Steam card (persona states, number
 * formatting). Kept apart from model.ts so the template page can use them
 * without bundling the zod schemas.
 */

/** Up to this many friends fit in a single column; more switch the list to two columns. */
export const FRIENDS_SINGLE_COLUMN_MAX = 4;

/**
 * True for every persona state except offline (0): online, busy, away,
 * snooze, looking to trade/play.
 * @param state the Steam persona state
 * @returns whether the user counts as online
 */
export function isOnline(state: number): boolean {
  return state > 0;
}

const STATE_LABELS: Readonly<Record<number, string>> = {
  0: "Offline",
  1: "Online",
  2: "Busy",
  3: "Away",
  4: "Snooze",
  5: "Looking to trade",
  6: "Looking to play",
};

/**
 * Label of a persona state.
 * @param state the Steam persona state
 * @returns the label ("Unknown" for states Steam may add later)
 */
export function personaStateLabel(state: number): string {
  return STATE_LABELS[state] ?? "Unknown";
}

/**
 * Format a playtime for the card: one decimal below 100 h, whole hours above,
 * US number formatting (2,748 h).
 * @param minutes the playtime in minutes
 * @returns the formatted text including the unit
 */
export function formatHours(minutes: number): string {
  const hours = minutes / 60;
  const text =
    hours < 100
      ? hours.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 1 })
      : Math.round(hours).toLocaleString("en-US");
  return `${text} h`;
}
