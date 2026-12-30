/** Builds the driver of a recognised display. Together with `panelModels.ts` the only place that names the drivers. */

import { LcdBeadaPanel } from "./drivers/lcdBeadaPanel";
import { LcdCorsair } from "./drivers/lcdCorsair";
import { LcdCommRevA } from "./drivers/lcdRevA";
import { LcdCommRevB } from "./drivers/lcdRevB";
import { LcdCommRevC } from "./drivers/lcdRevC";
import { LcdCommRevD } from "./drivers/lcdRevD";
import { LcdTextPanel } from "./drivers/lcdTextPanel";
import { LcdTrofeo, type HidLink } from "./drivers/lcdTrofeo";
import { LcdTuringUsb } from "./drivers/lcdTuringUsb";
import { LcdCommWeAct } from "./drivers/lcdWeAct";
import { TURING_3_5_SIZE, type DisplaySize, type PanelDriver, type SerialWriter } from "./panelDriver";
import type { HandshakeGate } from "./handshakeGate";
import type { HidPanel, SerialProtocol, UsbPanel } from "./panelModels";
import { TEXT_PANELS } from "./usb/textPanels";
import type { UsbChannels } from "./usb/usbBulkLink";

/** What the driver of a serial display is built from (a `PanelMatch`). */
export interface SerialPanel {
  readonly protocol: SerialProtocol;
  readonly size?: DisplaySize;
  readonly round?: true;
}

/**
 * Build the driver of a serial display. Every write is transmitted before the next one (D26): the firmware of a Rev A panel
 * garbles pictures when writes are merged, and the original of the others writes the same way.
 * @param panel what is known of the display
 * @param port the open port
 * @returns the driver; `initSize()` comes first
 */
export function createSerialDriver(panel: SerialPanel, port: SerialWriter): PanelDriver {
  const driver = serialDriver(panel, port);
  driver.setDrainWrites(true);
  return driver;
}

/**
 * Pick the class.
 * @param panel what is known of the display
 * @param port the open port
 * @returns the driver
 */
function serialDriver(panel: SerialPanel, port: SerialWriter) {
  const { size } = panel;
  switch (panel.protocol) {
    case "revA": {
      const { width, height } = size ?? TURING_3_5_SIZE;
      return new LcdCommRevA(port, width, height, undefined, panel.round);
    }
    case "revB":
      return new LcdCommRevB(port);
    case "revC":
      return new LcdCommRevC(port, size);
    case "revD":
      return new LcdCommRevD(port);
    case "weAct":
      return new LcdCommWeAct(port);
  }
}

/**
 * Build the driver of a USB display.
 * @param panel what is known of the display
 * @param link the open device
 * @returns the driver; `initSize()` comes first
 */
export function createUsbDriver(panel: Exclude<UsbPanel, HidPanel>, link: UsbChannels): PanelDriver {
  switch (panel.protocol) {
    case "beadaPanel":
      return new LcdBeadaPanel(link);
    case "turingUsb":
      return new LcdTuringUsb(link, panel.model);
  }
}

/**
 * Build the driver of a HID display.
 * @param panel what is known of the display
 * @param link the open device
 * @param gate remembers failed handshakes for as long as the app runs; only the Trofeo needs it
 * @returns the driver; `initSize()` comes first
 */
export function createHidDriver(panel: HidPanel, link: HidLink, gate: HandshakeGate): PanelDriver {
  if (panel.protocol === "trofeo") return new LcdTrofeo(link, gate);
  if (panel.protocol === "corsair") return new LcdCorsair(link, panel.model);
  return new LcdTextPanel(TEXT_PANELS[panel.protocol], link);
}
