/**
 * Beszel content source: the input rules, the cards the user can pick and the card the template renders.
 *
 * Free of Electron/DOM/network access, so it is unit-tested in Node and shared by the main process (builds the card,
 * `host/status.ts`) and the template page (renders it, type-only).
 *
 * Beszel is a monitoring hub the user runs; its agents on the servers send it new values every minute. The hub is built
 * on PocketBase, whose REST API is the documented way to read them (D127).
 */

import * as z from "zod";
import type { MessageKey } from "../../shared/i18n/messages";
import { CardStyleSchema } from "../../shared/appearance/cardStyle";
import type { CardStyle } from "../../shared/appearance/cardStyle";
import { MessageCardSchema } from "../../sourcekit/messageCard";
import { normalizeServerUrl, SERVER_URL_MAX_LENGTH } from "../../sourcekit/serverUrl";
import { BESZEL_HISTORY_POINTS } from "./intervals";

/** Upper bound for the address typed by the user. */
export const BESZEL_URL_MAX_LENGTH = SERVER_URL_MAX_LENGTH;
/** The id of a system in the hub. It becomes part of a filter, so nothing else is accepted. */
export const BESZEL_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** The default look: the one of the other sensor cards. */
export const BESZEL_DEFAULT_STYLE: CardStyle = { hue: 132, hue2: 5, theme: "dark" };

/**
 * The cards the screen can show. A new card is added here, in BESZEL_CARD_TITLE_KEYS (its badge label), in
 * `buildBeszelStatus` and in the card page.
 */
export const BESZEL_CARD_IDS = [
  "cpu",
  "ram",
  "drives",
  "containers",
  "network",
  "gpu",
  "temperatures",
  "systems",
] as const;
export const BeszelCardIdSchema = z.enum(BESZEL_CARD_IDS);
export type BeszelCardId = z.infer<typeof BeszelCardIdSchema>;
/** The catalogue key of the badge label of every card. */
export const BESZEL_CARD_TITLE_KEYS: Readonly<Record<BeszelCardId, MessageKey>> = {
  cpu: "beszel.card.cpu",
  ram: "beszel.card.ram",
  drives: "beszel.card.drives",
  containers: "beszel.card.containers",
  network: "beszel.card.network",
  gpu: "beszel.card.gpu",
  temperatures: "beszel.card.temperatures",
  systems: "beszel.card.systems",
};
/** The most cards on the screen (more would not leave each one enough height). */
export const BESZEL_MAX_CARDS = 4;

/** The cards on the screen: unique, in display order, one to BESZEL_MAX_CARDS. */
export const BeszelLayoutSchema = z
  .array(BeszelCardIdSchema)
  .min(1)
  .max(BESZEL_MAX_CARDS)
  .transform((layout) => [...new Set(layout)]);
export type BeszelLayout = z.infer<typeof BeszelLayoutSchema>;
/** What a new installation shows. */
export const BESZEL_DEFAULT_LAYOUT: BeszelLayout = ["cpu", "ram", "drives", "containers"];

/**
 * Reduce the address of the hub to its origin.
 * @param input the text from the settings field
 * @returns the origin (`http://host[:port]`), or null when the input is not usable
 */
export function normalizeBeszelUrl(input: string): string | null {
  return normalizeServerUrl(input);
}

/** Result of the main-process login store query (no secrets). */
export const BeszelStatusSchema = z.object({ hasKey: z.boolean(), encryptionAvailable: z.boolean() });

/** Why the list of the servers could not be read. */
export const BESZEL_LIST_REASONS = [
  "no-login",
  "other-address",
  "rejected",
  "login-disabled",
  "rate-limited",
  "certificate",
  "unreachable",
  "error",
] as const;
export type BeszelListReason = (typeof BESZEL_LIST_REASONS)[number];

/** A server of the hub in the form. */
const BeszelOptionSchema = z.object({ id: z.string().regex(BESZEL_ID_PATTERN), name: z.string() });
export type BeszelOption = z.infer<typeof BeszelOptionSchema>;

/** The answer to the form: the servers, or why there are none to show. */
export const BeszelListSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), items: z.array(BeszelOptionSchema) }),
  z.object({ ok: z.literal(false), reason: z.enum(BESZEL_LIST_REASONS) }),
]);
export type BeszelList = z.infer<typeof BeszelListSchema>;

// ---------------------------------------------------------------------------
// The card
// ---------------------------------------------------------------------------

const value = z.number().finite().nullable();
const percent = z.number().min(0).max(100);

const CpuSchema = z.object({
  cores: value,
  percent: percent.nullable(),
  tempC: value,
  /** The load average of 1 and 15 minutes. */
  load1: value,
  load15: value,
  /** How the time of the CPU is spent, in percent. */
  user: value,
  system: value,
  ioWait: value,
  uptimeS: value,
  /** The load of every thread in percent. */
  threads: z.array(percent),
});
export type BeszelCpu = z.infer<typeof CpuSchema>;

const RamSchema = z.object({
  percent: percent.nullable(),
  usedGb: value,
  totalGb: value,
  cacheGb: value,
  /** The cache of ZFS, null without one. */
  arcGb: value,
  swapUsedGb: value,
  swapTotalGb: value,
});
export type BeszelRam = z.infer<typeof RamSchema>;

const GpuSchema = z.object({
  name: z.string(),
  percent: percent.nullable(),
  tempC: value,
  memUsedMb: value,
  memTotalMb: value,
  powerW: value,
});
export type BeszelGpu = z.infer<typeof GpuSchema>;

const InterfaceSchema = z.object({ name: z.string(), downBps: z.number(), upBps: z.number() });
export type BeszelInterface = z.infer<typeof InterfaceSchema>;

const NetworkSchema = z.object({
  downBps: z.number(),
  upBps: z.number(),
  /** The highest speed of the last hour: the bars are drawn against it. */
  peakBps: z.number(),
  /** Everything the interfaces have moved since they are up. */
  trafficGb: value,
  /** The interfaces, the busiest first. */
  interfaces: z.array(InterfaceSchema),
});
export type BeszelNetwork = z.infer<typeof NetworkSchema>;

const DriveSchema = z.object({
  name: z.string(),
  percent: percent.nullable(),
  usedGb: value,
  totalGb: value,
  tempC: value,
  readBps: value,
  writeBps: value,
  /** SMART reports a failure, or the pool is not healthy. */
  failing: z.boolean(),
});
export type BeszelDrive = z.infer<typeof DriveSchema>;

const ContainerSchema = z.object({
  name: z.string(),
  state: z.enum(["running", "starting", "unhealthy", "paused", "stopped", "crashed", "missing"]),
  /** What Docker says, for example "Exited (1) 2 hours ago"; for a missing one when it was last reported. */
  status: z.string(),
  cpu: z.number(),
  memMb: z.number(),
});
export type BeszelContainer = z.infer<typeof ContainerSchema>;

const TemperatureSchema = z.object({
  name: z.string(),
  tempC: z.number(),
  /** The range of the last hour. */
  minC: z.number(),
  maxC: z.number(),
});
export type BeszelTemperature = z.infer<typeof TemperatureSchema>;

/** What the hub knows about a server: it answers, it does not, its monitoring is paused, or it was never reached yet. */
export const BeszelSystemStateSchema = z.enum(["up", "down", "paused", "pending"]);
export type BeszelSystemState = z.infer<typeof BeszelSystemStateSchema>;

const SystemRowSchema = z.object({
  name: z.string(),
  state: BeszelSystemStateSchema,
  uptimeS: value,
  cpu: value,
  ram: value,
  disk: value,
});
export type BeszelSystemRow = z.infer<typeof SystemRowSchema>;

const points = z.array(value).length(BESZEL_HISTORY_POINTS);
const LoadHistorySchema = z.object({ load: points, temp: points });
const RateHistorySchema = z.object({ down: points, up: points });

/** The values of the round view, whatever cards are chosen. */
const RingsSchema = z.object({
  cpu: z.object({ percent: z.number().nullable(), tempC: z.number().nullable() }).nullable(),
  ram: z.object({ percent: z.number().nullable(), usedGb: z.number().nullable() }).nullable(),
  /** A failing drive, else the fullest one. */
  drive: z
    .object({
      name: z.string(),
      percent: z.number().nullable(),
      tempC: z.number().nullable(),
      failing: z.boolean(),
    })
    .nullable(),
  /** The containers with a problem. */
  issues: z.number(),
});
export type BeszelRings = z.infer<typeof RingsSchema>;

/** The numbers of the server. What the screen does not show, and what the hub did not tell, is null. */
export const BeszelStatusCardSchema = z.object({
  kind: z.literal("status"),
  /** The name of the server in the hub. */
  name: z.string(),
  /** Whether the hub stopped answering: the numbers are those of its last answer. */
  stale: z.boolean(),
  state: BeszelSystemStateSchema,
  cpu: CpuSchema.nullable(),
  ram: RamSchema.nullable(),
  /** The GPUs, the main one first. */
  gpus: z.array(GpuSchema),
  network: NetworkSchema.nullable(),
  drives: z.array(DriveSchema).nullable(),
  containers: z.array(ContainerSchema).nullable(),
  temperatures: z.array(TemperatureSchema).nullable(),
  systems: z.array(SystemRowSchema).nullable(),
  history: z.object({
    cpu: LoadHistorySchema.nullable(),
    ram: LoadHistorySchema.nullable(),
    gpu: LoadHistorySchema.nullable(),
    network: RateHistorySchema.nullable(),
  }),
  rings: RingsSchema,
});
export type BeszelStatusCard = z.infer<typeof BeszelStatusCardSchema>;

export const BeszelBodySchema = z.discriminatedUnion("kind", [BeszelStatusCardSchema, MessageCardSchema]);
export type BeszelBody = z.infer<typeof BeszelBodySchema>;

/** The card: its look, its cards in display order, and the numbers or a message. */
export const BeszelCardSchema = z.object({
  style: CardStyleSchema,
  layout: BeszelLayoutSchema,
  body: BeszelBodySchema,
});
export type BeszelCard = z.infer<typeof BeszelCardSchema>;
