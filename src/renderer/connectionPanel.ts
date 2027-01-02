/** Shows the connection in the window: badge, buttons, the dimming of the preview and what the display can do. */

import { t } from "../shared/i18n/translate";
import { deviceNoteFlags, deviceNotes } from "../shared/display/deviceNotes";
import { connectionFacts } from "./connectionFacts";
import { presentConnection, type ConnectionView } from "./connectionView";
import { BAUDRATE } from "./constants";
import { HidPort, UsbPort, type DisplayPort } from "./displayPorts";
import {
  brightnessFixedNote,
  brightnessRange,
  ledRow,
  btnConnect,
  btnOrient,
  connectBtnLabel,
  connectionBadge,
  connectionText,
  deviceNotesElement,
  liveBadge,
  retentionBtn,
  screenViewport,
  telemetryLink,
} from "./elements";
import { state } from "./state";

/** Render a connection view into the badge, buttons and preview dimming.
 *  @param view the connection view to show */
export function drawConnection(view: ConnectionView): void {
  const p = presentConnection(view);
  connectionBadge.dataset.state = p.badgeState;
  connectionBadge.title = p.hint;
  connectionText.textContent = p.statusText;
  connectBtnLabel.textContent = p.buttonLabel;
  btnConnect.disabled = p.buttonDisabled;
  liveBadge.textContent = p.liveText;
  btnOrient.disabled = !p.orientationEnabled;
  retentionBtn.disabled = !p.orientationEnabled;
  screenViewport.dataset.live = String(p.previewLive);
  drawDeviceNotes(view);
}

/**
 * Say what the display of this connection wants its user to know, also while it cannot be opened (D137).
 * @param view the connection view
 */
function drawDeviceNotes(view: ConnectionView): void {
  const notes =
    view.kind === "idle"
      ? []
      : deviceNotes(
          deviceNoteFlags(connectionFacts.currentIds(), view.kind === "connected", state.capabilities),
        );
  deviceNotesElement.hidden = notes.length === 0;
  deviceNotesElement.textContent = notes.map((note) => t(note)).join(" ");
}

/** Show how the display is connected, lock the brightness slider when it cannot be dimmed, and say why.
 *  @param port the port of the display */
export function showCapabilities(port: DisplayPort): void {
  telemetryLink.textContent =
    port instanceof UsbPort || port instanceof HidPort
      ? t("telemetry.usb")
      : t("telemetry.baud", { baud: BAUDRATE });
  const { dimming, leds } = state.capabilities;
  ledRow.hidden = !leds;
  brightnessRange.disabled = !dimming;
  brightnessFixedNote.hidden = dimming;
}
