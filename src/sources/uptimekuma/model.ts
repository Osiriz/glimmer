/**
 * Uptime Kuma content source: the input rule for the address of a status page and the card the template renders.
 *
 * The data comes from the public JSON answers behind a status page of the user's own Uptime Kuma
 * (`<origin>/api/status-page/<slug>` and `<origin>/api/status-page/heartbeat/<slug>`); there is no secret.
 * The mapping of the answers is in `host/`.
 *
 * Everything here is free of Electron/DOM/network access.
 */

import * as z from "zod";
import { CardStyleSchema } from "../../shared/appearance/cardStyle";
import type { CardStyle } from "../../shared/appearance/cardStyle";
import { MessageCardSchema } from "../../sourcekit/messageCard";
import { SERVER_URL_MAX_LENGTH, normalizeServerUrl } from "../../sourcekit/serverUrl";

/** Upper bound for the address typed by the user. */
export const UPTIMEKUMA_URL_MAX_LENGTH = SERVER_URL_MAX_LENGTH;
/** The most monitors a card carries; the page shows as many as its size holds. The counts cover all of them. */
export const UPTIMEKUMA_MAX_MONITORS = 60;
/** The most checks of a monitor a card carries, the latest ones. */
export const UPTIMEKUMA_MAX_CHECKS = 50;
/** Longest name of a monitor or a status page on the card. */
export const UPTIMEKUMA_NAME_MAX_LENGTH = 100;
/** The status page an address without a path means; Uptime Kuma shows it at `/status`. */
const DEFAULT_SLUG = "default";
/** The default look: the default colours of the app, on dark surfaces. */
export const UPTIMEKUMA_DEFAULT_STYLE: CardStyle = { hue: 78, hue2: 140, theme: "dark" };

/** A status page: the server and the name of the page in its address. */
export interface StatusPageAddress {
  /** `http://host[:port]` */
  readonly origin: string;
  /** Letters, digits and single dashes only, so it is safe in a path. */
  readonly slug: string;
}

/**
 * Take the server and the status page from an address the user typed or pasted from the browser. Only these two parts
 * are used; the client appends its fixed paths itself.
 * @param input for example `http://192.168.1.10:3001/status/home`; without a path the page `default` is meant
 * @returns the two parts, or null when it is not an http(s) address of a status page or carries credentials
 */
export function parseStatusPageUrl(input: string): StatusPageAddress | null {
  const origin = normalizeServerUrl(input);
  if (origin === null) return null;
  const text = input
    .trim()
    .replace(/^[a-z]+:\/\//i, "")
    .replace(/[?#].*$/s, "");
  // Without a server ("/status/home") or with backslashes the URL parser would take a part of the path for the server.
  if (/^\/|\\/.test(text)) return null;
  const path = text.replace(/^[^/]*/, "").replace(/\/+$/, "");
  if (path === "" || path === "/status" || path === "/status-page") return { origin, slug: DEFAULT_SLUG };
  const slug = /^\/status\/([a-z0-9]+(?:-[a-z0-9]+)*)$/i.exec(path)?.[1];
  // Uptime Kuma looks the name up in lower case.
  return slug === undefined ? null : { origin, slug: slug.toLowerCase() };
}

/**
 * The state of a monitor. `unknown`: it was never checked, its latest check is too old to say anything, or the state is
 * not known to this version. It is never shown as if everything were fine.
 */
export const MonitorStateSchema = z.enum(["up", "down", "pending", "maintenance", "unknown"]);
export type MonitorState = z.infer<typeof MonitorStateSchema>;

const Count = z.number().int().min(0);
const Percent = z.number().min(0).max(100);

/** One check of a monitor. */
export const CheckSchema = z.object({
  state: MonitorStateSchema,
  /** The response time in whole ms, null without one (a failed check, or a monitor that measures none). */
  pingMs: Count.nullable(),
});
export type Check = z.infer<typeof CheckSchema>;

/** One monitor on the card. */
export const MonitorSchema = z.object({
  name: z.string().max(UPTIMEKUMA_NAME_MAX_LENGTH),
  state: MonitorStateSchema,
  /** The share of the last 24 hours it was up, in percent with two decimals; null when it is not known. */
  uptime: Percent.nullable(),
  /** The response time of the latest check in whole ms. */
  pingMs: Count.nullable(),
  /**
   * Whole minutes the state has lasted; for `unknown` those since the latest check. Null while it is up (the card would
   * change every minute for nothing) and when it is not known.
   */
  sinceMinutes: Count.nullable(),
  /** The state has lasted since before the oldest known check: the minutes are a lower limit. */
  sinceAtLeast: z.boolean(),
  /** The latest checks, oldest first. */
  checks: z.array(CheckSchema).max(UPTIMEKUMA_MAX_CHECKS),
});
export type Monitor = z.infer<typeof MonitorSchema>;

/** The monitors of a status page. */
export const UptimekumaStatusSchema = z.object({
  kind: z.literal("status"),
  /** True when the latest refreshes failed: everything here may be outdated. */
  stale: z.boolean(),
  /** All monitors of the page by their state, also those the list has no room for. */
  counts: z.object({ up: Count, down: Count, pending: Count, maintenance: Count, unknown: Count }),
  /** The mean of the known 24-hour values, in percent with two decimals. */
  uptime: Percent.nullable(),
  /** The lowest of these values. */
  lowestUptime: Percent.nullable(),
  /** The mean response time of the monitors that are up, in whole ms. */
  pingMs: Count.nullable(),
  /** The longest of these times. */
  slowestPingMs: Count.nullable(),
  /** Problems first (down, pending, unknown, maintenance), then the others; within a state in the order of the page. */
  monitors: z.array(MonitorSchema).min(1).max(UPTIMEKUMA_MAX_MONITORS),
});
export type UptimekumaStatus = z.infer<typeof UptimekumaStatusSchema>;

/** Everything the template needs: the colours and the content. */
export const UptimekumaCardSchema = z.object({
  style: CardStyleSchema,
  body: z.discriminatedUnion("kind", [UptimekumaStatusSchema, MessageCardSchema]),
});
export type UptimekumaCard = z.infer<typeof UptimekumaCardSchema>;
export type UptimekumaBody = UptimekumaCard["body"];
