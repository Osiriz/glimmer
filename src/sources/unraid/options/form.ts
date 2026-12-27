/** The Unraid form in the app window. */

import { CardForm } from "../../../sourcekit/options/cardForm";
import { unraidForm } from "../form/form";
import { unraidSettings } from "../settings";
import { unraidSection } from "./elements";

export const unraidCardForm = new CardForm({
  section: unraidSection,
  settings: unraidSettings,
  build: unraidForm,
});
