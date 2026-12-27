/** The AdGuard Home form in the app window. */

import { CardForm } from "../../../sourcekit/options/cardForm";
import { adguardhomeForm } from "../form/form";
import { adguardhomeSettings } from "../settings";
import { adguardhomeSection } from "./elements";

export const adguardhomeCardForm = new CardForm({
  section: adguardhomeSection,
  settings: adguardhomeSettings,
  build: adguardhomeForm,
});
