/** The order in which a checked form is sent. The calls come in as an argument, so that it is tested without a browser. */

import type { FormCheck } from "../../src/sourcekit/form/check";
import type { Api, Result, SaveOutcome } from "./api";

/**
 * Send a checked form. The address goes before the secret, which must not
 * go to the address from before (which would also delete it again when the address changes, see `secretBinding.ts`).
 * The last save starts the source, once, so that a wrong login is sent only once.
 * @param api the calls
 * @param form the checked form
 * @param mode the source to put on the display
 * @returns what the last save did, or the first problem
 */
export async function sendForm(
  api: Pick<Api, "call" | "saveSettings">,
  form: Extract<FormCheck, { readonly ok: true }>,
  mode: string,
): Promise<Result<SaveOutcome>> {
  if (form.secrets.length > 0) {
    const saved = await api.saveSettings(form.patch);
    if (!saved.ok) return saved;
  }
  for (const { channel, args } of form.secrets) {
    const stored = await api.call(channel, args, form.patch);
    if (!stored.ok) return stored;
  }
  return api.saveSettings({ ...form.patch, screenMode: mode });
}
