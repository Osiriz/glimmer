/**
 * What the app remembers about the last transfers to the display, for the transfer chart under the preview:
 * one record per transfer (a full frame, a set of changed regions, or a failed attempt), a short ring of them,
 * and the pure decisions the chart needs (bar height, throughput, summary, texts). The panel never answers, so
 * every number here is measured on the host side: the bytes handed to the serial port and the time the write took.
 */

import { formatNumber, t, tn } from "../i18n/translate";
import type { DisplaySize, PanelCapabilities } from "./panelDriver";
import { BYTES_PER_PIXEL } from "./panelDriver";

/**
 * The bytes a full frame costs: every pixel of the display and the overhead of one rectangle (the same in both orientations).
 * A panel that takes compressed pictures needs fewer.
 * @param size the size of the display
 * @param capabilities the pixel format and the overhead of the panel
 * @returns the bytes of one full-frame transfer
 */
export function fullFrameBytes(
  size: DisplaySize,
  capabilities: Pick<PanelCapabilities, "pixelFormat" | "rectOverheadBytes">,
): number {
  return (
    size.width * size.height * BYTES_PER_PIXEL[capabilities.pixelFormat] + capabilities.rectOverheadBytes
  );
}

/** How many transfers the chart shows. */
export const MAX_TRANSFERS = 30;
/** The bottom of the chart's logarithmic axis, in bytes. */
const AXIS_MIN_BYTES = 100;
/** The top of the chart's logarithmic axis, in bytes (a little above a full frame). */
const AXIS_MAX_BYTES = 400_000;

/** What a transfer was: changed regions, a whole frame, or an attempt that threw. */
export type TransferKind = "region" | "full" | "failed";

/** A rectangle of the frame in pixels, as one bitmap command addressed it. */
export interface TransferArea {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** One transfer to the display. */
export interface TransferRecord {
  readonly kind: TransferKind;
  /** How many bitmap commands (rectangles) it consisted of. */
  readonly rects: number;
  /** Bytes on the wire, as the driver reports them. For a failed attempt, what it had started. */
  readonly bytes: number;
  /** How long the writes took, in milliseconds (until the error for a failed attempt). */
  readonly ms: number;
  /** When it ended, as a timestamp in milliseconds. */
  readonly at: number;
}

/** A transfer of changed regions that is about to be written: where they are, for the overlay on the preview. */
export interface TransferStart {
  readonly areas: readonly TransferArea[];
  /** The size of the frame the areas refer to, in pixels (it follows the orientation). */
  readonly frame: { readonly w: number; readonly h: number };
}

/** The last transfers, oldest first, and the listeners that want to know about a new one (or the start of one). */
export class TransferHistory {
  private readonly records: TransferRecord[] = [];
  private readonly listeners = new Set<() => void>();
  private readonly startListeners = new Set<(start: TransferStart) => void>();

  /**
   * Tell the start listeners that changed regions are about to be written. This happens when the diff is known,
   * not when the (slow) writes have ended, so the overlay on the preview keeps in step with the picture.
   * @param start the regions about to be sent
   */
  begin(start: TransferStart): void {
    for (const listener of this.startListeners) listener(start);
  }

  /**
   * Ask to be told when a transfer of regions starts.
   * @param listener called with the regions about to be sent
   * @returns a function that removes the listener again
   */
  subscribeStart(listener: (start: TransferStart) => void): () => void {
    this.startListeners.add(listener);
    return () => {
      this.startListeners.delete(listener);
    };
  }

  /**
   * Remember a transfer; the oldest one drops out once there are more than {@link MAX_TRANSFERS}.
   * @param record the transfer that just ended
   */
  record(record: TransferRecord): void {
    this.records.push(record);
    if (this.records.length > MAX_TRANSFERS) this.records.shift();
    for (const listener of this.listeners) listener();
  }

  /** @returns the remembered transfers, oldest first (do not change the array) */
  list(): readonly TransferRecord[] {
    return this.records;
  }

  /**
   * Ask to be told after every new record.
   * @param listener called after each record
   * @returns a function that removes the listener again
   */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

/**
 * The height of a bar on the chart's logarithmic axis (100 B at the bottom, 400 KB at the top), so a small
 * region next to a full frame is still visible.
 * @param bytes the size of the transfer in bytes
 * @returns a number from 0 (bottom) to 1 (top)
 */
export function barFraction(bytes: number): number {
  const low = Math.log10(AXIS_MIN_BYTES);
  const fraction = (Math.log10(Math.max(bytes, AXIS_MIN_BYTES)) - low) / (Math.log10(AXIS_MAX_BYTES) - low);
  return Math.min(1, fraction);
}

/** A box of the overlay on the preview, in percent of the frame. */
export interface OverlayBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The boxes the overlay flashes for a transfer of regions, as percentages of the frame, so they fit the
 * preview at any scale.
 * @param start the regions about to be sent
 * @returns one box per area; none for an empty frame
 */
export function overlayBoxes(start: TransferStart): OverlayBox[] {
  const { w, h } = start.frame;
  if (w <= 0 || h <= 0) return [];
  return start.areas.map((area) => ({
    left: (area.x / w) * 100,
    top: (area.y / h) * 100,
    width: (area.w / w) * 100,
    height: (area.h / h) * 100,
  }));
}

/**
 * The throughput of one transfer.
 * @param record the transfer
 * @returns kilobytes (1000 bytes) per second, rounded; null for a failed attempt or a transfer that took no time
 */
export function throughputKBs(record: TransferRecord): number | null {
  if (record.kind === "failed" || record.ms <= 0) return null;
  return Math.round(record.bytes / record.ms);
}

/**
 * The newest transfer that succeeded.
 * @param records the remembered transfers, oldest first
 * @returns that transfer, or null when there is none
 */
export function lastSuccessful(records: readonly TransferRecord[]): TransferRecord | null {
  return records.findLast((record) => record.kind !== "failed") ?? null;
}

/** The counts above the chart and the saving under it. */
export interface TransferSummary {
  readonly regions: number;
  readonly full: number;
  readonly failed: number;
  /** How many percent of the bytes were saved against sending a full frame every time; null without a successful transfer. */
  readonly savedPercent: number | null;
}

/**
 * Count the transfers by kind and work out what the diff saved.
 * @param records the remembered transfers
 * @param fullFrame the bytes of one full frame of the display (see fullFrameBytes)
 * @returns the counts and the saving
 */
export function summarizeTransfers(records: readonly TransferRecord[], fullFrame: number): TransferSummary {
  const count = (kind: TransferKind) => records.filter((record) => record.kind === kind).length;
  const succeeded = records.filter((record) => record.kind !== "failed");
  const sent = succeeded.reduce((sum, record) => sum + record.bytes, 0);
  const savedPercent =
    succeeded.length === 0
      ? null
      : Math.max(0, Math.round((1 - sent / (succeeded.length * fullFrame)) * 100));
  return { regions: count("region"), full: count("full"), failed: count("failed"), savedPercent };
}

/**
 * Whole seconds since a moment.
 * @param at the moment, as a timestamp in milliseconds
 * @param now the current time, as a timestamp in milliseconds
 * @returns the rounded seconds, never negative
 */
export function ageSeconds(at: number, now: number): number {
  return Math.max(0, Math.round((now - at) / 1000));
}

/**
 * An age as text.
 * @param seconds the age in whole seconds
 * @returns for example "5 s ago" or "2 min ago" (in the language of the app)
 */
export function formatAge(seconds: number): string {
  return seconds < 60
    ? t("transfer.agoSeconds", { n: seconds })
    : t("transfer.agoMinutes", { n: Math.floor(seconds / 60) });
}

/**
 * A size in bytes as text.
 * @param bytes the number of bytes
 * @returns for example "5,126 B"
 */
export function formatBytes(bytes: number): string {
  return `${formatNumber(bytes)} B`;
}

/**
 * A duration as text.
 * @param ms the duration in milliseconds
 * @returns milliseconds below one second, otherwise seconds with one decimal
 */
export function formatDuration(ms: number): string {
  return ms >= 1000 ? `${formatNumber(ms / 1000, 1)} s` : `${Math.round(ms)} ms`;
}

/**
 * The Speed column of the telemetry: the throughput of a transfer (the latest, or the one under the pointer).
 * @param record the transfer to show, or null when there is none yet
 * @returns for example "125 KB/s", or a dash when no rate is known
 */
export function describeThroughput(record: TransferRecord | null): string {
  const rate = record === null ? null : throughputKBs(record);
  return rate === null ? "—" : `${rate} KB/s`;
}

/** The texts of the tooltip of one bar. */
export interface TransferDescription {
  readonly title: string;
  readonly size: string;
  readonly timing: string;
  readonly age: string;
}

/**
 * The tooltip of one bar.
 * @param record the transfer
 * @param age how long ago it ended, in whole seconds
 * @param fullFrame the bytes of one full frame of the display (see fullFrameBytes)
 * @returns the four lines of the tooltip
 */
export function describeTransfer(
  record: TransferRecord,
  age: number,
  fullFrame: number,
): TransferDescription {
  const rate = throughputKBs(record);
  const share = formatNumber((record.bytes / fullFrame) * 100, 1);
  const titles: Record<TransferKind, string> = {
    full: t("transfer.tipFull"),
    failed: t("transfer.tipFailed"),
    region: tn("transfer.tipRegion", record.rects),
  };
  return {
    title: titles[record.kind],
    size: record.kind === "region" ? `${formatBytes(record.bytes)} · ${share} %` : formatBytes(record.bytes),
    timing:
      record.kind === "failed"
        ? t("transfer.stopped", { duration: formatDuration(record.ms) })
        : `${formatDuration(record.ms)}${rate === null ? "" : ` · ${rate} KB/s`}`,
    age: formatAge(age),
  };
}
