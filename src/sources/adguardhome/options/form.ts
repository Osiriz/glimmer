/** The AdGuard Home form in the app window. */

import { CardForm } from "../../../sourcekit/options/cardForm";
import { adguardhomeForm } from "../form/form";
import { adguardhomeSection } from "./elements";

export const adguardhomeCardForm = new CardForm({
  section: adguardhomeSection,
  keys: ["adguardhomeUrl"],
  build: adguardhomeForm,
});
