/**
 * View model of the LibreHardwareMonitor card: every text and bar value the
 * template shows, derived from the card. Pure and DOM-free, so the template page
 * only writes strings into elements and the logic is unit-tested.
 *
 * Imports from model.ts are type-only, so the template bundle does not pull in zod.
 */

import { LHM_HISTORY_MS, LHM_HISTORY_POINTS } from "./intervals";
import { PLACEHOLDER, formatQuantity, formatPercent, formatTemp } from "../../sourcekit/format";
import {
  NO_EXTRAS,
  SEPARATOR,
  bar,
  details,
  extraStats,
  formatGbPair,
  formatHertz,
  formatRate,
  formatTraffic,
  graphView,
  oneDecimal,
  percentText,
  rateGraphView,
  rateLine,
  stats,
  subBar,
} from "../../sourcekit/meterView";
import type { GraphSpan, ListView, MeterView, RowView } from "../../sourcekit/meterView";
import { graphFrame } from "../../sourcekit/meterView";
import type { RoundMeter, RoundSingle, RoundValue } from "../../sourcekit/roundMeter";
import type {
  LhmCardId,
  LhmCpu,
  LhmDrive,
  LhmGpu,
  LhmHistory,
  LhmRateHistory,
  LhmNetwork,
  LhmOtherAdapter,
  LhmOtherGpu,
  LhmRam,
  LhmStatusCard,
} from "./model";

/** What the whole status card shows. */
export interface LhmStatusView {
  /** Badge state: fresh data or the last good numbers. */
  readonly badge: "live" | "stale";
  readonly badgeText: string;
  /** The cards on the screen, in display order. */
  readonly layout: readonly LhmCardId[];
  readonly cpu: MeterView;
  readonly gpu: MeterView;
  readonly ram: MeterView;
  readonly network: MeterView;
  readonly drives: ListView;
}

/** How far back the graphs reach. */
export const LHM_SPAN: GraphSpan = {
  points: LHM_HISTORY_POINTS,
  text: `${oneDecimal(LHM_HISTORY_MS / 60_000)} min`,
};

/**
 * The CPU card.
 * @param cpu the CPU values, null without a CPU node
 * @param history the load history when the card draws a graph
 * @returns the card texts
 */
function cpuView(cpu: LhmCpu | null, history: LhmHistory | null): MeterView {
  if (cpu === null) {
    return {
      titleText: "CPU",
      tempText: PLACEHOLDER,
      percentText: PLACEHOLDER,
      detailText: PLACEHOLDER,
      bar: bar(null, false),
      ...NO_EXTRAS,
    };
  }
  return {
    titleText: cpu.cores === null ? "CPU" : `CPU${SEPARATOR}${formatQuantity(cpu.cores, "Core", "Cores")}`,
    tempText: formatTemp(cpu.tempC),
    percentText: percentText(cpu.percent),
    detailText: details([
      cpu.clockMhz === null ? null : `${(cpu.clockMhz / 1000).toFixed(2)} GHz`,
      cpu.powerW === null ? null : `${cpu.powerW} W`,
    ]),
    bar: bar(cpu.percent, false),
    sub: null,
    stats: stats([
      ["Clock", cpu.clockMhz === null ? null : formatHertz(cpu.clockMhz)],
      ["Peak", cpu.clockMaxMhz === null ? null : formatHertz(cpu.clockMaxMhz)],
      ["Power", cpu.powerW === null ? null : `${cpu.powerW} W`],
    ]),
    threads: cpu.threads,
    others: [],
    graph: graphView(history, LHM_SPAN),
  };
}

/**
 * One row for a GPU besides the main one.
 * @param gpu the GPU values
 * @returns the row texts
 */
function otherGpuView(gpu: LhmOtherGpu): RowView {
  return {
    nameText: gpu.name,
    tempText: gpu.tempC === null ? "" : formatTemp(gpu.tempC),
    detailText: details([gpu.percent === null ? null : formatPercent(gpu.percent)]),
    bar: bar(gpu.percent, false),
  };
}

/**
 * The GPU card.
 * @param gpu the main GPU, null without one
 * @param history the load history when the card draws a graph
 * @returns the card texts
 */
function gpuView(gpu: LhmGpu | null, history: LhmHistory | null): MeterView {
  if (gpu === null) {
    return {
      titleText: "GPU",
      tempText: PLACEHOLDER,
      percentText: PLACEHOLDER,
      detailText: PLACEHOLDER,
      bar: bar(null, false),
      ...NO_EXTRAS,
    };
  }
  const memory =
    gpu.memUsedMb !== null && gpu.memTotalMb !== null
      ? `${formatGbPair(gpu.memUsedMb / 1024, gpu.memTotalMb / 1024, " / ")} VRAM`
      : null;
  return {
    titleText: `GPU${SEPARATOR}${gpu.name}`,
    tempText: formatTemp(gpu.tempC),
    percentText: percentText(gpu.percent),
    detailText: details([memory]),
    bar: bar(gpu.percent, false),
    sub: subBar(
      "VRAM",
      gpu.memUsedMb === null ? null : gpu.memUsedMb / 1024,
      gpu.memTotalMb === null ? null : gpu.memTotalMb / 1024,
      null,
    ),
    stats: [
      ...stats([
        ["Power", gpu.powerW === null ? null : `${gpu.powerW} W`],
        ["Core", gpu.clockMhz === null ? null : formatHertz(gpu.clockMhz)],
        ["Memory", gpu.memClockMhz === null ? null : formatHertz(gpu.memClockMhz)],
      ]),
      // The second row of tiles, only where the card has the room.
      ...extraStats([
        ["Hot Spot", gpu.hotSpotC === null ? null : formatTemp(gpu.hotSpotC)],
        ["VRAM Temp", gpu.memTempC === null ? null : formatTemp(gpu.memTempC)],
        ["FPS", gpu.fps === null ? null : String(gpu.fps)],
      ]),
    ],
    threads: [],
    others: gpu.others.map(otherGpuView),
    graph: graphView(history, LHM_SPAN),
  };
}

/**
 * The RAM card.
 * @param ram the memory values, null without a memory node
 * @param history the memory in use and the module temperature over time when the card draws a graph
 * @returns the card texts
 */
function ramView(ram: LhmRam | null, history: LhmHistory | null): MeterView {
  if (ram === null) {
    return {
      titleText: "RAM",
      tempText: "",
      percentText: PLACEHOLDER,
      detailText: PLACEHOLDER,
      bar: bar(null, true),
      ...NO_EXTRAS,
    };
  }
  const size =
    ram.usedGb !== null && ram.totalGb !== null ? formatGbPair(ram.usedGb, ram.totalGb, " / ") : null;
  return {
    titleText: "RAM",
    // Most boards do not expose module temperatures: leave the header empty instead of "—".
    tempText: ram.tempC === null ? "" : formatTemp(ram.tempC),
    percentText: percentText(ram.percent),
    detailText: details([size]),
    bar: bar(ram.percent, true),
    sub: subBar("Virtual", ram.virtualUsedGb, ram.virtualTotalGb, ram.virtualPercent),
    stats: stats([
      ["Free", ram.freeGb === null ? null : `${oneDecimal(ram.freeGb)} GB`],
      ["Modules", ram.modules > 0 ? String(ram.modules) : null],
    ]),
    threads: [],
    others: [],
    graph: graphView(history, LHM_SPAN, "Used"),
  };
}

/**
 * One row for a network adapter besides the main one.
 * @param adapter the adapter values
 * @returns the row texts
 */
function otherAdapterView(adapter: LhmOtherAdapter): RowView {
  return {
    nameText: adapter.name,
    tempText: "",
    detailText: rateLine(adapter.downBps, adapter.upBps),
    bar: bar(adapter.percent, false),
  };
}

/**
 * The Network card.
 * @param network the main adapter, null without one
 * @param history the download and upload speed over time when the card draws a graph
 * @returns the card texts
 */
function networkView(network: LhmNetwork | null, history: LhmRateHistory | null): MeterView {
  if (network === null) {
    return {
      titleText: "Network",
      tempText: "",
      percentText: PLACEHOLDER,
      detailText: PLACEHOLDER,
      bar: bar(null, false),
      ...NO_EXTRAS,
    };
  }
  const traffic =
    network.downloadedGb === null && network.uploadedGb === null
      ? null
      : formatTraffic((network.downloadedGb ?? 0) + (network.uploadedGb ?? 0));
  return {
    titleText: `Network${SEPARATOR}${network.name}`,
    tempText: "",
    percentText: percentText(network.percent),
    detailText: rateLine(network.downBps, network.upBps),
    bar: bar(network.percent, false),
    sub: null,
    stats: stats([
      ["Down", network.downBps === null ? null : formatRate(network.downBps)],
      ["Up", network.upBps === null ? null : formatRate(network.upBps)],
      ["Traffic", traffic],
    ]),
    threads: [],
    others: network.others.map(otherAdapterView),
    graph: rateGraphView(history, LHM_SPAN),
  };
}

/**
 * One drive row.
 * @param drive the drive values
 * @returns the row texts
 */
function driveView(drive: LhmDrive): RowView {
  const size =
    drive.usedGb !== null && drive.totalGb !== null ? formatGbPair(drive.usedGb, drive.totalGb, "/") : null;
  return {
    nameText: drive.name,
    tempText: drive.tempC === null ? "" : formatTemp(drive.tempC),
    detailText: details([drive.percent === null ? null : formatPercent(drive.percent), size]),
    bar: bar(drive.percent, true),
  };
}

/**
 * Whether a card can draw a graph: the CPU, GPU, RAM and Network card on the screen. Whether there is room
 * for it depends on the display, which only the page knows (planCards in meterPlan.ts).
 * @param layout the cards on the screen
 * @param card the card in question
 * @returns true when the card is on the screen and has a graph
 */
export function lhmGraphCard(layout: readonly LhmCardId[], card: LhmCardId): boolean {
  return card !== "drives" && layout.includes(card);
}

/**
 * The one card a round display shows alone: the CPU or the GPU, when it is the only chosen card.
 * @param layout the cards the user chose
 * @returns the card, or null for the overview
 */
export function lhmSingleCard(layout: readonly LhmCardId[]): "cpu" | "gpu" | null {
  const [only] = layout;
  return layout.length === 1 && (only === "cpu" || only === "gpu") ? only : null;
}

/**
 * The round view of one card.
 * @param card the status card
 * @param id the card shown alone
 * @returns the view
 */
function roundSingle(card: LhmStatusCard, id: "cpu" | "gpu"): RoundSingle {
  const values = card[id];
  const graph = graphView(card.history[id], LHM_SPAN);
  const tempC = values?.tempC ?? null;
  const clock = values?.clockMhz ?? null;
  return {
    kind: "single",
    name: id.toUpperCase(),
    percent: values?.percent ?? null,
    tempC,
    tempText: tempC === null ? "" : formatTemp(tempC),
    clockText: clock === null ? "" : formatHertz(clock),
    graph:
      graph === null
        ? null
        : {
            viewBox: graphFrame(LHM_SPAN.points).viewBox,
            load: graph.primaryPath,
            temp: graph.secondaryPath,
          },
    stateText: card.stale ? "STALE" : "",
  };
}

/**
 * Build the view of a round display: CPU, GPU and RAM as far as the PC has them, or one of the first two alone.
 * @param card the card
 * @param layout the cards the user chose
 * @returns the view
 */
export function buildLhmRound(card: LhmStatusCard, layout: readonly LhmCardId[]): RoundMeter {
  const single = lhmSingleCard(layout);
  if (single !== null) return roundSingle(card, single);
  const rows = (["cpu", "gpu", "ram"] as const).flatMap((id): RoundValue[] => {
    const ring = card.rings[id];
    if (ring === null || (ring.percent === null && ring.tempC === null)) return [];
    const note = ring.tempC === null ? "" : formatTemp(ring.tempC);
    return [{ name: id.toUpperCase(), percent: ring.percent, note }];
  });
  return { kind: "overview", rows, issuesText: "", stateText: card.stale ? "STALE" : "" };
}

/**
 * Build the view model of the status card.
 * @param card the card
 * @param layout the cards on the screen
 * @returns every text and bar value of the page
 */
export function buildLhmStatusView(card: LhmStatusCard, layout: readonly LhmCardId[]): LhmStatusView {
  return {
    badge: card.stale ? "stale" : "live",
    badgeText: card.stale ? "STALE" : "LIVE",
    layout,
    cpu: cpuView(card.cpu, lhmGraphCard(layout, "cpu") ? card.history.cpu : null),
    gpu: gpuView(card.gpu, lhmGraphCard(layout, "gpu") ? card.history.gpu : null),
    ram: ramView(card.ram, lhmGraphCard(layout, "ram") ? card.history.ram : null),
    network: networkView(card.network, lhmGraphCard(layout, "network") ? card.history.network : null),
    drives: {
      countText:
        card.drives.length === 0 ? "No drives" : formatQuantity(card.drives.length, "Drive", "Drives"),
      rows: card.drives.map(driveView),
    },
  };
}
