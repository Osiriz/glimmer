/**
 * The answer of `GET /api/state` as the page reads it. The page checks what the server sends, like the server checks
 * what the page sends: a state it cannot read (an older or newer server) shows the "could not be read" text and does
 * not draw a half-filled form.
 */

import * as z from "zod";
import { LanguageSchema } from "../../src/shared/i18n/languages";
import { AppSettingsSchema } from "../../src/shared/settings";

/** The display connection states the server reports (`DisplayState` of the engine). */
export const DISPLAY_STATES = [
  "connecting",
  "connected",
  "notResponding",
  "unsupported",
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
  }),
  mode: ModeSchema.nullable(),
  modes: z.array(z.object({ mode: ModeSchema, usable: z.boolean() })).max(32),
  websiteRetrying: z.boolean(),
  secrets: z.record(ModeSchema, z.object({ hasKey: z.boolean(), encryptionAvailable: z.boolean() })),
  settings: AppSettingsSchema,
  unavailable: z.record(z.string(), z.string()),
  hostNetwork: z.boolean(),
  galleryRoots: z.array(z.string().max(4096)).max(64),
});

/** The state of the page. */
export type PageState = z.infer<typeof StateSchema>;
