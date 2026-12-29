/**
 * Records what a problem report says about the display and its connection; one instance per variant. The wiring calls it
 * as a connection goes on, and it keeps the last display after a loss: a report is usually made when nothing is connected.
 */

import type { DisplaySize, PanelCapabilities } from "../display/panelDriver";
import type { TransferRecord } from "../display/transferHistory";
import {
  PANEL_SIDE_MAX,
  SEEN_DEVICES_MAX,
  formatUsbIds,
  type ConnectionFactsReport,
  type ConnectionStep,
  type DisplayFacts,
  type FactsSnapshot,
  type FailureCode,
  type PictureFacts,
  type SeenDevice,
} from "./displayFacts";

/** What is known of a display when it is found. */
export type FoundDisplay = Pick<DisplayFacts, "ids" | "way" | "protocol">;

/**
 * A side of a panel within what the report takes.
 * @param value the number of pixels
 * @returns a whole number from 1 to the longest side
 */
function side(value: number): number {
  return Math.min(PANEL_SIDE_MAX, Math.max(1, Math.round(value)));
}

/**
 * The order of the devices: the ignored ones come last.
 * @param device the device
 * @returns 1 for an ignored device, else 0
 */
function rank(device: SeenDevice): number {
  return device.verdict === "ignored" ? 1 : 0;
}

/** The record of one connection. */
export class ConnectionFacts {
  private readonly now: () => number;
  private display: DisplayFacts | null = null;
  /** Whether the connection is still about that display; a report keeps it after the connection was closed. */
  private present = false;
  private currentStep: ConnectionStep = "open";
  private connection: ConnectionFactsReport = {
    state: "idle",
    connectedSince: null,
    losses: 0,
    reconnects: 0,
    lastFailure: null,
  };
  private pictures: PictureFacts = { sent: 0, failed: 0, retried: 0, lastBytes: null, lastMs: null };
  private devices: SeenDevice[] = [];
  /** A loss that no connection has made up for yet. */
  private lossPending = false;

  /** @param now the clock, in milliseconds since 1970 */
  constructor(now: () => number) {
    this.now = now;
  }

  /**
   * A display was found and is about to be opened. The same display keeps the size it told before.
   * @param display what is known of it
   */
  found(display: FoundDisplay): void {
    const last = this.display;
    const same =
      last !== null &&
      last.way === display.way &&
      last.protocol === display.protocol &&
      last.ids?.vendor === display.ids?.vendor &&
      last.ids?.product === display.ids?.product;
    this.display = {
      ids: display.ids === null ? null : { vendor: display.ids.vendor, product: display.ids.product },
      way: display.way,
      protocol: display.protocol,
      width: same ? last.width : null,
      height: same ? last.height : null,
      capabilities: same ? last.capabilities : null,
    };
    this.present = true;
    this.currentStep = "open";
    this.connection.state = "connecting";
  }

  /**
   * The connection reached a step.
   * @param step the step that begins
   */
  step(step: ConnectionStep): void {
    this.currentStep = step;
    if (step !== "running") this.connection.state = "connecting";
  }

  /**
   * The panel told its size.
   * @param size the size in portrait
   * @param capabilities what it can do
   */
  sized(size: DisplaySize, capabilities: PanelCapabilities): void {
    if (!this.display) return;
    const { dimming, reset, partial, pixelFormat } = capabilities;
    this.display.width = side(size.width);
    this.display.height = side(size.height);
    this.display.capabilities = { dimming, reset, partial, pixelFormat };
  }

  /** The display is connected. */
  connected(): void {
    if (this.lossPending) this.connection.reconnects++;
    this.lossPending = false;
    // Running only once a picture has arrived.
    this.currentStep = "firstFrame";
    this.connection.state = "connected";
    this.connection.connectedSince = this.now();
  }

  /**
   * A connect or the connection failed, in the step that was reached last.
   * @param code why
   */
  failed(code: FailureCode): void {
    this.connection.state = "failed";
    this.connection.connectedSince = null;
    this.connection.lastFailure = { code, step: this.currentStep, at: this.now() };
  }

  /** The connection was lost; several reports of one loss count once. */
  lost(): void {
    if (!this.lossPending) this.connection.losses++;
    this.lossPending = true;
    this.connection.state = "lost";
    this.connection.connectedSince = null;
  }

  /** The connection was closed on purpose: it is no loss, and no reconnect follows from it. */
  closed(): void {
    this.present = false;
    this.lossPending = false;
    this.connection.state = "idle";
    this.connection.connectedSince = null;
  }

  /**
   * A transfer ended.
   * @param record the transfer
   */
  transfer(record: Pick<TransferRecord, "kind" | "bytes" | "ms">): void {
    if (record.kind === "failed") {
      this.pictures.failed++;
      return;
    }
    if (this.currentStep === "firstFrame") this.currentStep = "running";
    this.pictures.sent++;
    this.pictures.lastBytes = Math.max(0, Math.round(record.bytes));
    this.pictures.lastMs = Math.max(0, Math.round(record.ms));
  }

  /** A write is tried again. */
  retried(): void {
    this.pictures.retried++;
  }

  /**
   * The devices that were looked at; they replace the earlier ones. When there are too many, the ignored ones go first.
   * @param devices the devices
   */
  seen(devices: readonly SeenDevice[]): void {
    this.devices = devices
      .toSorted((a, b) => rank(a) - rank(b))
      .slice(0, SEEN_DEVICES_MAX)
      .map(({ ids, way, verdict }) => ({ ids: ids === null ? null : { ...ids }, way, verdict }));
  }

  /** @returns the USB IDs of the display the connection is about, null without one or once it was closed on purpose */
  currentIds(): DisplayFacts["ids"] {
    return this.present ? (this.display?.ids ?? null) : null;
  }

  /** @returns the display that was found last; without one, a seen display that is not supported */
  private shown(): DisplayFacts | null {
    if (this.display) return this.display;
    const device = this.devices.find(({ verdict }) => verdict === "unsupported");
    if (!device) return null;
    const { ids, way } = device;
    return { ids, way, protocol: null, width: null, height: null, capabilities: null };
  }

  /** @returns a copy of everything recorded so far */
  snapshot(): FactsSnapshot {
    return structuredClone({
      display: this.shown(),
      connection: this.connection,
      pictures: this.pictures,
      seen: this.devices,
    });
  }

  /** @returns protocol, USB IDs (or way) and step, for a log line, for example `revA, USB 1a86:5722, step open` */
  label(): string {
    const display = this.shown();
    const device = !display
      ? ["no display"]
      : [
          display.protocol ?? "unsupported",
          display.ids === null ? display.way : `USB ${formatUsbIds(display.ids)}`,
        ];
    return [...device, `step ${this.currentStep}`].join(", ");
  }
}
