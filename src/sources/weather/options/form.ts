/** The Weather form in the app window. */

import { CardForm } from "../../../sourcekit/options/cardForm";
import { weatherForm } from "../form/form";
import { weatherSettings } from "../settings";
import { weatherSection } from "./elements";

export const weatherCardForm = new CardForm({
  section: weatherSection,
  settings: weatherSettings,
  build: weatherForm,
});
