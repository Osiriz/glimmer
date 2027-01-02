/**
 * The answer of `GET /api/state` as the page reads it. The page checks what the server sends, like the server checks
 * what the page sends: a state it cannot read (an older or newer server) shows the "could not be read" text and does
 * not draw a half-filled form.
 */

import * as z from "zod";
import { KeptNameSchema } from "../../src/sources/customapi/keptCards";
import { MAX_TRANSFERS } from "../../src/shared/display/transferHistory";
import { UpdateStatusSchema } from "../../src/shared/app/update";
import { LanguageSchema } from "../../src/shared/i18n/languages";
import { AppSettingsSchema } from "../../src/shared/settings";

/** The display connection states the server reports (`DisplayState` of the engine). */
export const DISPLAY_STATES = [
  "connecting",
  "connected",
  "notResponding",
  "unsupported",
  "unrecognised",
  "missing",
  "locked",
  "notASerialPort",
  "noPermission",
  "error",
  "stopped",
] as const;

/** One state of the display connection. */
export type DisplayStateName = (typeof DISPLAY_STATES)[number];

/** The names of the sources, as the settings know them (the form table has its own check against the server). */
const ModeSchema = z.string().min(1).max(32);

/** One transfer to the display, as the server records it. */
export const TransferSchema = z.object({
  kind: z.enum(["region", "full", "failed"]),
  rects: z.number().int().nonnegative(),
  bytes: z.number().nonnegative(),
  ms: z.number().nonnegative(),
  at: z.number(),
});

/** The state of the page. */
export const StateSchema = z.object({
  version: z.string().max(64),
  language: LanguageSchema,
  display: z.object({
    state: z.enum(DISPLAY_STATES),
    target: z.string().max(4096),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    retentionRemainingMs: z.number().nonnegative().nullable(),
    dimming: z.boolean(),
    leds: z.boolean(),
    partial: z.boolean(),
    fullFrameBytes: z.number().positive(),
    baud: z.number().positive().nullable(),
    makerSoftware: z.boolean(),
    round: z.boolean(),
  }),
  mode: ModeSchema.nullable(),
  modes: z.array(z.object({ mode: ModeSchema, usable: z.boolean() })).max(32),
  websiteRetrying: z.boolean(),
  secrets: z.record(
    ModeSchema,
    z.object({
      hasKey: z.boolean(),
      encryptionAvailable: z.boolean(),
      stored: z.array(z.string()).optional(),
      kept: z.array(KeptNameSchema).optional(),
    }),
  ),
  settings: AppSettingsSchema,
  unavailable: z.record(z.string(), z.string()),
  hostNetwork: z.boolean(),
  galleryRoots: z.array(z.string().max(4096)).max(64),
  transfers: z.array(TransferSchema).max(MAX_TRANSFERS),
  now: z.number(),
  updates: UpdateStatusSchema,
});

/** The state of the page. */
export type PageState = z.infer<typeof StateSchema>;
