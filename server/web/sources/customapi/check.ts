/** What the form of the Custom API may send. The cards and the address are set up in the editor. */

import type { AppSettings } from "../../../../src/shared/settings";
import type { CustomapiSetup } from "../../../../src/sources/customapi/model";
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
 * What the editor saves.
 * @param setup the cards
 * @param connection the typed address and login, null to keep the stored ones
 * @returns what to send
 */
export function editorSave(
  setup: CustomapiSetup,
  connection: string | null,
): Extract<FormCheck, { readonly ok: true }> {
  return {
    ok: true,
    patch: { customapiSetup: setup },
    secrets: connection === null ? [] : [{ channel: "customapi:saveSecret", args: [connection] }],
  };
}
