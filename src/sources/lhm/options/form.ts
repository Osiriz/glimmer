/** The LibreHardwareMonitor form in the app window. */

import { CardForm } from "../../../sourcekit/options/cardForm";
import { lhmForm } from "../form/form";
import { lhmSettings } from "../settings";
import { lhmSection } from "./elements";

export const lhmCardForm = new CardForm({ section: lhmSection, settings: lhmSettings, build: lhmForm });

/**
 * Whether the app may offer the card: the default address is usable, but says nothing about LibreHardwareMonitor being
 * installed, so the form must have been loaded once.
 * @returns whether it was
 */
export function isLhmOffered(): boolean {
  return lhmCardForm.read().lhmConfigured === true;
}
