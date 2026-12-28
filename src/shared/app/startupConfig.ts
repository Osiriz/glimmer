/**
 * The few choices the main process needs before the app is ready, i.e. before the settings are
 * read. They live in a small JSON file of their own in the user data
 * directory. Reading never fails: a missing, unreadable, oversized or malformed file means the
 * defaults, which are the behaviour the app always had.
 */

import * as z from "zod";
import { DEFAULT_LANGUAGE_PREFERENCE, LanguagePreferenceSchema } from "../i18n/languages";

/** File name in the user data directory. */
export const STARTUP_CONFIG_FILE = "startup.json";

/** A file larger than this is not a config file of ours (it has a handful of short keys). */
export const STARTUP_CONFIG_MAX_CHARS = 1024;

/** The start-up choices. */
export const StartupConfigSchema = z.object({
  /** Start with software rendering (no hardware acceleration): less memory, more processor load. */
  softwareRendering: z.boolean(),
  /** The language the user picked ("system" follows the operating system). A file from before it existed means "system". */
  language: LanguagePreferenceSchema.catch(DEFAULT_LANGUAGE_PREFERENCE),
  /** Look for a new version by itself (D84). A file from before it existed means yes. */
  updateCheck: z.boolean().catch(true),
  /** Written by 0.21.0: it took over the settings of a version up to 0.20.0, or there were none (D115). */
  settingsMoved: z.boolean().catch(false),
  /** The settings of a version up to 0.21.0 were taken over into `settings.json`, or there were none (D118). */
  settingsInFile: z.boolean().catch(false),
});
export type StartupConfig = z.infer<typeof StartupConfigSchema>;

/** What a start without a (valid) file does: hardware acceleration on, as before. */
export const DEFAULT_STARTUP_CONFIG: StartupConfig = {
  softwareRendering: false,
  language: DEFAULT_LANGUAGE_PREFERENCE,
  updateCheck: true,
  settingsMoved: false,
  settingsInFile: false,
};

/**
 * Read the config from the text of the file.
 * @param text the file content
 * @returns the config, or the defaults when the text is oversized, no JSON or of the wrong shape
 */
export function parseStartupConfig(text: string): StartupConfig {
  if (text.length > STARTUP_CONFIG_MAX_CHARS) return DEFAULT_STARTUP_CONFIG;
  try {
    const parsed = StartupConfigSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : DEFAULT_STARTUP_CONFIG;
  } catch {
    return DEFAULT_STARTUP_CONFIG;
  }
}

/**
 * The text of the file for a config.
 * @param config the config to store
 * @returns formatted JSON with a trailing newline
 */
export function serializeStartupConfig(config: StartupConfig): string {
  return `${JSON.stringify(config, null, 2)}\n`;
}
