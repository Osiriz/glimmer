/**
 * What the page says, decided without a DOM: which text belongs to a display state, a failed call or a saved
 * form. The DOM files only put the result on the screen. What only one source says is in its folder in `sources/`.
 */

import type { MessageKey } from "../../src/shared/i18n/messages";
import type { MessageParams } from "../../src/shared/i18n/translate";
import type { Problem } from "./api";
import type { DisplayStateName, PageState } from "./state";

/** A text of the catalogue with its values. */
export interface Say {
  readonly key: MessageKey;
  readonly params?: MessageParams;
}

/**
 * The part of the state a form shows.
 * @param state the state of the page
 * @returns a text that differs when the form has to be drawn again
 */
export function formSource(state: Pick<PageState, "settings" | "secrets" | "modes">): string {
  return JSON.stringify([state.settings, state.secrets, state.modes]);
}

/** The text of every display state. */
const DISPLAY_TEXTS: Readonly<Record<DisplayStateName, MessageKey>> = {
  connecting: "web.display.connecting",
  connected: "web.display.connected",
  notResponding: "web.display.notResponding",
  unsupported: "connection.failure.unsupported",
  missing: "web.display.missing",
  locked: "web.display.locked",
  notASerialPort: "web.display.notASerialPort",
  noPermission: "web.display.noPermission",
  error: "web.display.error",
  stopped: "web.display.stopped",
};

/**
 * The text for the state of the display connection.
 * @param state the state
 * @returns the catalogue key
 */
export function displayText(state: DisplayStateName): MessageKey {
  return DISPLAY_TEXTS[state];
}

/**
 * Whether the display needs the user's attention (anything but a connection that is up or coming up).
 * @param state the state
 * @returns true for a state the user can do something about
 */
export function displayNeedsAttention(state: DisplayStateName): boolean {
  return state !== "connected" && state !== "connecting" && state !== "stopped";
}

/**
 * The text for a failed call.
 * @param problem what went wrong
 * @returns the text; a module's own message is passed as `reason`
 */
export function problemText(problem: Problem): Say {
  switch (problem.kind) {
    case "network":
      return { key: "web.error.network" };
    case "refused":
      return { key: problem.reason === "origin" ? "web.error.refusedOrigin" : "web.error.refused" };
    case "loginRequired":
      return { key: "web.error.loginRequired" };
    case "addressChanged":
      return { key: "web.error.addressChanged" };
    case "invalid":
      return { key: "web.error.invalid" };
    case "ownCardGone":
      return { key: "customapi.gone" };
    // Only when the new card could not move to another id (form.ts).
    case "ownCardExists":
    case "ownCardName":
      return { key: "customapi.nameTaken" };
    case "ownCardsFull":
      return { key: "customapi.tooMany" };
    case "writeFailed":
      return { key: "web.error.writeFailed" };
    case "sourcesNotRunning":
      return { key: "web.error.sourcesNotRunning" };
    case "setupBusy":
      return { key: "web.setup.busy" };
    case "websiteNotShown":
      return { key: "website.setupFailed" };
    case "setupEnded":
      return { key: "web.setup.ended" };
    case "module":
      return { key: "web.error.module", params: { reason: problem.message } };
    case "other":
      return { key: "web.error.other" };
  }
}

/**
 * The text after settings were saved.
 * @param shown the source the server put on the display (null: none)
 * @param startError why a source could not start (null: it started or none was needed)
 * @param name the title of the source in the form
 * @returns the text
 */
export function savedText(shown: string | null, startError: string | null, name: string): Say {
  if (startError !== null) return { key: "web.startFailed", params: { reason: startError } };
  return shown === null ? { key: "web.saved" } : { key: "web.showing", params: { name } };
}
