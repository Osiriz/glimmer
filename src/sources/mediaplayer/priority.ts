/**
 * Pure logic of the Media Player priority: while media plays, the display shows the Media Player
 * card whatever else is selected, and goes back when the playback ended. No DOM, no timers.
 *
 * The rules (the renderer glue is options/priority.ts):
 *  - The card is taken over once per playback, when it starts (an edge, not a level). A source
 *    the user picks by hand during the playback stays; the next playback takes over again.
 *  - What was shown before is remembered and comes back when the playback ended, but only while
 *    the Media Player card is still the one on the display (a hand-picked source is never replaced).
 *  - Nothing changes while no display is connected or while the settings dialog is open.
 */

import type { ScreenModeSetting } from "../../shared/settings";

/** What the priority remembers between two steps. */
export interface PriorityState {
  /** The Media Player card was already taken over (or was already shown) for the running playback. */
  readonly handled: boolean;
  /** The mode that was shown before the takeover; null when nothing has to be restored. */
  readonly resume: ScreenModeSetting | null;
}

/** The state before anything played. */
export const PRIORITY_IDLE: PriorityState = { handled: false, resume: null };

/** What a step looks at. */
export interface PriorityInput {
  /** The checkbox of the Media Player form. */
  readonly enabled: boolean;
  /** Media is playing (as reported by the main process). */
  readonly playing: boolean;
  /** A display is connected and the settings dialog is closed: only then the content may change. */
  readonly ready: boolean;
  /** The mode that is shown now. */
  readonly mode: ScreenModeSetting;
}

/** The result of a step. */
export interface PriorityStep {
  /** The state to keep. */
  readonly state: PriorityState;
  /** The mode to switch to, null for none. */
  readonly switchTo: ScreenModeSetting | null;
}

/**
 * Work out what the priority does now. Call it whenever one of the inputs changed.
 * @param state what the previous step remembered
 * @param input the current conditions
 * @returns the new state and the mode to switch to (null for none)
 */
export function stepPriority(state: PriorityState, input: PriorityInput): PriorityStep {
  if (!input.ready) return { state, switchTo: null };
  if (input.enabled && input.playing) {
    if (state.handled) return { state, switchTo: null };
    // Already showing the card (chosen by hand): nothing to take over and nothing to restore.
    if (input.mode === "mediaplayer") return { state: { handled: true, resume: null }, switchTo: null };
    return { state: { handled: true, resume: input.mode }, switchTo: "mediaplayer" };
  }
  // Not playing (or the option is off): give the display back, unless the user picked something else meanwhile.
  const back = state.resume !== null && input.mode === "mediaplayer" ? state.resume : null;
  return { state: PRIORITY_IDLE, switchTo: back };
}
