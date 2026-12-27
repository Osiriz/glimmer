/** The Clock form in the app window. */

import { CardForm } from "../../../sourcekit/options/cardForm";
import { clockForm } from "../form/form";
import { clockSettings } from "../settings";
import { clockSection } from "./elements";

export const clockCardForm = new CardForm({
  section: clockSection,
  settings: clockSettings,
  build: clockForm,
});
