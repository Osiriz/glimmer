/** About dialog: the info button next to the settings button and the list of the libraries the app is built on. */

import { aboutCloseBtn, aboutDialog, aboutOpenBtn } from "../elements";
import { wireModalDialog } from "./modalDialog";

/** Wire the info button and its dialog. */
export function wireAboutDialog(): void {
  wireModalDialog(aboutDialog, aboutOpenBtn, aboutCloseBtn);
}
