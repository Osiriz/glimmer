/** The Beszel form in the app window. */

import { CardForm } from "../../../sourcekit/options/cardForm";
import { beszelForm } from "../form/form";
import { beszelSettings } from "../settings";
import { beszelSection } from "./elements";

export const beszelCardForm = new CardForm({
  section: beszelSection,
  settings: beszelSettings,
  build: beszelForm,
});
