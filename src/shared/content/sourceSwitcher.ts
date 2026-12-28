/**
 * Pure logic of the Content Source Switcher: the sources that have a badge, the next source of the rotation
 * and what happens when the rotation timer fires. No DOM, no timers. Editing the rotation list
 * (the badges the user drags) is the generic list logic in badgeList.ts.
 *
 * Adding a content source: the new mode becomes a switcher source automatically (the
 * rotation sources are derived from BuiltInModeSchema) and needs a title (`mode.<name>`),
 * which is its badge label (the badges are made in renderer/controls/switcherSettings.ts). See docs/onboarding.md, "Add a content source".
 */

import { BuiltInSourceSchema } from "../settings";
import type { ScreenModeSetting, SwitcherIntervalMin, SwitcherSource } from "../settings";
import { ownModes } from "../../sources/customapi/ownCards";
import type { OwnCard } from "../../sources/customapi/ownCards";

/**
 * Every source that has a badge.
 * @param cards the own cards
 * @returns the sources, in the order of the badge pool
 */
export function switcherSources(cards: readonly OwnCard[]): SwitcherSource[] {
  return [...BuiltInSourceSchema.options, ...ownModes(cards)];
}

/** How often the switcher re-checks while a switch has to wait (no display, dialog open, transfer running). */
export const SWITCHER_WAIT_RECHECK_MS = 5000;

/** How long a page or card may take after a switch until its frame is on the way to the display. */
export const SWITCHER_SETTLE_MS = 2000;

/** Longest time the switcher waits for a transfer to finish before it counts the interval anyway. */
export const SWITCHER_SETTLE_MAX_MS = 120_000;

/**
 * Rotation interval in milliseconds.
 * @param minutes the selected interval
 * @returns the interval in ms
 */
export function switcherIntervalMs(minutes: SwitcherIntervalMin): number {
  return minutes * 60_000;
}

/**
 * The source the rotation shows next: the next usable entry after the current mode in list
 * order, wrapping around. A source that is not set up (no key, no URL, ...) is skipped.
 * @param order the rotation list
 * @param usable the modes that are set up (availableScreenModes)
 * @param current the mode that is shown now (any mode, also one that is not in the list)
 * @returns the next source, or undefined when fewer than two listed sources are usable (nothing to rotate)
 */
export function nextSource(
  order: readonly SwitcherSource[],
  usable: readonly ScreenModeSetting[],
  current: ScreenModeSetting,
): SwitcherSource | undefined {
  if (order.filter((source) => usable.includes(source)).length < 2) return undefined;
  // The list as seen from the current mode: everything after it first, then wrapping around.
  const after = order.findIndex((source) => source === current) + 1;
  return [...order.slice(after), ...order.slice(0, after)].find(
    (source) => source !== current && usable.includes(source),
  );
}

/** What the rotation timer does when it fires. */
export type SwitcherDecision = "off" | "wait" | "switch";

/** What decideSwitcherTick looks at. */
export interface SwitcherTickInput {
  /** The switcher checkbox. */
  readonly enabled: boolean;
  /** The Media Player priority holds the display while media plays: the rotation is suspended. */
  readonly suspended: boolean;
  /** A display is connected (nothing is shown otherwise, so nothing is fetched). */
  readonly connected: boolean;
  /** The settings dialog or the website's setup window is open (the user is configuring). */
  readonly dialogOpen: boolean;
  /** A frame transfer is still running (a new switch would only queue another full frame). */
  readonly transferBusy: boolean;
}

/**
 * Decide what a firing rotation timer does.
 * @param input the current conditions
 * @returns "off" (disabled or suspended: stop the timer, a restart arms it again), "wait" (check again shortly) or "switch"
 */
export function decideSwitcherTick(input: SwitcherTickInput): SwitcherDecision {
  if (!input.enabled || input.suspended) return "off";
  if (!input.connected || input.dialogOpen || input.transferBusy) return "wait";
  return "switch";
}
