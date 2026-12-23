/**
 * Clock content mode (renderer side): the two colour sliders (or the colours of the app), the minimal switch,
 * starting and stopping the template view, and capturing its frames for the display.
 *
 * There is nothing to enter that needs checking and nothing secret: the time comes from this PC.
 * The colours are settings (localStorage) and are passed to the main process on every start, which
 * validates them again. The card is rendered by the template view in the main process; this module
 * captures its frames whenever the template reports that it painted a new card (no polling).
 */

import { onAppStyleChange, readAppStyle } from "../../../renderer/appThemeForm";
import { clock } from "./bridge";
import {
  clockAppColorsCheckbox,
  clockForm,
  clockLoadBtn,
  clockMinimalCheckbox,
  clockPrimaryRange,
  clockSecondaryRange,
  clockStatus,
} from "./elements";
import {
  readClockFollowsApp,
  readClockMinimal,
  readClockStyle,
  syncClockColors,
  updateClockSwatches,
} from "./form";
import { saveSettings } from "../../../renderer/settings";
import { startTemplateCard, wireCardSignals } from "../../../sourcekit/options/templateCard";

/**
 * Show a line below the Clock form.
 * @param text the status text ("" clears it)
 */
function setStatus(text: string): void {
  clockStatus.textContent = text;
}

/**
 * Open the template view and show the clock. The first card arrives at once; its "painted" signal
 * triggers the capture.
 */
export async function loadClock(): Promise<void> {
  await startTemplateCard({
    mode: "clock",
    label: "Clock",
    bridge: clock,
    loadButton: clockLoadBtn,
    setStatus,
    start: () => {
      const style = readClockStyle();
      return clock.start(style.primary, style.secondary, readClockMinimal());
    },
  });
}

/** Start the card (used when the mode is selected and after the display connected). */
export async function autoLoadClock(): Promise<void> {
  await loadClock();
}

/** Send the picked colours and variant to the card. */
function sendStyle(): void {
  const style = readClockStyle();
  clock.setStyle(style.primary, style.secondary, readClockMinimal());
}

/** Send the picked colours and variant to the card and save them. */
function applyStyle(): void {
  sendStyle();
  saveSettings();
}

/** Wire the Clock form, the colour sliders and the "card painted" signal of the template view. */
export function wireClockControls(): void {
  clockForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void loadClock();
  });
  // Dragging only previews the colour; the card is recoloured on release (every repaint of the
  // whole screen costs about two seconds on the serial link).
  for (const range of [clockPrimaryRange, clockSecondaryRange]) {
    range.addEventListener("input", updateClockSwatches);
    range.addEventListener("change", applyStyle);
  }
  clockMinimalCheckbox.addEventListener("change", applyStyle);
  // The box shows the colours of the app (locked) or brings the picked ones back; the card follows.
  clockAppColorsCheckbox.addEventListener("change", () => {
    syncClockColors(readAppStyle());
    applyStyle();
  });
  // The colours of the app changed (a slider, Windows, the default colours): follow them while the box is ticked.
  // A step of the colour cycle only recolours the card, nothing is saved at its pace (D73).
  onAppStyleChange((appStyle, cycleStep) => {
    if (!readClockFollowsApp()) return;
    syncClockColors(appStyle);
    if (cycleStep) sendStyle();
    else applyStyle();
  });
  wireCardSignals("clock", clock);
}
