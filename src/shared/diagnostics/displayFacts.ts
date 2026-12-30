/**
 * What a problem report says about the displays and the connection, as Zod schemas: the renderer sends it to the main
 * process. Only enums, booleans and bounded integers, never free text, so that no serial number, path or name can get
 * into the report this way.
 */

import * as z from "zod";
import { PANEL_PROTOCOLS, type PanelProtocol } from "../display/panelModels";
import { CONNECT_FAILURES } from "../display/serialErrors";

/** The most devices the report lists. */
export const SEEN_DEVICES_MAX = 16;

/** The longest side of a panel that is taken. */
export const PANEL_SIDE_MAX = 10_000;

/** The largest moment a `Date` can hold, in milliseconds. */
export const TIME_MAX = 8_640_000_000_000_000;

/** The USB vendor and product ID of a device. */
export const UsbIdsSchema = z.strictObject({
  vendor: z.number().int().min(0).max(0xffff),
  product: z.number().int().min(0).max(0xffff),
});

/** How a display is reached. */
export const DisplayWaySchema = z.enum(["serial", "usb", "hid", "simulated"]);

/** The display that was found last. */
export const DisplayFactsSchema = z.strictObject({
  ids: UsbIdsSchema.nullable(),
  way: DisplayWaySchema,
  /** Null for a display that is not supported. */
  protocol: z.enum(PANEL_PROTOCOLS).nullable(),
  /** The size in portrait, null before it is known. */
  width: z.number().int().min(1).max(PANEL_SIDE_MAX).nullable(),
  height: z.number().int().min(1).max(PANEL_SIDE_MAX).nullable(),
  /** What the panel can do, null before it is known. */
  capabilities: z
    .strictObject({
      dimming: z.boolean(),
      reset: z.boolean(),
      partial: z.boolean(),
      pixelFormat: z.enum(["rgb565", "rgba"]),
    })
    .nullable(),
});
export type DisplayFacts = z.infer<typeof DisplayFactsSchema>;
export type DisplayWay = z.infer<typeof DisplayWaySchema>;

/** Where a connection stands. */
export const CONNECTION_STATES = ["idle", "connecting", "connected", "lost", "failed"] as const;

/** The step of a connection a failure happened in. */
export const CONNECTION_STEPS = ["open", "greeting", "init", "firstFrame", "running"] as const;
export type ConnectionStep = (typeof CONNECTION_STEPS)[number];

/** Why a connection failed: the kinds of the app (`ConnectFailure`) and the error states of the server. */
export const FAILURE_CODES = [
  ...CONNECT_FAILURES,
  "missing",
  "locked",
  "notASerialPort",
  "noPermission",
  "error",
] as const;
export type FailureCode = (typeof FAILURE_CODES)[number];

/** A moment in milliseconds since 1970. */
const TimeSchema = z.number().int().min(0).max(TIME_MAX);

/** A number of events. */
const CountSchema = z.number().int().min(0);

/** The connection to the display since the start. */
export const ConnectionFactsReportSchema = z.strictObject({
  state: z.enum(CONNECTION_STATES),
  connectedSince: TimeSchema.nullable(),
  losses: CountSchema,
  reconnects: CountSchema,
  lastFailure: z
    .strictObject({ code: z.enum(FAILURE_CODES), step: z.enum(CONNECTION_STEPS), at: TimeSchema })
    .nullable(),
});
export type ConnectionFactsReport = z.infer<typeof ConnectionFactsReportSchema>;

/** The pictures that went to the display since the start. */
export const PictureFactsSchema = z.strictObject({
  sent: CountSchema,
  failed: CountSchema,
  retried: CountSchema,
  /** Size and duration of the last transfer that succeeded. */
  lastBytes: CountSchema.nullable(),
  lastMs: CountSchema.nullable(),
});
export type PictureFacts = z.infer<typeof PictureFactsSchema>;

/** A device that could be a display, and what is done with it. */
export const SeenDeviceSchema = z.strictObject({
  ids: UsbIdsSchema.nullable(),
  way: DisplayWaySchema,
  verdict: z.enum(["used", "available", "unsupported", "ignored", "noAccess"]),
});
export type SeenDevice = z.infer<typeof SeenDeviceSchema>;

/** Everything about the display that the report holds. */
export const FactsSnapshotSchema = z.strictObject({
  display: DisplayFactsSchema.nullable(),
  connection: ConnectionFactsReportSchema,
  pictures: PictureFactsSchema,
  seen: z.array(SeenDeviceSchema).max(SEEN_DEVICES_MAX),
});
export type FactsSnapshot = z.infer<typeof FactsSnapshotSchema>;

/** A protocol of the displays, in words. */
const PROTOCOL_NAMES: Readonly<Record<PanelProtocol, string>> = {
  revA: 'Turing 3.5" (Rev. A) or compatible',
  revB: "XuanFang (Rev. B)",
  revC: "Turing (Rev. C)",
  revD: "Kipye Qiye (Rev. D)",
  weAct: "WeAct Studio",
  turingUsb: "USB display, Win207 protocol (Turing/TURZX or Lian Li)",
  beadaPanel: "BeadaPanel",
  trofeo: "Thermalright HID display",
  thermaltake: "Thermaltake 6-inch LCD display",
  coolerMaster: "Cooler Master 6-inch LCD display",
  aigo: "AIGO case screen (HID)",
  corsair: "Corsair LCD cap (coolers and water blocks)",
};

/**
 * Whether the support for a display is experimental.
 * @param display the display
 * @returns true for every protocol but Rev A
 */
export function isExperimental(display: { readonly protocol: PanelProtocol }): boolean {
  return display.protocol !== "revA";
}

/**
 * USB IDs as text.
 * @param ids vendor and product ID
 * @returns for example `1a86:5722`
 */
export function formatUsbIds(ids: z.infer<typeof UsbIdsSchema>): string {
  return [ids.vendor, ids.product].map((id) => id.toString(16).padStart(4, "0")).join(":");
}

/**
 * The name of a display for the report and the issue: a fixed text per protocol, its size and IDs. It never holds what the
 * device says about itself, which may be a serial number.
 * @param display the display, null when none was found
 * @returns the name
 */
export function displayName(display: DisplayFacts | null): string {
  if (!display) return "no display found";
  const { width, height, ids } = display;
  return [
    display.protocol === null
      ? "Unsupported display"
      : display.way === "simulated"
        ? "Simulated display"
        : PROTOCOL_NAMES[display.protocol],
    ...(width === null || height === null ? [] : [`${width}x${height}`]),
    ...(ids === null ? [] : [`USB ${formatUsbIds(ids)}`]),
  ].join(", ");
}
