/** The Discord form in the app window. */

import { CardForm } from "../../../sourcekit/options/cardForm";
import { discordForm } from "../form/form";
import { discordSettings } from "../settings";
import { discordSection } from "./elements";

export const discordCardForm = new CardForm({
  section: discordSection,
  settings: discordSettings,
  build: discordForm,
});
