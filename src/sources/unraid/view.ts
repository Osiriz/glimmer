/**
 * View model of the Unraid status card: every text, bar value and level the
 * template shows, derived from the card and the current time. Pure and DOM-free,
 * so the template page only writes strings into elements and the logic is
 * unit-tested.
 *
 * Imports from model.ts are type-only, so the template bundle does not pull in zod.
 */

import {
  PLACEHOLDER,
  clampPercent,
  formatQuantity,
  formatPercent,
  formatTemp,
  usageLevel,
} from "../../sourcekit/format";
import { formatBytes, formatCapacityPair, formatRatio, formatUptime } from "./format";
import type { UsageLevel } from "../../sourcekit/format";
import type { CapacityCard, RunningCard, StatusCard, UnraidHealth } from "./model";

/** Shown instead of the server name when the API reports none. */
const FALLBACK_HOSTNAME = "Unraid";
/** Sub text of a tile whose section is missing. */
const NO_DATA = "No data";

/** A usage bar: its fill width and colour level. */
export interface BarView {
  /** Bar fill, 0–100. */
  readonly percent: number;
  readonly level: UsageLevel;
}

/** What the header badge shows. */
export interface BadgeView {
  /** Stable code of the state, drives the colours. */
  readonly state: UnraidHealth;
  readonly text: string;
}

/** What the CPU card shows. */
export interface CpuView extends BarView {
  /** Big percentage ("—" when the section is missing). */
  readonly percentText: string;
  readonly tempText: string;
  readonly threadsText: string;
}

/** What the RAM card shows. */
export interface RamView extends BarView {
  readonly percentText: string;
  readonly totalText: string;
  readonly usedText: string;
}

/** One capacity block of the storage card (array or cache pool). */
export interface PoolView extends BarView {
  /** For example "Array · 6 Disks". */
  readonly labelText: string;
  /** For example "28.4 / 40 TB (71%)". */
  readonly sizeText: string;
}

/** What the storage card shows. */
export interface StorageView {
  /** Parity state in the card header. */
  readonly parityText: string;
  readonly array: PoolView;
  /** Null when the server has no cache pool: the block is hidden. */
  readonly cache: PoolView | null;
  /** The further cache pools. */
  readonly morePools: readonly PoolView[];
  /** The temperature of every data disk ("—" when spun down). */
  readonly diskTemps: readonly string[];
  readonly avgTempText: string;
  /** Whether the array is started. */
  readonly arrayStateText: string;
}

/** One of the three small tiles (Docker, VMs, uptime). */
export interface TileView {
  readonly valueText: string;
  readonly subText: string;
}

/** What the whole status card shows. */
export interface StatusView {
  /** True when the numbers may be outdated (a "stale" marker is shown). */
  readonly stale: boolean;
  readonly hostname: string;
  /** Empty when the version is unknown. */
  readonly versionText: string;
  readonly badge: BadgeView;
  readonly cpu: CpuView;
  readonly ram: RamView;
  readonly storage: StorageView;
  readonly docker: TileView;
  readonly vms: TileView;
  readonly uptime: TileView;
}

/**
 * Bar values for a usage percentage.
 * @param percent the usage in percent
 * @returns the clamped fill width and its colour level
 */
function bar(percent: number): BarView {
  const clamped = clampPercent(percent);
  return { percent: clamped, level: usageLevel(clamped) };
}

/**
 * Header badge of the array state.
 * @param health the overall health
 * @param progress the parity check progress in percent, null when unknown
 * @returns the state code and its text
 */
function buildBadge(health: UnraidHealth, progress: number | null): BadgeView {
  switch (health) {
    case "ok":
      return { state: health, text: "Array OK" };
    case "checking":
      return { state: health, text: progress === null ? "Parity check" : `Parity check ${progress}%` };
    case "attention":
      return { state: health, text: "Needs attention" };
    case "stopped":
      return { state: health, text: "Array stopped" };
  }
}

/**
 * Parity text of the storage card header.
 * @param health the overall health
 * @param progress the parity check progress in percent, null when unknown
 * @returns the text
 */
function parityText(health: UnraidHealth, progress: number | null): string {
  switch (health) {
    case "ok":
      return "Parity valid";
    case "checking":
      return progress === null ? "Checking" : `Checking ${progress}%`;
    case "attention":
      return "Check disks";
    case "stopped":
      return "Stopped";
  }
}

/**
 * Size text and bar of a capacity block.
 * @param capacity the used/total sizes and the percentage
 * @returns the size text ("28.4 / 40 TB (71%)") and the bar values
 */
function pool(capacity: CapacityCard): Pick<PoolView, "sizeText" | "percent" | "level"> {
  return {
    sizeText: `${formatCapacityPair(capacity.usedBytes, capacity.totalBytes)} (${formatPercent(capacity.percent)})`,
    ...bar(capacity.percent),
  };
}

/**
 * The block of a cache pool.
 * @param cache the pool
 * @returns the label, size text and bar values
 */
function cachePool(cache: NonNullable<StatusCard["cache"]>): PoolView {
  const label = cache.label.trim();
  return {
    // "cache" is Unraid's default pool name: do not repeat it.
    labelText: label === "" || label.toLowerCase() === "cache" ? "Cache" : `Cache · ${label}`,
    ...pool(cache),
  };
}

/**
 * One tile of a running/total pair.
 * @param card the pair, null when the section is missing
 * @returns the tile texts
 */
function runningTile(card: RunningCard | null): TileView {
  if (card === null) return { valueText: PLACEHOLDER, subText: NO_DATA };
  return { valueText: formatRatio(card.running, card.total), subText: "Running" };
}

/**
 * Array state word of the storage footer.
 * @param health the overall health
 * @param known whether the array section is present
 * @returns the text, or the placeholder when the array is unknown
 */
function arrayState(health: UnraidHealth, known: boolean): string {
  if (!known) return PLACEHOLDER;
  return health === "stopped" ? "Stopped" : "Started";
}

/**
 * Derive the texts of the status card.
 * @param card the status card
 * @param now the current time (epoch ms), for the uptime
 * @returns the view model
 */
export function buildStatusView(card: StatusCard, now: number): StatusView {
  const { cpu, ram, array, cache } = card;
  const hostname = card.hostname.trim();
  return {
    stale: card.stale,
    hostname: hostname === "" ? FALLBACK_HOSTNAME : hostname,
    versionText: card.version === null || card.version.trim() === "" ? "" : `v${card.version.trim()}`,
    badge: buildBadge(card.health, card.parityProgress),
    cpu: {
      percentText: cpu === null ? PLACEHOLDER : formatPercent(cpu.percent),
      tempText: formatTemp(cpu?.tempC ?? null),
      threadsText: cpu?.threads == null ? PLACEHOLDER : formatQuantity(cpu.threads, "Thread", "Threads"),
      ...bar(cpu?.percent ?? 0),
    },
    ram: {
      percentText: ram === null ? PLACEHOLDER : formatPercent(ram.percent),
      totalText: ram === null ? PLACEHOLDER : formatBytes(ram.totalBytes),
      usedText: ram === null ? PLACEHOLDER : formatBytes(ram.usedBytes),
      ...bar(ram?.percent ?? 0),
    },
    storage: {
      parityText: parityText(card.health, card.parityProgress),
      array: {
        labelText: array === null ? "Array" : `Array · ${formatQuantity(array.disks, "Disk", "Disks")}`,
        ...(array === null ? { sizeText: PLACEHOLDER, ...bar(0) } : pool(array)),
      },
      cache: cache === null ? null : cachePool(cache),
      morePools: card.morePools.map(cachePool),
      diskTemps: (array?.temps ?? []).map((temp) => formatTemp(temp)),
      avgTempText: formatTemp(array?.avgTempC ?? null),
      arrayStateText: arrayState(card.health, array !== null),
    },
    docker: runningTile(card.docker),
    vms: runningTile(card.vms),
    uptime:
      card.bootTimeMs === null
        ? { valueText: PLACEHOLDER, subText: NO_DATA }
        : { valueText: formatUptime(card.bootTimeMs, now), subText: "Online" },
  };
}

/**
 * The number of columns for the disks: all in one row if they fit, else the full number of columns or one less,
 * whichever leaves fewer empty places in the last row.
 * @param count the number of disks (at least 1)
 * @param most how many columns fit
 * @returns the number of columns
 */
export function diskColumns(count: number, most: number): number {
  if (count <= most) return count;
  const fewer = Math.max(1, most - 1);
  const empty = (columns: number): number => (columns - (count % columns)) % columns;
  return empty(fewer) < empty(most) ? fewer : most;
}
