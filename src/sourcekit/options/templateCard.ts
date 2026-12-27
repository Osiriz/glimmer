/**
 * What every template-card content source does on the renderer side, so the
 * per-source modules only hold their form: start the card and undo that on
 * failure, delete a stored secret, show the "Connected" badge and capture a
 * frame whenever the template reports a painted card.
 */

import { connectedBadge, logger } from "../../renderer/elements";
import { ipcErrorMessage } from "../../renderer/ipcErrors";
import { prepareWebsiteScene, resetPixelDiff } from "../../renderer/scene";
import { saveSettings } from "../../renderer/settings";
import { state } from "../../renderer/state";
import { cardPainted, holdForCard } from "../../renderer/website";
import { cardSource } from "../../shared/settings";
import type { ScreenModeSetting, TemplateMode } from "../../shared/settings";

/** The part of a source's preload bridge the shared flows use. */
export interface TemplateCardBridge {
  stop(): void;
  onRendered(callback: () => void): void;
  onConnected(callback: (connected: boolean) => void): void;
}

/** What differs between the sources when a card is started. */
export interface TemplateCardSpec {
  readonly mode: ScreenModeSetting;
  /** Name of the source in log lines, e.g. "Steam". */
  readonly label: string;
  readonly bridge: TemplateCardBridge;
  /** The form's load button; it is disabled while the start runs. */
  readonly loadButton: { disabled: boolean };
  /** Show a line below the source's form ("" clears it). */
  readonly setStatus: (text: string) => void;
  /** Ask the main process to open the template view and start polling. */
  readonly start: () => Promise<unknown>;
  /** Runs after a successful start, before the settings are saved. */
  readonly onStarted?: () => void;
  /** Whether the load button stays disabled afterwards (default: no). */
  readonly keepLoadButtonDisabled?: () => boolean;
}

/**
 * Show or hide the "Connected" badge next to Sync.
 * @param connected whether the card currently shows fresh data
 */
export function setCardConnected(connected: boolean): void {
  connectedBadge.hidden = !connected;
}

/**
 * Open the template view and start polling. The first card arrives later; its
 * "painted" signal triggers the capture. A failure undoes what the start
 * prepared and shows the reason below the form.
 * @param spec what differs for this source
 * @returns why the card did not start, null when it did or when the mode was switched meanwhile
 */
export async function startTemplateCard(spec: TemplateCardSpec): Promise<string | null> {
  const { mode, label } = spec;
  spec.loadButton.disabled = true;
  state.screenMode = mode;
  // Set before start(): the template may report "painted" before start() resolves.
  state.websiteLoaded = true;
  // Keep the previous image on the display until the first card is painted.
  holdForCard();
  prepareWebsiteScene();
  resetPixelDiff();
  try {
    await spec.start();
    // The mode was switched while starting; leave the other mode's state alone.
    if (state.screenMode !== mode) return null;
    spec.onStarted?.();
    saveSettings();
    spec.setStatus("");
    logger.info(`${label} card started.`);
    return null;
  } catch (error) {
    if (state.screenMode !== mode) return null;
    state.websiteLoaded = false;
    spec.bridge.stop();
    setCardConnected(false);
    const problem = ipcErrorMessage(error);
    spec.setStatus(problem);
    logger.error(`${label} card could not be started: ${problem}`);
    return problem;
  } finally {
    spec.loadButton.disabled = spec.keepLoadButtonDisabled?.() ?? false;
  }
}

/** What differs between the sources when their stored secret is deleted. */
export interface RemoveSecretSpec {
  /** Ask the main process to delete the secret (it also stops the card). */
  readonly clear: () => Promise<unknown>;
  readonly setStatus: (text: string) => void;
  /** Confirmation shown below the form. */
  readonly message: string;
  /** Re-read the store status into the form. */
  readonly refresh: () => Promise<unknown>;
}

/**
 * Delete a stored secret and take the card off the display.
 * @param spec what differs for this source
 * @returns why the secret could not be deleted, null when it is
 */
export async function removeStoredSecret(spec: RemoveSecretSpec): Promise<string | null> {
  let problem: string | null = null;
  try {
    await spec.clear();
    state.websiteLoaded = false;
    setCardConnected(false);
    spec.setStatus(spec.message);
  } catch (error) {
    problem = ipcErrorMessage(error);
    spec.setStatus(problem);
  }
  await spec.refresh();
  return problem;
}

/**
 * Connect the template's "card painted" and "connected" signals.
 * @param source the source
 * @param bridge the source's preload bridge
 */
export function wireCardSignals(source: TemplateMode, bridge: TemplateCardBridge): void {
  // The template painted a new card: capture it (the main process drops
  // unchanged frames, so this costs nothing when nothing changed).
  bridge.onRendered(() => {
    if (cardSource(state.screenMode) === source && state.websiteLoaded) void cardPainted();
  });
  bridge.onConnected((connected) => setCardConnected(connected && cardSource(state.screenMode) === source));
}
