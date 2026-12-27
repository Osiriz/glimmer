/** The Unraid form in the app window. */

import { CardForm } from "../../../sourcekit/options/cardForm";
import { unraidForm } from "../form/form";
import { unraidSection } from "./elements";

export const unraidCardForm = new CardForm({
  section: unraidSection,
  keys: ["unraidUrl"],
  build: unraidForm,
});
