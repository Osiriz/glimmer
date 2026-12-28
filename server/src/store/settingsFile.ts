/**
 * The settings of the server: one JSON file in the data folder, read with the
 * lenient schema of the exe (`parseSettings`: a missing or invalid field falls back to its default on its own).
 *
 * It can be edited by hand (the server reads it at the start) and is written by the settings store
 * (`settingsStore.ts`). A file that cannot be read or parsed falls back to the backup the writes keep, then to the
 * defaults; the server always starts. The options the server cannot offer stay off whatever the file says.
 */

import { errorCode } from "../../../src/core/security";
import type { AppSettings } from "../../../src/shared/settings";
import { DEFAULT_SETTINGS, invalidSettings, parseSettings } from "../../../src/shared/settings";
import type { DataLayout } from "../config/dataDir";
import { withUnavailableOptions } from "../sources/unavailableOptions";

/** The part of fs/promises the store uses. */
export interface SettingsFs {
  readFile(file: string, encoding: "utf8"): Promise<string>;
}

/** What {@link loadSettings} needs. */
export interface LoadSettingsOptions {
  readonly layout: Pick<DataLayout, "settingsFile" | "settingsBackupFile">;
  readonly fs: SettingsFs;
  readonly log: { info(message: string): void; warn(message: string): void };
}

/**
 * Read the settings: the file, else its backup, else the defaults.
 * @param options the files, the file system and the logger
 * @returns the settings
 */
export async function loadSettings(options: LoadSettingsOptions): Promise<AppSettings> {
  const { layout, log } = options;
  const main = await readSettingsFile(layout.settingsFile, options.fs);
  if (main.kind === "ok") return usable(main, "settings.json", log);
  if (main.kind === "missing") {
    log.info("No settings.json yet: the defaults apply.");
    return DEFAULT_SETTINGS;
  }
  log.warn(`settings.json cannot be used (${main.reason}); trying the backup.`);
  const backup = await readSettingsFile(layout.settingsBackupFile, options.fs);
  if (backup.kind === "ok") return usable(backup, "The backup", log);
  log.warn("The backup cannot be used either: the defaults apply.");
  return DEFAULT_SETTINGS;
}

type ReadResult =
  /** `invalid`: the names of the fields whose default applies because the saved value is not valid. */
  | { readonly kind: "ok"; readonly settings: AppSettings; readonly invalid: readonly string[] }
  | { readonly kind: "missing" }
  | { readonly kind: "broken"; readonly reason: string };

/**
 * The settings of a file; the log names the fields that were not valid (never their values).
 * @param file what was read
 * @param name what the log calls the file
 * @param log the logger
 * @returns the settings
 */
function usable(
  file: Extract<ReadResult, { kind: "ok" }>,
  name: string,
  log: LoadSettingsOptions["log"],
): AppSettings {
  if (file.invalid.length > 0) log.warn(`${name}: defaults are used for ${file.invalid.join(", ")}.`);
  return file.settings;
}

/**
 * Read and parse one settings file.
 * @param file its path
 * @param fs the file system
 * @returns the settings, or why there are none
 */
async function readSettingsFile(file: string, fs: SettingsFs): Promise<ReadResult> {
  let text: string;
  try {
    text = await fs.readFile(file, "utf8");
  } catch (error) {
    const code = errorCode(error);
    return code === "ENOENT" ? { kind: "missing" } : { kind: "broken", reason: `it cannot be read, ${code}` };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { kind: "broken", reason: "it is no valid JSON" };
  }
  const settings = parseSettings(raw);
  return settings
    ? { kind: "ok", settings: withUnavailableOptions(settings), invalid: invalidSettings(raw as object) }
    : { kind: "broken", reason: "it is no JSON object" };
}
