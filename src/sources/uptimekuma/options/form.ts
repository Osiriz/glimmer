/** The Uptime Kuma form in the app window. */

import { CardForm } from "../../../sourcekit/options/cardForm";
import { uptimekumaForm } from "../form/form";
import { uptimekumaSettings } from "../settings";
import { uptimekumaSection } from "./elements";

export const uptimekumaCardForm = new CardForm({
  section: uptimekumaSection,
  settings: uptimekumaSettings,
  build: uptimekumaForm,
});
