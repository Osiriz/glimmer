/** Builds the driver of a recognised display. Together with `panelModels.ts` the only place that names the drivers. */

import { LcdCommRevA } from "./drivers/lcdRevA";
import { LcdCommRevB } from "./drivers/lcdRevB";
import { LcdCommRevC } from "./drivers/lcdRevC";
import { LcdCommRevD } from "./drivers/lcdRevD";
import { LcdTuringUsb } from "./drivers/lcdTuringUsb";
import { LcdCommWeAct } from "./drivers/lcdWeAct";
import { TURING_3_5_SIZE, type DisplaySize, type PanelDriver, type SerialWriter } from "./panelDriver";
import type { SerialProtocol } from "./panelModels";
import type { TuringUsbModel } from "./usb/turingUsbModels";
import type { UsbLink } from "./usb/usbBulkLink";

/** What the driver of a serial display is built from (a `PanelMatch`). */
export interface SerialPanel {
  readonly protocol: SerialProtocol;
  readonly size?: DisplaySize;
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
      return new LcdCommRevA(port, width, height);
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
 * @param model the display
 * @param link the open device
 * @returns the driver
 */
export function createUsbDriver(model: TuringUsbModel, link: UsbLink): PanelDriver {
  return new LcdTuringUsb(link, model);
}
