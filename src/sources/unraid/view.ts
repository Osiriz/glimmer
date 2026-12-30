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
import { arcPath, ROUND_TRACK } from "../../sourcekit/roundShapes";
import { roundRowTop } from "../../sourcekit/roundMeter";
import type { RoundStroke } from "../../sourcekit/roundShapes";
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

/** A CPU, RAM or array row of the round view. */
export interface UnraidRoundRow {
  readonly name: string;
  readonly percent: number;
  readonly note: string;
  readonly color: string;
  readonly top: number;
}

/** The health state shown in the round footer. */
export type UnraidRoundState = UnraidHealth | "stale" | "unavailable" | "docker-unavailable";

/** The round view of the status card, derived from the normal view model. */
export interface UnraidRoundView {
  readonly rows: readonly UnraidRoundRow[];
  readonly strokes: readonly RoundStroke[];
  readonly statusText: string;
  readonly statusState: UnraidRoundState;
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
 * Used capacity from the pair shown by the normal view.
 * @param sizeText the capacity pair and percentage
 * @returns the used value with its unit, or an empty string when absent
 */
function usedCapacityText(sizeText: string): string {
  if (sizeText === PLACEHOLDER) return "";
  const pair = sizeText.replace(/ \(.*$/, "");
  const [used = "", total = ""] = pair.split(" / ");
  const unit = total.match(/[A-Z]+$/)?.[0] ?? "";
  return /[A-Z]+$/.test(used) || unit === "" ? used : `${used} ${unit}`;
}

/**
 * Build the status page's round view.
 * @param view the status view
 * @returns the texts, state and ring strokes
 */
export function buildUnraidRoundView(view: StatusView): UnraidRoundView {
  const candidates = [
    {
      name: "CPU",
      percent: view.cpu.percentText === PLACEHOLDER ? null : view.cpu.percent,
      note: view.cpu.tempText === PLACEHOLDER ? "" : view.cpu.tempText,
      color: "#ff8c2f",
      radius: 227,
    },
    {
      name: "RAM",
      percent: view.ram.percentText === PLACEHOLDER ? null : view.ram.percent,
      note: view.ram.usedText === PLACEHOLDER ? "" : view.ram.usedText,
      color: "#38bdf8",
      radius: 208,
    },
    {
      name: "Array",
      percent: view.storage.array.sizeText === PLACEHOLDER ? null : view.storage.array.percent,
      note:
        view.storage.avgTempText === PLACEHOLDER
          ? usedCapacityText(view.storage.array.sizeText)
          : view.storage.avgTempText,
      color: "#4ade80",
      radius: 189,
    },
  ];
  const availableRows = candidates.flatMap((candidate) =>
    candidate.percent === null ? [] : [{ ...candidate, percent: candidate.percent }],
  );
  const rows = availableRows.map((row, index): UnraidRoundRow => ({
    name: row.name,
    percent: row.percent,
    note: row.note,
    color: row.color,
    top: roundRowTop(index, availableRows.length, true),
  }));
  const strokes = candidates.flatMap((candidate): RoundStroke[] => {
    if (candidate.percent === null) return [];
    const ring: RoundStroke[] = [{ d: arcPath(candidate.radius, 0, 360), color: ROUND_TRACK, width: 14 }];
    if (candidate.percent > 0) {
      ring.push({
        d: arcPath(candidate.radius, 0, 3.6 * candidate.percent),
        color: candidate.color,
        width: 14,
      });
    }
    return ring;
  });

  let statusText: string;
  let statusState: UnraidRoundState;
  if (view.stale) {
    statusText = view.badge.state === "ok" ? "STALE" : `STALE · ${view.badge.text}`;
    statusState = "stale";
  } else if (view.badge.state !== "ok") {
    statusText = view.badge.text;
    statusState = view.badge.state;
  } else if (view.storage.array.sizeText === PLACEHOLDER) {
    statusText = "Array unavailable";
    statusState = "unavailable";
  } else if (view.docker.valueText === PLACEHOLDER) {
    statusText = "Docker unavailable";
    statusState = "docker-unavailable";
  } else {
    statusText = `Docker ${view.docker.valueText}`;
    statusState = "ok";
  }
  return { rows, strokes, statusText, statusState };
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
