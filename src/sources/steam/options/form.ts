/** The Steam form in the app window. */

import { CardForm } from "../../../sourcekit/options/cardForm";
import { steamForm } from "../form/form";
import { steamSettings } from "../settings";
import { steamSection } from "./elements";

export const steamCardForm = new CardForm({
  section: steamSection,
  settings: steamSettings,
  build: steamForm,
});
