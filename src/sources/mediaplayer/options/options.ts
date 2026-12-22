/**
 * Media player content mode (renderer side): starting and stopping the template view and capturing
 * its frames for the display.
 *
 * There is nothing to enter and nothing to store: the main process listens to the media sessions of
 * Windows and the template shows the track. The card is rendered by the template view in the main
 * process; this module captures its frames whenever the template reports that it painted a new
 * card (no polling).
 */

import { mediaplayer } from "./bridge";
import { mediaplayerForm, mediaplayerLoadBtn, mediaplayerStatus } from "./elements";
import { startTemplateCard, wireCardSignals } from "../../../sourcekit/options/templateCard";

/**
 * Show a line below the Media player form.
 * @param text the status text ("" clears it)
 */
function setStatus(text: string): void {
  mediaplayerStatus.textContent = text;
}

/**
 * Open the template view and start listening. The first card arrives later; its "painted" signal
 * triggers the capture.
 */
export async function loadMediaplayer(): Promise<void> {
  await startTemplateCard({
    mode: "mediaplayer",
    label: "Media player",
    bridge: mediaplayer,
    loadButton: mediaplayerLoadBtn,
    setStatus,
    start: () => mediaplayer.start(),
  });
}

/** Start the card (used when the mode is selected and after the display connected). */
export async function autoLoadMediaplayer(): Promise<void> {
  await loadMediaplayer();
}

/** Wire the Media player form and the "card painted" signal of the template view. */
export function wireMediaplayerControls(): void {
  mediaplayerForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void loadMediaplayer();
  });
  wireCardSignals("mediaplayer", mediaplayer);
}
