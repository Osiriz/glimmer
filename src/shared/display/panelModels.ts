/**
 * Which display is behind a USB device, and which protocol it speaks. Both variants of the app ask here, so a new model is
 * added in one place. The identities are the ones of the Python project (`auto_detect_com_port` of its drivers,
 * https://github.com/mathoudebine/turing-smart-screen-python); the serial number counts more than vendor and product ID,
 * because several models share the ID of the same USB chip.
 *
 * The identity does not always tell the model: the user can then pick it in the settings (`displayModel`). A choice that
 * does not fit the connected device is ignored, so it can never send commands of one family to a panel of another.
 */

import type { PortInfoLike, PortLike } from "./deviceMatcher";
import { CORSAIR_MODELS, CORSAIR_VENDOR_ID, type CorsairModel } from "./usb/corsairLcd";
import type { DisplayModel, NamedDisplayModel } from "./displayModels";
import { REV_C_SIZES } from "./drivers/lcdRevC";
import { simulatedDisplayOf } from "./simulatedDisplay";
import type { DisplaySize } from "./panelDriver";
import { BEADA_IDS } from "./usb/beadaPanel";
import { TURING_USB_VID, turingUsbModelOf, type TuringUsbModel } from "./usb/turingUsbModels";
import { namesAigo } from "./usb/textPanels";

/** The protocols of the serial displays. */
export const SERIAL_PROTOCOLS = ["revA", "revB", "revC", "revD", "weAct"] as const;

/** One of {@link SERIAL_PROTOCOLS}. */
export type SerialProtocol = (typeof SERIAL_PROTOCOLS)[number];

/** The protocols of the HID displays. */
export const HID_PROTOCOLS = ["trofeo", "thermaltake", "coolerMaster", "aigo", "corsair"] as const;

/** One of {@link HID_PROTOCOLS}. */
export type HidProtocol = (typeof HID_PROTOCOLS)[number];

/** Every protocol of a display. */
export const PANEL_PROTOCOLS = [...SERIAL_PROTOCOLS, "turingUsb", "beadaPanel", ...HID_PROTOCOLS] as const;

/** One of {@link PANEL_PROTOCOLS}. */
export type PanelProtocol = (typeof PANEL_PROTOCOLS)[number];

/** What is known of a display that is a plain USB device. A BeadaPanel names its size only when it is asked. */
export type UsbPanel =
  | { readonly protocol: "turingUsb"; readonly model: TuringUsbModel; readonly unsure?: never }
  | { readonly protocol: "beadaPanel"; readonly unsure?: never }
  | HidPanel;

/** A display that is a HID device. AIGO shares its IDs with any Linux gadget, the others with no known device; where the
 *  identity could still be wrong (`unsure`), the device comes after every sure match. The Corsair caps are known by their
 *  product: which of them it is decides byte 2 of their pictures. */
export type HidPanel =
  | { readonly protocol: Exclude<HidProtocol, "corsair">; readonly unsure?: true }
  | { readonly protocol: "corsair"; readonly model: CorsairModel; readonly unsure?: never };

/** What is known of a connected display before it is opened. */
export type PanelMatch =
  | {
      readonly protocol: SerialProtocol;
      /** The size, when the identity or the choice of the user tells it. */
      readonly size?: DisplaySize;
      /** A round display; only the simulated ones (D50) say it here, a real one says it in its capabilities. */
      readonly round?: true;
      /** The panel sleeps: it has to be woken up and then comes back as another device (Rev C). */
      readonly asleep?: true;
      /** The identity is one that other devices use too: such a device comes after every sure match. */
      readonly unsure?: true;
    }
  | UsbPanel;

/** The USB vendors of the displays without a serial port. */
export const USB_PANEL_VENDORS: readonly number[] = [TURING_USB_VID, BEADA_IDS.usbVendorId];

/** What a choice stands for: it only applies to devices of the same family. */
const CHOICES: Readonly<Record<NamedDisplayModel, (PanelMatch & { protocol: SerialProtocol }) | UsbPanel>> = {
  "turing-3.5": { protocol: "revA" },
  "xuanfang-3.5": { protocol: "revB" },
  "turing-2.1": { protocol: "revC", size: REV_C_SIZES.round },
  "turing-5": { protocol: "revC", size: REV_C_SIZES.fiveInch },
  "turing-8.8": { protocol: "revC", size: REV_C_SIZES.bar },
  "trofeo-6.86": { protocol: "trofeo", unsure: true },
};

/** The protocols whose panels cannot be told apart for sure. */
const FAMILIES: readonly (readonly PanelProtocol[])[] = [["revA", "revB"], ["revC"]];

/** Serial numbers that name a model, whatever the USB IDs are. */
export const BY_SERIAL_NUMBER: ReadonlyMap<string, PanelMatch> = new Map<string, PanelMatch>([
  ["USB35INCHIPSV2", { protocol: "revA" }],
  ["2017-2-25", { protocol: "revB" }],
  ["USB7INCH", { protocol: "revC", asleep: true }],
  // Not a sign of the 2.1": owners of the 2.8" and of several 5" report the same serial number.
  ["CT21INCH", { protocol: "revC", asleep: true }],
  ["CT50INCH", { protocol: "revC", asleep: true, size: REV_C_SIZES.fiveInch }],
  ["CT88INCH", { protocol: "revC", asleep: true, size: REV_C_SIZES.bar }],
  ["20080411", { protocol: "revC" }],
]);

/** One pair of USB IDs of a serial display. */
interface UsbIds {
  readonly usbVendorId: number;
  readonly usbProductId: number;
}

/** The USB IDs of a HID display and its protocol; the Corsair caps also name their model. */
export type HidPanelIds = UsbIds &
  (
    | { readonly protocol: Exclude<HidProtocol, "corsair"> }
    | { readonly protocol: "corsair"; readonly corsair: CorsairModel }
  );

/** The exact IDs of the HID displays. Their vendors make many other devices, so no vendor counts alone; AIGO's ID belongs to
 *  the USB gadget driver of Linux and is only taken when the product names AIGO. */
export const HID_PANEL_IDS: readonly HidPanelIds[] = [
  { usbVendorId: 0x0416, usbProductId: 0x5302, protocol: "trofeo" },
  { usbVendorId: 0x264a, usbProductId: 0x2347, protocol: "thermaltake" },
  { usbVendorId: 0x2516, usbProductId: 0x023a, protocol: "coolerMaster" },
  { usbVendorId: 0x1d6b, usbProductId: 0x0103, protocol: "aigo" },
  // The LCD caps of Corsair's coolers and water blocks (D140); what is left out on purpose stands there.
  ...CORSAIR_MODELS.map((corsair) => ({
    usbVendorId: CORSAIR_VENDOR_ID,
    usbProductId: corsair.usbProductId,
    protocol: "corsair" as const,
    corsair,
  })),
];

/** The IDs of the CH340 chip in the 3.5" displays of Turing and XuanFang and in the UsbPCMonitor. */
export const TURING_IDS: UsbIds = { usbVendorId: 0x1a86, usbProductId: 0x5722 };
const WEACT_IDS: UsbIds = { usbVendorId: 0x1a86, usbProductId: 0xfe0c };

/** The displays by their USB IDs, where the serial number says nothing. */
const BY_USB_IDS: readonly (readonly [UsbIds, PanelMatch])[] = [
  [TURING_IDS, { protocol: "revA" }],
  [WEACT_IDS, { protocol: "weAct" }],
  [{ usbVendorId: 0x454d, usbProductId: 0x4e41 }, { protocol: "revD" }],
  [
    { usbVendorId: 0x1a86, usbProductId: 0xca21 },
    { protocol: "revC", asleep: true },
  ],
  [
    { usbVendorId: 0x1a86, usbProductId: 0xca50 },
    { protocol: "revC", asleep: true, size: REV_C_SIZES.fiveInch },
  ],
  [
    { usbVendorId: 0x1a86, usbProductId: 0xca88 },
    { protocol: "revC", asleep: true, size: REV_C_SIZES.bar },
  ],
  // These three belong to the USB gadget driver of Linux: any small Linux board may have them.
  [
    { usbVendorId: 0x0525, usbProductId: 0xa4a7 },
    { protocol: "revC", unsure: true },
  ],
  // The one owner who reports 0121 has a 2.1", those who report 0106 have a 5".
  [
    { usbVendorId: 0x1d6b, usbProductId: 0x0121 },
    { protocol: "revC", unsure: true, size: REV_C_SIZES.round },
  ],
  [
    { usbVendorId: 0x1d6b, usbProductId: 0x0106 },
    { protocol: "revC", unsure: true },
  ],
];

/** The USB IDs a serial display can have, for the chooser of the browser. */
export const SERIAL_PANEL_IDS: readonly UsbIds[] = BY_USB_IDS.map(([ids]) => ids);

/**
 * Compare the USB IDs of a device.
 * @param info what the device says about itself
 * @param ids the IDs to look for
 * @returns whether both are the same
 */
function hasIds(info: PortInfoLike, ids: UsbIds): boolean {
  return info.usbVendorId === ids.usbVendorId && info.usbProductId === ids.usbProductId;
}

/**
 * Whether a display is a plain USB device without a serial port.
 * @param panel what is known of it
 * @returns true for such a display
 */
export function isUsbPanel(panel: PanelMatch): panel is UsbPanel {
  return panel.protocol === "turingUsb" || panel.protocol === "beadaPanel" || isHidPanel(panel);
}

/**
 * Whether a display is a HID device.
 * @param panel what is known of it
 * @returns true for such a display
 */
export function isHidPanel(panel: PanelMatch): panel is HidPanel {
  return HID_PROTOCOLS.includes(panel.protocol as HidProtocol);
}

/**
 * Whether a device is a display the app knows and does not support: the WeAct 0.96" (160×80) and the USB displays that are
 * too small or too flat for a card.
 * @param info what the device says about itself
 * @returns true for such a display
 */
export function isUnsupportedPanel(info: PortInfoLike): boolean {
  if (hasIds(info, WEACT_IDS)) return info.serialNumber?.startsWith("AD") ?? false;
  return info.usbVendorId === TURING_USB_VID && !turingUsbModelOf(info.usbVendorId, info.usbProductId);
}

/**
 * Recognise a display by its identity alone.
 * @param port the device
 * @returns what is known of it, null when it is no display the app supports
 */
function identify(port: PortLike): PanelMatch | null {
  const simulated = simulatedDisplayOf(port);
  if (simulated)
    return { protocol: "revA", size: simulated.size, ...(simulated.round ? { round: true } : {}) };
  const info = port.getInfo();
  if (isUnsupportedPanel(info)) return null;
  const hid = HID_PANEL_IDS.find(
    (ids) => hasIds(info, ids) && (ids.protocol !== "aigo" || namesAigo(info.productName)),
  );
  if (hid) {
    if (hid.protocol === "corsair") return { protocol: "corsair", model: hid.corsair };
    // The Trofeo shares its IDs with other devices, AIGO's vendor ID belongs to any Linux gadget; the other two are sure.
    const unsure = hid.protocol === "trofeo" || hid.protocol === "aigo";
    return unsure ? { protocol: hid.protocol, unsure: true } : { protocol: hid.protocol };
  }
  const model = turingUsbModelOf(info.usbVendorId, info.usbProductId);
  if (model) return { protocol: "turingUsb", model };
  if (hasIds(info, BEADA_IDS)) return { protocol: "beadaPanel" };
  const named = info.serialNumber === undefined ? undefined : BY_SERIAL_NUMBER.get(info.serialNumber);
  const byIds = BY_USB_IDS.find(([ids]) => hasIds(info, ids))?.[1];
  // Awake, the serial number is the same for every Rev C panel; the USB IDs may still tell the size.
  if (named && byIds?.protocol === "revC") return withKnownSize(named, byIds.size);
  return named ?? byIds ?? null;
}

/**
 * Recognise a display and apply the choice of the user.
 * @param port the device
 * @param choice the setting `displayModel`
 * @returns what is known of it, null when it is no display the app supports
 */
export function matchPanel(port: PortLike, choice: DisplayModel = "auto"): PanelMatch | null {
  const found = identify(port);
  if (choice === "auto" || !found || isUsbPanel(found) || simulatedDisplayOf(port)) return found;
  const { protocol } = found;
  const chosen = CHOICES[choice];
  const family = FAMILIES.find((protocols) => protocols.includes(protocol));
  return !isUsbPanel(chosen) && family?.includes(chosen.protocol) ? { ...found, ...chosen } : found;
}

/**
 * Whether a display is a Rev C panel that is awake.
 * @param panel what is known of it
 * @returns true for such a panel
 */
export function isAwakeRevC(panel: PanelMatch | null): boolean {
  return panel?.protocol === "revC" && !panel.asleep;
}

/**
 * Add the size of a Rev C panel that is known from elsewhere: some name it only while they sleep.
 * @param panel what is known of the panel
 * @param size the size, null or undefined when it is not known
 * @returns the panel; its own size and every other family stay as they are
 */
export function withKnownSize<P extends PanelMatch>(panel: P, size: DisplaySize | null | undefined): P {
  return panel.protocol === "revC" && !panel.size && size ? { ...panel, size } : panel;
}

/**
 * The displays among some devices, the sure matches first.
 * @param ports the devices
 * @returns the devices the app can show a picture on
 */
export function supportedPanels<P extends PortLike>(ports: readonly P[]): P[] {
  const known = ports.filter((port) => !simulatedDisplayOf(port) && identify(port));
  const isSure = (port: P) => !identify(port)?.unsure;
  return [...known.filter(isSure), ...known.filter((port) => !isSure(port))];
}
