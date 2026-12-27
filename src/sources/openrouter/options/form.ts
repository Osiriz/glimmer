/** The OpenRouter form in the app window. */

import { CardForm } from "../../../sourcekit/options/cardForm";
import { openrouterForm } from "../form/form";
import { openrouterSettings } from "../settings";
import { openrouterSection } from "./elements";

export const openrouterCardForm = new CardForm({
  section: openrouterSection,
  settings: openrouterSettings,
  build: openrouterForm,
});
