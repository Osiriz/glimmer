/** The Pi-hole form in the app window. */

import { CardForm } from "../../../sourcekit/options/cardForm";
import { piholeForm } from "../form/form";
import { piholeSection } from "./elements";

export const piholeCardForm = new CardForm({
  section: piholeSection,
  keys: ["piholeUrl"],
  build: piholeForm,
});
