/** What the form of the Custom API may send. The cards and the address are set up in the editor. */

import type { AppSettings } from "../../../../src/shared/settings";
import type { CustomapiSetup } from "../../../../src/sources/customapi/model";
import type { Api, Result, SaveOutcome } from "../../api";
import { formCheck, type FormCheck, pick } from "../../formCheck";

/**
 * Check the form.
 * @param draft the settings of the controls
 * @param setup the cards the server holds, null without any or without an address
 * @returns the settings to send, or the text that nothing is set up
 */
export function checkCustomapi(draft: AppSettings, setup: CustomapiSetup | null): FormCheck {
  return formCheck(
    { setup: setup === null ? "customapi.notSetUp" : null },
    pick(draft, ["customapiTheme", "customapiUseAppColors", "customapiHue", "customapiHue2"]),
  );
}

/**
 * Save what the editor hands over.
 * The address goes first, as in the app: cards are not stored for an address that could not be.
 * The save of the cards starts the source, once.
 * @param api the calls
 * @param setup the cards
 * @param connection the typed address and login, null to keep the stored ones
 * @returns what the save did, or the first problem
 */
export async function saveEditor(
  api: Pick<Api, "call" | "saveSettings">,
  setup: CustomapiSetup,
  connection: string | null,
): Promise<Result<SaveOutcome>> {
  if (connection !== null) {
    const stored = await api.call("customapi:saveSecret", [connection], {});
    if (!stored.ok) return stored;
  }
  return api.saveSettings({ customapiSetup: setup, screenMode: "customapi" });
}
