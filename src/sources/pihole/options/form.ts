/** The Pi-hole form in the app window. */

import { CardForm } from "../../../sourcekit/options/cardForm";
import { piholeForm } from "../form/form";
import { piholeSettings } from "../settings";
import { piholeSection } from "./elements";

export const piholeCardForm = new CardForm({
  section: piholeSection,
  settings: piholeSettings,
  build: piholeForm,
});
