/** The RSS form in the app window. */

import { CardForm } from "../../../sourcekit/options/cardForm";
import { rssForm } from "../form/form";
import { rssSettings } from "../settings";
import { rssSection } from "./elements";

export const rssCardForm = new CardForm({ section: rssSection, settings: rssSettings, build: rssForm });
