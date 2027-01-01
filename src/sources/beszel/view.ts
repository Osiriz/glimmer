/**
 * View model of the Beszel card: every text and bar value the page shows, derived from the card. Pure and DOM-free, so
 * the page only writes strings into elements and the logic is unit-tested.
 *
 * Imports from model.ts are type-only, so the template bundle does not pull in zod.
 */

import { PLACEHOLDER, formatPercent, formatQuantity, formatTemp } from "../../sourcekit/format";
import {
  NO_EXTRAS,
  SEPARATOR,
  bar,
  details,
  extraStats,
  formatGbPair,
  formatRate,
  formatTraffic,
  graphView,
  oneDecimal,
  percentText,
  rateGraphView,
  stats,
  subBar,
} from "../../sourcekit/meterView";
import type { GraphSpan, ListView, MeterView, RowView } from "../../sourcekit/meterView";
import type { RoundOverview, RoundValue } from "../../sourcekit/roundMeter";
import { BESZEL_HISTORY_POINTS } from "./intervals";
import type {
  BeszelCardId,
  BeszelContainer,
  BeszelCpu,
  BeszelDrive,
  BeszelGpu,
  BeszelInterface,
  BeszelNetwork,
  BeszelRam,
  BeszelStatusCard,
  BeszelSystemRow,
  BeszelTemperature,
} from "./model";

/** What the whole status card shows. */
export interface BeszelStatusView {
  /** The name of the server. */
  readonly title: string;
  readonly badge: "live" | "stale" | "down" | "paused";
  readonly badgeText: string;
  readonly meters: Readonly<Record<"cpu" | "ram" | "gpu" | "network", MeterView>>;
  readonly lists: Readonly<Record<"drives" | "containers" | "temperatures" | "systems", ListView>>;
}

/** How far back the graphs reach. */
export const BESZEL_SPAN: GraphSpan = { points: BESZEL_HISTORY_POINTS, text: "1 h" };

/** The bars of the network are drawn against the highest speed of the last hour, but at least against this one: a
    server that only answers a ping is not busy. */
const MIN_PEAK_BPS = 1024 ** 2;
/** The bars of the containers are drawn against the busiest one, but at least against this load. */
const MIN_CONTAINER_LOAD = 10;

/**
 * Whether a card can draw a graph.
 * @param card the card
 * @returns true for the cards with a head
 */
export function beszelGraphCard(card: BeszelCardId): boolean {
  return card === "cpu" || card === "ram" || card === "gpu" || card === "network";
}

/**
 * A card the hub has no values for.
 * @param titleText its title
 * @returns the card texts
 */
function unknownMeter(titleText: string): MeterView {
  return {
    titleText,
    tempText: "",
    percentText: PLACEHOLDER,
    detailText: PLACEHOLDER,
    bar: bar(null, false),
    ...NO_EXTRAS,
  };
}

/**
 * How long a server is up, in its two largest units.
 * @param seconds the time, null when unknown
 * @returns for example "12d 4h", null when unknown
 */
export function uptimeText(seconds: number | null): string | null {
  if (seconds === null) return null;
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days >= 100) return `${days}d`;
  if (days > 0) return `${days}d ${hours % 24}h`;
  return hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}

/**
 * A temperature in the header of a card: many servers (virtual ones above all) have none.
 * @param celsius the temperature
 * @returns the text, "" when unknown
 */
const headTemp = (celsius: number | null): string => (celsius === null ? "" : formatTemp(celsius));

const share = (percent: number | null): string | null =>
  percent === null ? null : `${oneDecimal(percent)}%`;

const load = (average: number | null): string | null => (average === null ? null : average.toFixed(2));

const size = (gb: number | null): string | null => (gb === null ? null : `${oneDecimal(gb)} GB`);

/**
 * The CPU card.
 * @param cpu the values, null without any
 * @param history the points of its graph
 * @returns the card texts
 */
function cpuView(cpu: BeszelCpu | null, history: BeszelStatusCard["history"]["cpu"]): MeterView {
  if (cpu === null) return unknownMeter("CPU");
  const load1 = load(cpu.load1);
  const uptime = uptimeText(cpu.uptimeS);
  return {
    titleText: cpu.cores === null ? "CPU" : `CPU${SEPARATOR}${formatQuantity(cpu.cores, "Core", "Cores")}`,
    tempText: headTemp(cpu.tempC),
    percentText: percentText(cpu.percent),
    detailText: details([load1 === null ? null : `Load ${load1}`]),
    bar: bar(cpu.percent, false),
    sub: null,
    stats: [
      ...stats([
        ["Load", load1],
        ["I/O Wait", share(cpu.ioWait)],
        ["Uptime", uptime],
      ]),
      ...extraStats([
        ["User", share(cpu.user)],
        ["System", share(cpu.system)],
        ["Load 15m", load(cpu.load15)],
      ]),
    ],
    threads: cpu.threads,
    others: [],
    graph: graphView(history, BESZEL_SPAN),
  };
}

/**
 * The RAM card.
 * @param ram the values, null without any
 * @param history the points of its graph
 * @returns the card texts
 */
function ramView(ram: BeszelRam | null, history: BeszelStatusCard["history"]["ram"]): MeterView {
  if (ram === null) return unknownMeter("RAM");
  const { usedGb, totalGb, swapUsedGb, swapTotalGb } = ram;
  const known = usedGb !== null && totalGb !== null;
  return {
    titleText: "RAM",
    tempText: "",
    percentText: percentText(ram.percent),
    detailText: details([known ? formatGbPair(usedGb, totalGb, " / ") : null]),
    bar: bar(ram.percent, true),
    sub: subBar("Swap", swapUsedGb, swapTotalGb, null),
    stats: [
      ...stats([
        ["Free", known ? size(Math.max(0, totalGb - usedGb)) : null],
        ["Cache", size(ram.cacheGb)],
      ]),
      ...extraStats([["ZFS ARC", size(ram.arcGb)]]),
    ],
    threads: [],
    others: [],
    graph: graphView(history, BESZEL_SPAN, "Used"),
  };
}

/**
 * One row for a GPU besides the main one.
 * @param gpu the values
 * @returns the row texts
 */
function otherGpuView(gpu: BeszelGpu): RowView {
  return {
    nameText: gpu.name,
    tempText: headTemp(gpu.tempC),
    detailText: details([gpu.percent === null ? null : formatPercent(gpu.percent)]),
    bar: bar(gpu.percent, false),
  };
}

/**
 * The GPU card.
 * @param gpus the GPUs, the main one first
 * @param history the points of its graph
 * @returns the card texts
 */
function gpuView(gpus: readonly BeszelGpu[], history: BeszelStatusCard["history"]["gpu"]): MeterView {
  const [gpu, ...others] = gpus;
  if (gpu === undefined) return unknownMeter("GPU");
  const usedGb = gpu.memUsedMb === null ? null : gpu.memUsedMb / 1024;
  const totalGb = gpu.memTotalMb === null ? null : gpu.memTotalMb / 1024;
  const power = gpu.powerW === null ? null : `${gpu.powerW} W`;
  return {
    titleText: `GPU${SEPARATOR}${gpu.name}`,
    tempText: headTemp(gpu.tempC),
    percentText: percentText(gpu.percent),
    detailText: details([
      usedGb !== null && totalGb !== null ? `${formatGbPair(usedGb, totalGb, " / ")} VRAM` : power,
    ]),
    bar: bar(gpu.percent, false),
    sub: subBar("VRAM", usedGb, totalGb, null),
    stats: stats([
      ["Power", power],
      ["VRAM Used", size(usedGb)],
      ["VRAM Free", usedGb !== null && totalGb !== null ? size(Math.max(0, totalGb - usedGb)) : null],
    ]),
    threads: [],
    others: others.map(otherGpuView),
    graph: graphView(history, BESZEL_SPAN),
  };
}

/**
 * The network card: the server does not say how fast its line is, so the figure is the speed itself.
 * @param network the values, null without any
 * @param history the points of its graph
 * @returns the card texts
 */
function networkView(
  network: BeszelNetwork | null,
  history: BeszelStatusCard["history"]["network"],
): MeterView {
  if (network === null) return unknownMeter("Network");
  const { downBps, upBps, interfaces, trafficGb } = network;
  const peak = Math.max(MIN_PEAK_BPS, network.peakBps);
  const [figure = PLACEHOLDER, unit = ""] = formatRate(downBps).split(" ");
  const only = interfaces.length === 1 ? interfaces[0] : undefined;
  const row = (each: BeszelInterface): RowView => ({
    nameText: each.name,
    tempText: "",
    detailText: `↓${formatRate(each.downBps)} ↑${formatRate(each.upBps)}`,
    bar: bar((Math.max(each.downBps, each.upBps) / peak) * 100, false),
  });
  return {
    titleText: only === undefined ? "Network" : `Network${SEPARATOR}${only.name}`,
    tempText: "",
    percentText: figure,
    unitText: `${unit} ↓`,
    detailText: `↑ ${formatRate(upBps)}`,
    bar: bar((downBps / peak) * 100, false),
    sub: null,
    stats: stats([
      ["Down", formatRate(downBps)],
      ["Up", formatRate(upBps)],
      ["Traffic", trafficGb === null ? null : formatTraffic(trafficGb)],
    ]),
    threads: [],
    others: only === undefined ? interfaces.map(row) : [],
    graph: rateGraphView(history, BESZEL_SPAN),
  };
}

/** A list the hub did not tell. */
const UNKNOWN_LIST: ListView = { countText: PLACEHOLDER, rows: [] };

/**
 * One drive row.
 * @param drive the values
 * @returns the row texts
 */
function driveView(drive: BeszelDrive): RowView {
  const { usedGb, totalGb, readBps, writeBps } = drive;
  return {
    nameText: drive.name,
    tempText: drive.failing
      ? details(["Failing", drive.tempC === null ? null : formatTemp(drive.tempC)])
      : headTemp(drive.tempC),
    detailText: details([
      drive.percent === null ? null : formatPercent(drive.percent),
      usedGb !== null && totalGb !== null ? formatGbPair(usedGb, totalGb, "/") : null,
    ]),
    ...(readBps !== null && writeBps !== null
      ? { moreText: `R ${formatRate(readBps)} W ${formatRate(writeBps)}` }
      : {}),
    alert: drive.failing,
    bar: bar(drive.percent, true),
  };
}

/**
 * The drives.
 * @param drives the drives, null when unknown
 * @returns the list
 */
function drivesView(drives: readonly BeszelDrive[] | null): ListView {
  if (drives === null) return UNKNOWN_LIST;
  const failing = drives.filter((drive) => drive.failing).length;
  return {
    countText: details([
      formatQuantity(drives.length, "Drive", "Drives"),
      failing === 0 ? null : `${failing} failing`,
    ]),
    rows: drives.map(driveView),
  };
}

/** What stands beside the name of a container that does not simply run. */
const CONTAINER_STATE: Readonly<Record<Exclude<BeszelContainer["state"], "running">, string>> = {
  starting: "Starting",
  unhealthy: "Unhealthy",
  paused: "Paused",
  stopped: "Stopped",
  crashed: "Crashed",
  // Not "stopped": the agent does not say why it leaves a container out.
  missing: "Not reported",
};

/**
 * The size of the memory of a container.
 * @param mb the size in MB
 * @returns for example "412 MB" or "1.8 GB"
 */
function memoryText(mb: number): string {
  return mb >= 1000 ? `${oneDecimal(mb / 1024)} GB` : `${mb} MB`;
}

const isOff = ({ state }: BeszelContainer): boolean =>
  state === "stopped" || state === "crashed" || state === "paused" || state === "missing";
const isIssue = ({ state }: BeszelContainer): boolean =>
  state === "crashed" || state === "unhealthy" || state === "missing";

/**
 * The containers.
 * @param containers the containers, null when unknown
 * @returns the list
 */
function containersView(containers: readonly BeszelContainer[] | null): ListView {
  if (containers === null) return UNKNOWN_LIST;
  if (containers.length === 0) return { countText: "No containers", rows: [] };
  const busiest = Math.max(MIN_CONTAINER_LOAD, ...containers.map(({ cpu }) => cpu));
  const issues = containers.filter(isIssue).length;
  const running = containers.filter((container) => !isOff(container)).length;
  return {
    countText: details([
      issues === 0 ? `${running} running` : `${running} up`,
      issues === 0 ? null : formatQuantity(issues, "issue", "issues"),
    ]),
    rows: containers.map((container) => {
      const { name, state, status, cpu, memMb } = container;
      const off = isOff(container);
      return {
        nameText: name,
        tempText: state === "running" ? `${oneDecimal(cpu)}%` : CONTAINER_STATE[state],
        detailText: off
          ? status
          : details([state === "running" ? null : `${oneDecimal(cpu)}%`, memoryText(memMb)]),
        ...(off || status === "" ? {} : { moreText: status.replace(/ \((?:un)?healthy\)$/, "") }),
        alert: isIssue(container),
        bar: bar(off ? 0 : (cpu / busiest) * 100, false),
      };
    }),
  };
}

/**
 * The temperatures.
 * @param temperatures the sensors, null when unknown
 * @returns the list
 */
function temperaturesView(temperatures: readonly BeszelTemperature[] | null): ListView {
  if (temperatures === null) return UNKNOWN_LIST;
  return {
    countText:
      temperatures.length === 0 ? "No sensors" : formatQuantity(temperatures.length, "Sensor", "Sensors"),
    rows: temperatures.map(({ name, tempC, minC, maxC }) => ({
      nameText: name.replaceAll("_", " "),
      tempText: formatTemp(tempC),
      detailText: minC === maxC ? "steady for 1 h" : `${minC}–${maxC}°C in 1 h`,
      bar: bar(tempC, true),
    })),
  };
}

/** What stands beside the name of a server that is not up. */
const SYSTEM_STATE = { down: "Down", paused: "Paused", pending: "Waiting" } as const;

const part = (label: string, percent: number | null): string | null =>
  percent === null ? null : `${label} ${formatPercent(percent)}`;

/**
 * Every server of the hub.
 * @param systems the servers, null when they are not on the screen
 * @returns the list
 */
function systemsView(systems: readonly BeszelSystemRow[] | null): ListView {
  if (systems === null) return UNKNOWN_LIST;
  const down = systems.filter(({ state }) => state === "down").length;
  const up = systems.filter(({ state }) => state === "up").length;
  return {
    countText: details([`${up} up`, down === 0 ? null : `${down} down`]),
    rows: systems.map(({ name, state, uptimeS, cpu, ram, disk }) => {
      const uptime = uptimeText(uptimeS);
      return {
        nameText: name,
        tempText: state === "up" ? (part("CPU", cpu) ?? "") : SYSTEM_STATE[state],
        detailText: state === "up" ? details([part("RAM", ram), part("Disk", disk)]) : "",
        ...(state === "up" && uptime !== null ? { moreText: `Up ${uptime}` } : {}),
        alert: state === "down",
        bar: bar(state === "up" ? cpu : 0, true),
      };
    }),
  };
}

/**
 * The badge in the header.
 * @param card the card
 * @returns its state and its text
 */
function badgeOf(card: BeszelStatusCard): Pick<BeszelStatusView, "badge" | "badgeText"> {
  const { stale, state } = card;
  if (stale) return { badge: "stale", badgeText: "STALE" };
  if (state === "up") return { badge: "live", badgeText: "LIVE" };
  if (state === "down") return { badge: "down", badgeText: "DOWN" };
  return { badge: "paused", badgeText: state === "paused" ? "PAUSED" : "WAITING" };
}

/**
 * Build the view of a round display: CPU, RAM, the drive that needs attention, and the container problems.
 * @param card the card
 * @returns the view
 */
export function buildBeszelRound(card: BeszelStatusCard): RoundOverview {
  const { cpu, ram, drive, issues } = card.rings;
  const rows: RoundValue[] = [];
  if (cpu && (cpu.percent !== null || cpu.tempC !== null)) {
    rows.push({ name: "CPU", percent: cpu.percent, note: headTemp(cpu.tempC) });
  }
  if (ram && (ram.percent !== null || ram.usedGb !== null)) {
    rows.push({ name: "RAM", percent: ram.percent, note: size(ram.usedGb) ?? "" });
  }
  if (drive) {
    const note = drive.failing ? "Failing" : headTemp(drive.tempC);
    rows.push({ name: drive.name, percent: drive.percent, note, alert: drive.failing });
  }
  const { badge, badgeText } = badgeOf(card);
  return {
    kind: "overview",
    rows,
    issuesText: issues === 0 ? "" : formatQuantity(issues, "issue", "issues"),
    stateText: badge === "live" ? "" : badgeText,
  };
}

/**
 * Build the view model of the status card.
 * @param card the card
 * @returns every text and bar value of the page
 */
export function buildBeszelStatusView(card: BeszelStatusCard): BeszelStatusView {
  const { history } = card;
  return {
    title: card.name === "" ? "Beszel" : card.name,
    ...badgeOf(card),
    meters: {
      cpu: cpuView(card.cpu, history.cpu),
      ram: ramView(card.ram, history.ram),
      gpu: gpuView(card.gpus, history.gpu),
      network: networkView(card.network, history.network),
    },
    lists: {
      drives: drivesView(card.drives),
      containers: containersView(card.containers),
      temperatures: temperaturesView(card.temperatures),
      systems: systemsView(card.systems),
    },
  };
}
