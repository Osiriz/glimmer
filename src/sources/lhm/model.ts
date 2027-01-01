/**
 * LibreHardwareMonitor content source: the input rules for the endpoint, the reader of the `data.json` sensor tree and the card the
 * template renders.
 *
 * Everything here is free of Electron/DOM/network access so it is unit-tested
 * in Node and shared by the main process (builds the card) and the template
 * page (renders it, type-only).
 *
 * The data comes from the "Remote Web Server" of the LibreHardwareMonitor app
 * (`GET http://<host>:<port>/data.json`, optional HTTP Basic Auth). The app must
 * be installed and started separately; it is local and may come up after this
 * app (autostart), so the service waits for it instead of giving up.
 */

import * as z from "zod";
import type { MessageKey } from "../../shared/i18n/messages";
import { CardStyleSchema } from "../../shared/appearance/cardStyle";
import type { CardStyle } from "../../shared/appearance/cardStyle";
import { LHM_HISTORY_POINTS } from "./intervals";
import { MessageCardSchema } from "../../sourcekit/messageCard";

/** Defaults of the LibreHardwareMonitor web server. */
export const LHM_DEFAULT_HOST = "localhost";
export const LHM_DEFAULT_PORT = 8085;
/** Longest DNS name. */
export const LHM_HOST_MAX_LENGTH = 253;
/** Longest host field: an optional "https://", the host and a trailing slash. */
export const LHM_ADDRESS_MAX_LENGTH = "https://".length + LHM_HOST_MAX_LENGTH + 1;
/** Slider position of the default accent (cyan, about 186°). */
export const LHM_DEFAULT_HUE = 132;
/** Slider position of the default secondary accent (orange, the app's distance of 129 steps from the primary). */
export const LHM_DEFAULT_HUE2 = 5;

export const LhmPortSchema = z.number().int().min(1).max(65535);
/** The default look: cyan and orange on dark surfaces. */
export const LHM_DEFAULT_STYLE: CardStyle = { hue: LHM_DEFAULT_HUE, hue2: LHM_DEFAULT_HUE2, theme: "dark" };

/**
 * The cards the screen can show. A new card is added here, in LHM_CARD_TITLE_KEYS (its badge label),
 * in `buildLhmStatus` and in the template page (docs/onboarding.md, "Add an LHM card").
 */
export const LHM_CARD_IDS = ["cpu", "gpu", "ram", "drives", "network"] as const;
export const LhmCardIdSchema = z.enum(LHM_CARD_IDS);
export type LhmCardId = z.infer<typeof LhmCardIdSchema>;
/** The catalogue key of the badge label of every card. */
export const LHM_CARD_TITLE_KEYS: Readonly<Record<LhmCardId, MessageKey>> = {
  cpu: "lhm.card.cpu",
  gpu: "lhm.card.gpu",
  ram: "lhm.card.ram",
  drives: "lhm.card.drives",
  network: "lhm.card.network",
};
/** The most cards on the screen (more would not leave each one enough height). */
export const LHM_MAX_CARDS = 4;

/** The cards on the screen: unique, in display order, one to LHM_MAX_CARDS (duplicates from a tampered payload are dropped). */
export const LhmLayoutSchema = z
  .array(LhmCardIdSchema)
  .min(1)
  .max(LHM_MAX_CARDS)
  .transform((layout) => [...new Set(layout)]);
export type LhmLayout = z.infer<typeof LhmLayoutSchema>;
/** What a new installation shows (the other cards are one drag away in the settings). */
export const LHM_DEFAULT_LAYOUT: LhmLayout = ["cpu", "gpu", "ram"];

/** The host field split into its scheme and host. */
export interface LhmAddress {
  readonly scheme: "http:" | "https:";
  readonly host: string;
}

/**
 * Split the host field into scheme and host. A plain host means `http:` (the
 * LibreHardwareMonitor web server speaks nothing else); `https://` is accepted for a
 * reverse proxy in front of it. One trailing slash is ignored.
 * @param address the host field, e.g. "localhost" or "https://lhm.example.lan"
 * @returns scheme and host (not yet checked), or null when the host part is empty or too long
 */
export function splitLhmAddress(address: string): LhmAddress | null {
  const text = address.trim();
  const prefix = /^http(s?):\/\//i.exec(text);
  const host = (prefix ? text.slice(prefix[0].length) : text).replace(/\/$/, "");
  if (host.length === 0 || host.length > LHM_HOST_MAX_LENGTH) return null;
  return { scheme: prefix?.[1] ? "https:" : "http:", host };
}

/**
 * Build the server origin from the host and port the user typed.
 *
 * Accepted: a host name, IPv4 or IPv6 address, optionally with `http://` or
 * `https://` in front (HTTPS only through a reverse proxy: LibreHardwareMonitor
 * itself speaks plain HTTP). No path, query, credentials or whitespace: the web
 * server serves `/data.json` at its root and the client appends that fixed path
 * itself. Local and LAN hosts are treated alike.
 * @param address the host field
 * @param port the port field
 * @returns the origin (`http(s)://host:port`), or null when the input is not usable
 */
export function normalizeLhmEndpoint(address: string, port: number): string | null {
  if (!LhmPortSchema.safeParse(port).success) return null;
  const parts = splitLhmAddress(address);
  if (!parts) return null;
  let host = parts.host;
  // A bare IPv6 address gets its brackets; anything else with a colon is not a host.
  if (host.includes(":") && !host.startsWith("[")) host = `[${host}]`;
  if (/[\s/\\?#@%]/.test(host)) return null;
  let url: URL;
  try {
    url = new URL(`${parts.scheme}//${host}:${port}/`);
  } catch {
    return null;
  }
  // "@" (credentials) and an empty host were refused above; URL parsing settled the rest.
  return url.origin;
}

/** Result of the main-process login store query (no secrets). */
export const LhmStatusSchema = z.object({
  hasKey: z.boolean(),
  encryptionAvailable: z.boolean(),
});
export type LhmStatus = z.infer<typeof LhmStatusSchema>;

// ---------------------------------------------------------------------------
// The sensor tree of data.json
// ---------------------------------------------------------------------------

/** One sensor reading, converted to the unit of its type (see SENSOR_UNITS). */
export interface LhmSensor {
  readonly id: string;
  readonly type: string;
  readonly name: string;
  readonly value: number | null;
}

/** One hardware node and the sensors directly below it (not those of its sub-hardware). */
export interface LhmHardware {
  readonly id: string;
  readonly name: string;
  readonly sensors: readonly LhmSensor[];
}

/** The flattened tree. */
export interface LhmTree {
  /** The computer node's name, null when missing. */
  readonly hostname: string | null;
  readonly hardware: readonly LhmHardware[];
}

/** Nesting deeper than this is not from LibreHardwareMonitor (its tree has about 6 levels). */
const MAX_DEPTH = 24;
/** Upper bound of visited nodes (a large workstation has a few thousand). */
const MAX_NODES = 50_000;
const MAX_TEXT = 128;

/** Factors to the canonical unit of a type (Data: GB, SmallData: MB, Throughput: bytes per second). */
const UNIT_FACTORS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  Data: { kb: 1 / 1024 ** 2, mb: 1 / 1024, gb: 1, tb: 1024 },
  SmallData: { kb: 1 / 1024, mb: 1, gb: 1024, tb: 1024 ** 2 },
  Throughput: { "b/s": 1, "kb/s": 1024, "mb/s": 1024 ** 2, "gb/s": 1024 ** 3 },
};

/**
 * A sensor reading as a number in the canonical unit of its type: °C, %, MHz, W,
 * GB (Data), MB (SmallData) or bytes per second (Throughput).
 *
 * Newer LibreHardwareMonitor versions send `RawValue` as a number (already canonical).
 * Older ones send text in the PC's number format with a unit, e.g. "50,5 °C",
 * "18,5 GB" or "3972.0 MHz"; the number is read with either decimal mark (the
 * server writes no group separators), °F is converted, sizes and rates are scaled.
 * @param raw the RawValue or Value field
 * @param type the sensor type ("Temperature", "Data", ...)
 * @returns the number, or null when unreadable
 */
export function parseSensorValue(raw: unknown, type: string): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== "string") return null;
  const match = /^\s*(-?\d+(?:[.,]\d+)?)\s*(\S*)/.exec(raw);
  if (!match) return null;
  const value = Number(String(match[1]).replace(",", "."));
  const unit = String(match[2]).toLowerCase();
  if (unit === "°f") return ((value - 32) * 5) / 9;
  const factor = UNIT_FACTORS[type]?.[unit];
  return factor === undefined ? value : value * factor;
}

/**
 * A bounded text field.
 * @param value the raw field
 * @returns the trimmed, shortened text, or null when not a non-empty string
 */
function readText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed.slice(0, MAX_TEXT);
}

/**
 * A plain object, or null.
 * @param value anything
 * @returns the value as a record, or null for arrays, null and primitives
 */
function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Mutable hardware entry while walking. */
interface HardwareDraft {
  readonly id: string;
  readonly name: string;
  readonly sensors: LhmSensor[];
}

/**
 * Flatten the `data.json` tree into hardware nodes and their sensors. Unknown
 * fields are ignored and malformed nodes are skipped, so a newer server version
 * keeps working; the walk is bounded in depth and size.
 * @param json the parsed body
 * @returns the tree, or null when the body is not a LibreHardwareMonitor sensor tree
 */
export function parseLhmTree(json: unknown): LhmTree | null {
  const root = record(json);
  if (!root || !Array.isArray(root["Children"])) return null;
  const hardware: HardwareDraft[] = [];
  let hostname: string | null = null;
  let visited = 0;

  const walk = (node: Record<string, unknown>, depth: number, owner: HardwareDraft | null): void => {
    visited += 1;
    if (visited > MAX_NODES || depth > MAX_DEPTH) return;
    let current = owner;
    const hardwareId = readText(node["HardwareId"]);
    const sensorId = readText(node["SensorId"]);
    if (hardwareId !== null) {
      current = { id: hardwareId, name: readText(node["Text"]) ?? hardwareId, sensors: [] };
      hardware.push(current);
    } else if (sensorId !== null && current !== null) {
      const type = readText(node["Type"]) ?? "";
      const value = parseSensorValue(node["RawValue"], type) ?? parseSensorValue(node["Value"], type);
      current.sensors.push({ id: sensorId, type, name: readText(node["Text"]) ?? "", value });
    } else if (depth === 1 && hostname === null) {
      // The first level below the root is the computer itself.
      hostname = readText(node["Text"]);
    }
    const children = node["Children"];
    if (!Array.isArray(children)) return;
    for (const child of children) {
      const childNode = record(child);
      if (childNode) walk(childNode, depth + 1, current);
    }
  };

  walk(root, 0, null);
  return { hostname, hardware };
}

// ---------------------------------------------------------------------------
// The card
// ---------------------------------------------------------------------------

const Percent = z.number().int().min(0).max(100);
const Celsius = z.number().int().min(-100).max(300);
const Amount = z.number().min(0).max(1e9);
const Name = z.string().max(MAX_TEXT);

/** Max drives on the card; the template shows as many as fit. */
export const MAX_DRIVES = 16;
/** Max logical CPU threads in the load strip (a workstation CPU has up to 64). */
export const MAX_THREADS = 64;
/** Max further GPUs below the main one. */
export const MAX_OTHER_GPUS = 3;
/** Max further network adapters below the main one. */
export const MAX_OTHER_ADAPTERS = 3;

export const LhmCpuSchema = z.object({
  /** Physical cores, null when unknown. */
  cores: z.number().int().min(1).max(1024).nullable(),
  percent: Percent.nullable(),
  tempC: Celsius.nullable(),
  /** Average core clock, rounded to 10 MHz. */
  clockMhz: Amount.nullable(),
  /** Fastest core's clock, rounded to 10 MHz. */
  clockMaxMhz: Amount.nullable(),
  powerW: Amount.nullable(),
  /** Load of every logical thread in whole percent (in the order of the sensors, empty when unknown). */
  threads: z.array(Percent).max(MAX_THREADS),
});
export type LhmCpu = z.infer<typeof LhmCpuSchema>;

/** A GPU besides the main one (an integrated GPU next to a dedicated one, a second card). */
export const LhmOtherGpuSchema = z.object({
  name: Name,
  percent: Percent.nullable(),
  tempC: Celsius.nullable(),
});
export type LhmOtherGpu = z.infer<typeof LhmOtherGpuSchema>;

export const LhmGpuSchema = z.object({
  /** Short model name, e.g. "RTX 4080". */
  name: Name,
  percent: Percent.nullable(),
  tempC: Celsius.nullable(),
  /** Video memory in MB. */
  memUsedMb: Amount.nullable(),
  memTotalMb: Amount.nullable(),
  powerW: Amount.nullable(),
  /** Core and memory clock, rounded to 10 MHz. */
  clockMhz: Amount.nullable(),
  memClockMhz: Amount.nullable(),
  /** Hot spot and video memory temperature: only when the GPU card is alone on the screen, else null. */
  hotSpotC: Celsius.nullable(),
  memTempC: Celsius.nullable(),
  /** Frames per second of the fullscreen app: only when the GPU card is alone and an app runs, else null. */
  fps: z.number().int().min(0).max(10_000).nullable(),
  /** The other GPUs, the one with the most memory first. */
  others: z.array(LhmOtherGpuSchema).max(MAX_OTHER_GPUS),
});
export type LhmGpu = z.infer<typeof LhmGpuSchema>;

export const LhmRamSchema = z.object({
  percent: Percent.nullable(),
  /** GB with one decimal. */
  usedGb: Amount.nullable(),
  totalGb: Amount.nullable(),
  /** GB with one decimal. */
  freeGb: Amount.nullable(),
  /** Hottest memory module, null when the modules report no temperature. */
  tempC: Celsius.nullable(),
  /** Number of memory modules LibreHardwareMonitor lists (0 when it lists none). */
  modules: z.number().int().min(0).max(64),
  /** Virtual memory (the commit charge: RAM plus page file). */
  virtualPercent: Percent.nullable(),
  virtualUsedGb: Amount.nullable(),
  virtualTotalGb: Amount.nullable(),
});
export type LhmRam = z.infer<typeof LhmRamSchema>;

/** A network adapter besides the main one. */
export const LhmOtherAdapterSchema = z.object({
  name: Name,
  /** Utilization of the link in percent. */
  percent: Percent.nullable(),
  /** Speeds in bytes per second, rounded to whole KB/s. */
  downBps: Amount.nullable(),
  upBps: Amount.nullable(),
});
export type LhmOtherAdapter = z.infer<typeof LhmOtherAdapterSchema>;

/** The network card: the adapter that moved the most data, and the other adapters. */
export const LhmNetworkSchema = z.object({
  /** Adapter name, e.g. "Ethernet". */
  name: Name,
  percent: Percent.nullable(),
  downBps: Amount.nullable(),
  upBps: Amount.nullable(),
  /** Data received and sent since the adapter came up, GB with one decimal. */
  downloadedGb: Amount.nullable(),
  uploadedGb: Amount.nullable(),
  /** The other adapters that moved data, the busiest first. */
  others: z.array(LhmOtherAdapterSchema).max(MAX_OTHER_ADAPTERS),
});
export type LhmNetwork = z.infer<typeof LhmNetworkSchema>;

export const LhmDriveSchema = z.object({
  name: Name,
  /** Used space in percent. */
  percent: Percent.nullable(),
  usedGb: Amount.nullable(),
  totalGb: Amount.nullable(),
  tempC: Celsius.nullable(),
});
export type LhmDrive = z.infer<typeof LhmDriveSchema>;

/**
 * The load and temperature of the CPU or the main GPU over the last polls, oldest first, one point per
 * poll (null where it was unknown). At most LHM_HISTORY_POINTS points: a run starts with none.
 */
export const LhmHistorySchema = z.object({
  load: z.array(Percent.nullable()).max(LHM_HISTORY_POINTS),
  temp: z.array(Celsius.nullable()).max(LHM_HISTORY_POINTS),
});
export type LhmHistory = z.infer<typeof LhmHistorySchema>;

/**
 * The download and upload speed of the main network adapter over the last polls, in bytes per second, oldest
 * first, one point per poll (null where it was unknown). At most LHM_HISTORY_POINTS points.
 */
export const LhmRateHistorySchema = z.object({
  down: z.array(Amount.nullable()).max(LHM_HISTORY_POINTS),
  up: z.array(Amount.nullable()).max(LHM_HISTORY_POINTS),
});
export type LhmRateHistory = z.infer<typeof LhmRateHistorySchema>;

/** The histories of the cards that draw a graph (null for a card that does not). */
export const LhmHistoriesSchema = z.object({
  cpu: LhmHistorySchema.nullable(),
  gpu: LhmHistorySchema.nullable(),
  /** The memory in use and the hottest module (percent and °C, like the CPU and the GPU). */
  ram: LhmHistorySchema.nullable(),
  network: LhmRateHistorySchema.nullable(),
});
export type LhmHistories = z.infer<typeof LhmHistoriesSchema>;

/** One ring of the round view. */
const LhmRingSchema = z.object({ percent: z.number().nullable(), tempC: z.number().nullable() });
export type LhmRing = z.infer<typeof LhmRingSchema>;

/**
 * The live card. Values are rounded (whole percent/°C/W, 10 MHz, 0.1 GB) so the
 * card only changes when something visible changes (the display is slow).
 */
export const LhmStatusCardSchema = z.object({
  kind: z.literal("status"),
  /** True when the latest refreshes failed and the numbers may be outdated. */
  stale: z.boolean(),
  cpu: LhmCpuSchema.nullable(),
  gpu: LhmGpuSchema.nullable(),
  ram: LhmRamSchema.nullable(),
  drives: z.array(LhmDriveSchema).max(MAX_DRIVES),
  network: LhmNetworkSchema.nullable(),
  /** The history of each card that can draw a graph (lhmGraphCard), else null. */
  history: LhmHistoriesSchema,
  /** The values of the round view, whatever cards are chosen. */
  rings: z.object({
    cpu: LhmRingSchema.nullable(),
    gpu: LhmRingSchema.nullable(),
    ram: LhmRingSchema.nullable(),
  }),
});
export type LhmStatusCard = z.infer<typeof LhmStatusCardSchema>;

/** What the template shows: the content plus the look and layout the user picked (messages are themed too). */
export const LhmCardSchema = z.object({
  style: CardStyleSchema,
  /** Which cards the page shows, top to bottom (portrait) or column by column (landscape). */
  layout: LhmLayoutSchema,
  body: z.discriminatedUnion("kind", [LhmStatusCardSchema, MessageCardSchema]),
});
export type LhmCard = z.infer<typeof LhmCardSchema>;
export type LhmBody = LhmCard["body"];

// ---------------------------------------------------------------------------
// Mapping the tree to the card
// ---------------------------------------------------------------------------

const CPU_ID = /^\/(amdcpu|intelcpu|cpu)\b/i;
const GPU_ID = /^\/(gpu|atigpu|nvidiagpu|intelgpu)/i;
const DRIVE_ID = /^\/(nvme|ssd|hdd|storage)\b/i;
const NIC_ID = /^\/nic\b/i;
const DIMM_ID = /^\/memory\/dimm\b/i;
const CORE_CLOCK = /^(CPU )?Core #\d+$/;
/** The load of one logical thread ("CPU Core #3", with SMT also "CPU Core #3 Thread #2" on some versions). */
const THREAD_LOAD = /^CPU Core #\d+( Thread #\d+)?$/;
/** Temperatures that are thresholds or helper values, not readings. */
const NOT_A_READING = /distance|limit|resolution|warning|critical|max|min/i;

/**
 * The first sensor of a type whose name is one of the given names (in their order).
 * @param hw the hardware
 * @param type the sensor type
 * @param names the accepted names, preferred first
 * @returns the value, or null when none of them has a value
 */
function pick(hw: LhmHardware, type: string, names: readonly string[]): number | null {
  for (const name of names) {
    const found = hw.sensors.find((sensor) => sensor.type === type && sensor.name === name);
    if (found && found.value !== null) return found.value;
  }
  return null;
}

/**
 * The first plausible temperature reading of a hardware node.
 * @param hw the hardware
 * @returns the value, or null when there is none
 */
function anyTemperature(hw: LhmHardware): number | null {
  const found = hw.sensors.find(
    (sensor) => sensor.type === "Temperature" && sensor.value !== null && !NOT_A_READING.test(sensor.name),
  );
  return found?.value ?? null;
}

/**
 * Round to a whole percent within 0–100.
 * @param value the raw percentage
 * @returns the rounded percentage, or null
 */
function percent(value: number | null): number | null {
  return value === null ? null : Math.min(100, Math.max(0, Math.round(value)));
}

/**
 * Round a temperature to whole °C (implausible values become null).
 * @param value the raw temperature
 * @returns the rounded temperature, or null
 */
function celsius(value: number | null): number | null {
  if (value === null) return null;
  const rounded = Math.round(value);
  return rounded >= -100 && rounded <= 300 ? rounded : null;
}

/**
 * Round a non-negative amount to a step.
 * @param value the raw amount
 * @param step the rounding step
 * @returns the rounded amount, or null for unknown, negative or absurd values
 */
function amount(value: number | null, step: number): number | null {
  if (value === null || value < 0 || value > 1e9) return null;
  const steps = Math.round(value / step);
  // Divide for decimal steps: 192 / 10 gives 19.2, while 192 * 0.1 gives 19.200000000000003.
  return step < 1 ? steps / Math.round(1 / step) : steps * step;
}

/**
 * The CPU card from the first CPU node.
 * @param hw the CPU hardware
 * @returns the CPU values
 */
function buildCpu(hw: LhmHardware): LhmCpu {
  const coreClocks = hw.sensors.filter((sensor) => sensor.type === "Clock" && CORE_CLOCK.test(sensor.name));
  const clocks = coreClocks.flatMap((sensor) => (sensor.value === null ? [] : [sensor.value]));
  const average = clocks.length > 0 ? clocks.reduce((sum, value) => sum + value, 0) / clocks.length : null;
  const threads = hw.sensors
    .filter((sensor) => sensor.type === "Load" && THREAD_LOAD.test(sensor.name))
    .slice(0, MAX_THREADS)
    .flatMap((sensor) => {
      const load = percent(sensor.value);
      return load === null ? [] : [load];
    });
  const temp =
    pick(hw, "Temperature", [
      "Core (Tctl/Tdie)",
      "CPU Package",
      "Core (Tctl)",
      "Core (Tdie)",
      "Package",
      "Core Average",
      "CPU Cores",
    ]) ?? anyTemperature(hw);
  return {
    cores: coreClocks.length > 0 ? Math.min(1024, coreClocks.length) : null,
    percent: percent(pick(hw, "Load", ["CPU Total"])),
    tempC: celsius(temp),
    clockMhz: amount(pick(hw, "Clock", ["Cores (Average)", "CPU Cores (Average)"]) ?? average, 10),
    clockMaxMhz: amount(clocks.length > 0 ? Math.max(...clocks) : null, 10),
    powerW: amount(pick(hw, "Power", ["Package", "CPU Package"]), 1),
    threads,
  };
}

/**
 * The size of a GPU's own video memory, the measure to pick the main GPU.
 * @param hw the GPU hardware
 * @returns the total in MB, 0 when unknown
 */
function gpuMemoryTotal(hw: LhmHardware): number {
  return pick(hw, "SmallData", ["GPU Memory Total", "D3D Dedicated Memory Total"]) ?? 0;
}

/**
 * Shorten a GPU model name ("NVIDIA GeForce RTX 4080" → "RTX 4080").
 * @param name the full name
 * @returns the short name; the full one (without trademark marks) when nothing is left
 */
export function shortGpuName(name: string): string {
  const clean = name
    .replace(/\((TM|R)\)/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  // Each word needs a following space, so something is always left of a name.
  const short = clean.replace(/^((NVIDIA|AMD|Intel|GeForce|Radeon)\s)+/i, "");
  return /^graphics$/i.test(short) ? clean : short;
}

/**
 * The GPU card from the GPU with the most video memory (the dedicated card beats the iGPU).
 * The other GPUs follow with their name, load and temperature.
 * @param gpus the GPU nodes
 * @returns the GPU values, or null without a GPU
 */
function buildGpu(gpus: readonly LhmHardware[]): LhmGpu | null {
  let main: LhmHardware | null = null;
  for (const gpu of gpus) if (main === null || gpuMemoryTotal(gpu) > gpuMemoryTotal(main)) main = gpu;
  if (main === null) return null;
  const others = gpus
    .filter((gpu) => gpu !== main)
    .toSorted((a, b) => gpuMemoryTotal(b) - gpuMemoryTotal(a))
    .slice(0, MAX_OTHER_GPUS)
    .map((gpu): LhmOtherGpu => ({
      name: shortGpuName(gpu.name),
      percent: percent(pick(gpu, "Load", ["GPU Core", "D3D 3D"])),
      tempC: celsius(pick(gpu, "Temperature", ["GPU Core", "GPU Hot Spot"]) ?? anyTemperature(gpu)),
    }));
  const used = pick(main, "SmallData", ["GPU Memory Used", "D3D Dedicated Memory Used"]);
  const total = gpuMemoryTotal(main);
  const core = pick(main, "Temperature", ["GPU Core"]);
  // LHM reports -1 while no fullscreen app runs.
  const fps = pick(main, "Factor", ["Fullscreen FPS"]);
  return {
    name: shortGpuName(main.name),
    percent: percent(pick(main, "Load", ["GPU Core", "D3D 3D"])),
    tempC: celsius(core ?? pick(main, "Temperature", ["GPU Hot Spot"]) ?? anyTemperature(main)),
    memUsedMb: amount(used, 1),
    memTotalMb: total > 0 ? amount(total, 1) : null,
    powerW: amount(pick(main, "Power", ["GPU Package", "GPU Power", "GPU Core"]), 1),
    clockMhz: amount(pick(main, "Clock", ["GPU Core"]), 10),
    memClockMhz: amount(pick(main, "Clock", ["GPU Memory"]), 10),
    // Without a core temperature the hot spot is the one in the header already.
    hotSpotC: core !== null ? celsius(pick(main, "Temperature", ["GPU Hot Spot"])) : null,
    memTempC: celsius(pick(main, "Temperature", ["GPU Memory"])),
    fps: fps !== null && fps >= 0 ? Math.min(10_000, Math.round(fps)) : null,
    others,
  };
}

/**
 * The RAM card from the "Total Memory" node plus the virtual memory and the module temperatures.
 * @param ram the memory hardware (null when missing)
 * @param virtual the virtual memory hardware (null when missing)
 * @param dimms the memory module nodes
 * @returns the RAM values, or null when there is neither memory nor module data
 */
function buildRam(
  ram: LhmHardware | null,
  virtual: LhmHardware | null,
  dimms: readonly LhmHardware[],
): LhmRam | null {
  const temps = dimms.flatMap((dimm) => {
    const temp = anyTemperature(dimm);
    return temp === null ? [] : [temp];
  });
  const tempC = celsius(temps.length > 0 ? Math.max(...temps) : null);
  if (ram === null && tempC === null) return null;
  const used = ram && pick(ram, "Data", ["Memory Used", "Used Memory"]);
  const available = ram && pick(ram, "Data", ["Memory Available", "Available Memory"]);
  const virtualUsed = virtual && pick(virtual, "Data", ["Memory Used", "Used Memory"]);
  const virtualAvailable = virtual && pick(virtual, "Data", ["Memory Available", "Available Memory"]);
  return {
    percent: ram && percent(pick(ram, "Load", ["Memory"])),
    usedGb: amount(used, 0.1),
    totalGb: used !== null && available !== null ? amount(used + available, 0.1) : null,
    freeGb: amount(available, 0.1),
    tempC,
    modules: Math.min(64, dimms.length),
    virtualPercent: virtual && percent(pick(virtual, "Load", ["Memory"])),
    virtualUsedGb: amount(virtualUsed, 0.1),
    virtualTotalGb:
      virtualUsed !== null && virtualAvailable !== null ? amount(virtualUsed + virtualAvailable, 0.1) : null,
  };
}

/**
 * How much data a network adapter moved (the measure to pick the main adapter).
 * @param hw the network hardware
 * @returns received plus sent data in GB, 0 when unknown
 */
function nicTraffic(hw: LhmHardware): number {
  return (pick(hw, "Data", ["Data Downloaded"]) ?? 0) + (pick(hw, "Data", ["Data Uploaded"]) ?? 0);
}

/**
 * The network card from the adapter that moved the most data (virtual adapters and an idle
 * Wi-Fi next to a cable stay out of the way). The other adapters that moved data follow.
 * @param nics the network adapter nodes
 * @returns the network values, or null without an adapter
 */
function buildNetwork(nics: readonly LhmHardware[]): LhmNetwork | null {
  const ranked = nics.toSorted((a, b) => nicTraffic(b) - nicTraffic(a));
  const main = ranked[0];
  if (main === undefined) return null;
  const speed = (hw: LhmHardware, name: string): number | null =>
    amount(pick(hw, "Throughput", [name]), 1024);
  return {
    name: main.name,
    percent: percent(pick(main, "Load", ["Network Utilization"])),
    downBps: speed(main, "Download Speed"),
    upBps: speed(main, "Upload Speed"),
    downloadedGb: amount(pick(main, "Data", ["Data Downloaded"]), 0.1),
    uploadedGb: amount(pick(main, "Data", ["Data Uploaded"]), 0.1),
    others: ranked
      .slice(1)
      .filter((nic) => nicTraffic(nic) > 0)
      .slice(0, MAX_OTHER_ADAPTERS)
      .map((nic): LhmOtherAdapter => ({
        name: nic.name,
        percent: percent(pick(nic, "Load", ["Network Utilization"])),
        downBps: speed(nic, "Download Speed"),
        upBps: speed(nic, "Upload Speed"),
      })),
  };
}

/**
 * One drive of the card.
 * @param hw the drive hardware
 * @returns the drive values
 */
function buildDrive(hw: LhmHardware): LhmDrive {
  const total = pick(hw, "Data", ["Total Space"]);
  const free = pick(hw, "Data", ["Free Space"]);
  return {
    name: hw.name,
    percent: percent(pick(hw, "Load", ["Used Space"])),
    usedGb: total !== null && free !== null ? amount(total - free, 0.1) : null,
    totalGb: amount(total, 0.1),
    tempC: celsius(pick(hw, "Temperature", ["Composite Temperature", "Temperature"]) ?? anyTemperature(hw)),
  };
}

/**
 * The two values of a ring.
 * @param values a CPU, GPU or memory
 * @returns its load and temperature, null without it
 */
function ringOf(values: LhmRing | null): LhmRing | null {
  return values === null ? null : { percent: values.percent, tempC: values.tempC };
}

/**
 * Build the live card from the sensor tree. Cards that are not on the screen stay empty, so a
 * value that nobody sees cannot change the card (an unchanged card is not republished). What of a
 * card on the screen is visible depends on the display, which only the page knows. The history is
 * added by the service, which keeps it.
 * @param tree the flattened data.json tree
 * @param stale whether the numbers come from an older, last good answer
 * @param layout the cards on the screen
 * @returns the status card
 */
export function buildLhmStatus(tree: LhmTree, stale: boolean, layout: readonly LhmCardId[]): LhmStatusCard {
  const cpu = layout.includes("cpu") ? tree.hardware.find((hw) => CPU_ID.test(hw.id)) : undefined;
  const ram = tree.hardware.find((hw) => hw.id.toLowerCase() === "/ram") ?? null;
  const virtual = tree.hardware.find((hw) => hw.id.toLowerCase() === "/vram") ?? null;
  const anyCpu = tree.hardware.find((hw) => CPU_ID.test(hw.id));
  const anyGpu = buildGpu(tree.hardware.filter((hw) => GPU_ID.test(hw.id)));
  const anyRam = buildRam(
    ram,
    virtual,
    tree.hardware.filter((hw) => DIMM_ID.test(hw.id)),
  );
  return {
    kind: "status",
    stale,
    cpu: cpu ? buildCpu(cpu) : null,
    gpu: layout.includes("gpu") ? buildGpu(tree.hardware.filter((hw) => GPU_ID.test(hw.id))) : null,
    ram: layout.includes("ram")
      ? buildRam(
          ram,
          virtual,
          tree.hardware.filter((hw) => DIMM_ID.test(hw.id)),
        )
      : null,
    drives: layout.includes("drives")
      ? tree.hardware
          .filter((hw) => DRIVE_ID.test(hw.id))
          .slice(0, MAX_DRIVES)
          .map(buildDrive)
      : [],
    network: layout.includes("network")
      ? buildNetwork(tree.hardware.filter((hw) => NIC_ID.test(hw.id)))
      : null,
    history: { cpu: null, gpu: null, ram: null, network: null },
    rings: { cpu: ringOf(anyCpu ? buildCpu(anyCpu) : null), gpu: ringOf(anyGpu), ram: ringOf(anyRam) },
  };
}
