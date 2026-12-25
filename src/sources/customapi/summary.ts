/** What the forms of both variants say about the cards that are set up. */

import { t } from "../../shared/i18n/translate";
import type { CustomapiSetup } from "./model";

/**
 * Say which cards there are.
 * @param setup the setup, null while there is none
 * @returns the text
 */
export function setupSummary(setup: CustomapiSetup | null): string {
  if (setup === null) return t("customapi.notSetUp");
  const names = setup.cards.map(
    ({ title }, index) => title || t("customapi.cardNumber", { number: index + 1 }),
  );
  return t("customapi.summary", { cards: names.join(", ") });
}
