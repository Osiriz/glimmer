/** What the app and the server need to know about the Beszel source: its page, settings, secret and when it is set up. */

import { BASIC_LOGIN_PATTERN } from "../../sourcekit/basicLogin";
import type { SourceDescriptor } from "../../sourcekit/sourceDescriptor";
import { BESZEL_VALUES_INTERVAL_MS } from "./intervals";
import { BeszelCardSchema, normalizeBeszelUrl } from "./model";

export const beszelSource = {
  templateDir: "beszel",
  cardSchema: BeszelCardSchema,
  settingKeys: [
    "beszelUrl",
    "beszelSystem",
    "beszelHue",
    "beszelHue2",
    "beszelTheme",
    "beszelLayout",
    "beszelHistory",
    "beszelUseAppColors",
  ],
  refresh: { everyMs: BESZEL_VALUES_INTERVAL_MS, live: false },
  followsAppColors: true,
  secret: {
    file: "beszel-login.bin",
    pattern: BASIC_LOGIN_PATTERN,
    label: "secret.login",
    variable: "BESZEL_LOGIN",
    optional: false,
    address: { file: "beszel-origin.txt", origin: (settings) => normalizeBeszelUrl(settings.beszelUrl) },
  },
  ready: (settings, hasSecret) =>
    hasSecret && settings.beszelSystem !== "" && normalizeBeszelUrl(settings.beszelUrl) !== null,
} as const satisfies SourceDescriptor;
