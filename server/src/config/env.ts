/**
 * The environment variables of the server, read once at start and
 * validated with Zod. Every variable is optional; a missing one takes the default the container needs.
 * A wrong value stops the start with the names of the wrong variables, never with their values.
 */

import * as z from "zod";
import { FALLBACK_LANGUAGE, resolveLanguage } from "../../../src/shared/i18n/languages";
import { parseDisplayTarget, SIMULATED_INCHES } from "./displayTarget";

/** A yes/no variable: `true`/`false` or `1`/`0`, case ignored. */
const FlagSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.enum(["true", "false", "1", "0"]))
  .transform((value) => value === "true" || value === "1");

/** A comma-separated list of host names, empty entries dropped, lower case. */
const HostListSchema = z
  .string()
  .transform((value) =>
    value
      .split(",")
      .map((entry) => entry.trim().toLowerCase())
      .filter((entry) => entry !== ""),
  )
  .pipe(z.array(z.string().regex(/^[a-z0-9.:\-[\]]+$/)));

/** A path prefix for a reverse proxy: empty, or `/name` with no trailing slash. */
const BasePathSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/\/+$/, ""))
  .pipe(z.union([z.literal(""), z.string().regex(/^(\/[A-Za-z0-9._~-]+)+$/)]));

/** The public origin of the page behind a proxy: http(s), no path, no credentials. */
const PublicUrlSchema = z
  .url({ protocol: /^https?$/ })
  .refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return url.username === "" && url.password === "" && (url.pathname === "/" || url.pathname === "");
  })
  .transform((value) => new URL(value).origin);

const ServerEnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  // All addresses of the container by default; what the host opens is decided by the port mapping. With the host's
  // network there is no mapping, so 127.0.0.1 keeps the page on the host.
  BIND_ADDRESS: z.ipv4().default("0.0.0.0"),
  LOG_LEVEL: z.enum(["debug", "info", "notice", "warn", "error"]).default("info"),
  DATA_DIR: z.string().trim().min(1).default("/data"),
  // The language of the container, as every Linux program reads it (`de_DE.UTF-8`, `fr`, `C.UTF-8`): the texts the
  // server puts into its error messages and the locale of the card pages (dates). The language of the configuration
  // page is not set here: it is a choice in the page, per browser. A value the app has no language for (`C`,
  // `POSIX`) is English, never a reason to stop.
  LANG: z
    .string()
    .trim()
    .transform((value) => resolveLanguage("system", [value]))
    .default(FALLBACK_LANGUAGE),
  TZ: z.string().trim().min(1).optional(),
  // A device path, `auto` or `simulated:<inches>` (displayTarget.ts).
  DISPLAY_PATH: z
    .string()
    .trim()
    .refine((value) => parseDisplayTarget(value) !== null)
    .default("/dev/ttyACM0"),
  RESET_ON_STARTUP: FlagSchema.default(true),
  SERIAL_RTSCTS: z.enum(["auto", "on", "off"]).default("auto"),
  HOST_NETWORK: FlagSchema.default(false),
  ALLOWED_HOSTS: HostListSchema.default([]),
  PUBLIC_URL: PublicUrlSchema.optional(),
  BASE_PATH: BasePathSchema.default(""),
  TRUST_PROXY: FlagSchema.default(false),
  SECRET_KEY_FILE: z.string().trim().min(1).optional(),
});

/** The validated configuration of the server. */
export type ServerConfig = z.infer<typeof ServerEnvSchema>;

/** The names of the variables the server reads. */
export const SERVER_ENV_NAMES = Object.keys(ServerEnvSchema.shape) as readonly (keyof ServerConfig)[];

/** What each variable takes, for the message about a wrong value. */
export const SERVER_ENV_EXPECTED: Readonly<Record<keyof ServerConfig, string>> = {
  PORT: "a number from 1 to 65535",
  BIND_ADDRESS: "an IPv4 address",
  LOG_LEVEL: "debug, info, notice, warn or error",
  DATA_DIR: "a folder",
  LANG: "a language such as de_DE.UTF-8",
  TZ: "a time zone such as Europe/Berlin",
  DISPLAY_PATH: `a device path such as /dev/ttyACM0, auto, or simulated: with one of ${SIMULATED_INCHES.join(", ")}`,
  RESET_ON_STARTUP: "true or false",
  SERIAL_RTSCTS: "auto, on or off",
  HOST_NETWORK: "true or false",
  ALLOWED_HOSTS: "host names without http://, separated by commas",
  PUBLIC_URL: "an address with http:// or https:// and without a path",
  BASE_PATH: "a path such as /glimmer",
  TRUST_PROXY: "true or false",
  SECRET_KEY_FILE: "the path of a file",
};

/** The outcome of {@link parseServerEnv}. */
export type ServerEnvResult =
  | { readonly ok: true; readonly config: ServerConfig }
  | { readonly ok: false; readonly invalid: readonly (keyof ServerConfig)[] };

/**
 * Read the server's variables from an environment. An empty variable counts as not set, so a line
 * `NAME=` in an env file keeps the default.
 * @param env the environment, usually `process.env`
 * @returns the configuration, or the names of the variables with a wrong value
 */
export function parseServerEnv(env: Readonly<Record<string, string | undefined>>): ServerEnvResult {
  const input: Record<string, string> = {};
  for (const name of SERVER_ENV_NAMES) {
    const value = env[name];
    if (value !== undefined && value.trim() !== "") input[name] = value;
  }
  const parsed = ServerEnvSchema.safeParse(input);
  if (parsed.success) return { ok: true, config: parsed.data };
  const invalid = [
    ...new Set(parsed.error.issues.map((issue) => issue.path[0] as keyof ServerConfig)),
  ].toSorted();
  return { ok: false, invalid };
}
