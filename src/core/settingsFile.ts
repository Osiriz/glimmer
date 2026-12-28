/**
 * The settings on the disk, in the app and on the server alike (D118): one JSON file in the data folder, read with a lenient schema
 * (`parseSettings`: a missing or invalid field falls back to its default on its own).
 *
 * It can be edited by hand (it is read at the start) and is written by the settings store
 * (`settingsStore.ts`). A file that cannot be read or parsed falls back to the backup the writes keep, then to the
 * defaults; the app always starts.
 */

import * as path from "node:path";
import { errorCode } from "./security";
import { retryLocked } from "./lockedFile";
import type { AppSettings, KeptCard } from "../shared/settings";
import {
  DEFAULT_SETTINGS,
  hasCompleteSettings,
  invalidSettings,
  parseSettings,
  takeOutKeptCards,
} from "../shared/settings";

/** Where the settings are. */
export interface SettingsFiles {
  /** The settings. */
  readonly settingsFile: string;
  /** The previous settings, kept by every write. */
  readonly settingsBackupFile: string;
}

/**
 * The settings files of a data folder.
 * @param dataDir the data folder
 * @returns their paths
 */
export function settingsFiles(dataDir: string): SettingsFiles {
  return {
    settingsFile: path.join(dataDir, "settings.json"),
    settingsBackupFile: path.join(dataDir, "settings.json.bak"),
  };
}

/** What a variant of the app cannot offer. The Windows app offers everything. */
export interface SettingsLimits {
  /** Whether a value that is valid for the schema can be chosen here. */
  readonly accepts: (key: keyof AppSettings, value: unknown) => boolean;
  /** The settings of a file as this variant can use them, whatever the file says. */
  readonly adjust: (settings: AppSettings) => AppSettings;
}

/** The version of the file's layout, written as `schemaVersion` (a newer file with unknown fields still loads). */
export const SETTINGS_SCHEMA_VERSION = 1;

/** The part of fs/promises the settings are read with. */
export interface SettingsFs {
  readFile(file: string, encoding: "utf8"): Promise<string>;
}

/** An open file that can be flushed. */
export interface SyncedFile {
  writeFile(data: string): Promise<void>;
  sync(): Promise<void>;
  close(): Promise<void>;
}

/** The part of fs/promises the settings are written with. */
export interface SettingsWriteFs extends SettingsFs {
  open(file: string, flags: "w", mode: number): Promise<SyncedFile>;
  copyFile(from: string, to: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
}

/** What {@link loadSettings} needs. */
export interface LoadSettingsOptions {
  readonly files: SettingsFiles;
  readonly fs: SettingsFs;
  readonly limits?: SettingsLimits;
  readonly log: { info(message: string): void; warn(message: string): void };
}

/** The settings of a start. */
export interface LoadedSettings {
  readonly settings: AppSettings;
  /** Whether somebody has set the app up before: a file was there, with every field a version always had. */
  readonly complete: boolean;
  /** The own cards this version cannot read. They are written again with every change. */
  readonly kept: readonly KeptCard[];
  /** Whether `settings.json` is there but could not be read: what it holds is newer than these settings. */
  readonly unread: boolean;
}

/** The start of a new installation. */
const NEW_INSTALLATION: LoadedSettings = {
  settings: DEFAULT_SETTINGS,
  complete: false,
  kept: [],
  unread: false,
};

/**
 * Read the settings: the file, else its backup, else the defaults.
 * @param options the files, the file system and the logger
 * @returns the settings
 */
export async function loadSettings(options: LoadSettingsOptions): Promise<LoadedSettings> {
  const { files, fs, log } = options;
  const main = await readSettingsFile(files.settingsFile, fs);
  if (main.kind === "ok") return usable(main, "settings.json", options);
  const backup = await readSettingsFile(files.settingsBackupFile, fs);
  if (main.kind === "missing" && backup.kind === "missing") {
    log.info("No settings.json yet: the defaults apply.");
    return NEW_INSTALLATION;
  }
  log.warn(`settings.json cannot be used (${reasonOf(main)}); trying the backup.`);
  const unread = main.kind === "unreadable";
  if (backup.kind === "ok") return { ...usable(backup, "The backup", options), unread };
  log.warn("The backup cannot be used either: the defaults apply.");
  return { ...NEW_INSTALLATION, unread };
}

/** What a settings file holds. */
export type SettingsFileContent =
  /** `invalid`: the names of the fields whose default applies because the saved value is not valid. */
  | {
      readonly kind: "ok";
      readonly settings: AppSettings;
      readonly complete: boolean;
      readonly invalid: readonly string[];
      readonly kept: readonly KeptCard[];
    }
  | { readonly kind: "missing" }
  /** It was read, but holds no settings. */
  | { readonly kind: "broken"; readonly reason: string }
  /** It is there, but could not be read, also not after a moment: what it holds is not known. */
  | { readonly kind: "unreadable"; readonly error: unknown };

/**
 * Why a file is of no use.
 * @param file what was read
 * @returns the reason for the log
 */
function reasonOf(file: Exclude<SettingsFileContent, { kind: "ok" }>): string {
  if (file.kind === "missing") return "it is missing";
  return file.kind === "broken" ? file.reason : `it cannot be read, ${errorCode(file.error)}`;
}

/**
 * The settings of a file; the log names the fields that were not valid (never their values).
 * @param file what was read
 * @param name what the log calls the file
 * @param options the logger and what this variant cannot offer
 * @returns the settings
 */
export function usable(
  file: Extract<SettingsFileContent, { kind: "ok" }>,
  name: string,
  options: { readonly limits?: SettingsLimits | undefined; readonly log: { warn(message: string): void } },
): LoadedSettings {
  if (file.invalid.length > 0) {
    options.log.warn(`${name}: defaults are used for ${file.invalid.join(", ")}.`);
  }
  const { settings, complete, kept } = file;
  if (kept.length > 0) {
    options.log.warn(
      `${name}: ${kept.length} of the own content sources cannot be read by this version. They are kept as they are.`,
    );
  }
  return { settings: options.limits?.adjust(settings) ?? settings, complete, kept, unread: false };
}

/**
 * Read and parse one settings file; one that is locked is tried again for a moment.
 * @param file its path
 * @param fs the file system
 * @returns the settings, or why there are none
 */
export async function readSettingsFile(file: string, fs: SettingsFs): Promise<SettingsFileContent> {
  let text: string;
  try {
    text = await retryLocked(() => fs.readFile(file, "utf8"));
  } catch (error) {
    return errorCode(error) === "ENOENT" ? { kind: "missing" } : { kind: "unreadable", error };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { kind: "broken", reason: "it is no valid JSON" };
  }
  if (typeof raw !== "object" || raw === null) return { kind: "broken", reason: "it is no JSON object" };
  const { readable, kept } = takeOutKeptCards(raw);
  const settings = parseSettings(readable);
  return settings
    ? {
        kind: "ok",
        settings,
        complete: hasCompleteSettings(readable),
        invalid: invalidSettings(readable),
        kept,
      }
    : { kind: "broken", reason: "it is no JSON object" };
}

/**
 * Write the settings: a flushed temporary file, the old file kept as the backup, then the rename. So there is a complete
 * file at any moment, whenever the app ends. A damaged file is kept as `settings.json.broken`: somebody may have edited it.
 * @param files where the settings are
 * @param fs the file system
 * @param content the settings
 * @returns the error code when the old file could not be kept as the backup, else null
 * @throws Error when a step fails; the settings on the disk are then the old ones
 */
export async function writeSettingsFile(
  files: SettingsFiles,
  fs: SettingsWriteFs,
  content: object,
): Promise<string | null> {
  const { settingsFile, settingsBackupFile } = files;
  const previous = await readSettingsFile(settingsFile, fs);
  // It may hold what nobody has read: it is not replaced.
  if (previous.kind === "unreadable") throw previous.error;
  const temporary = `${settingsFile}.tmp`;
  const file = await retryLocked(() => fs.open(temporary, "w", 0o600));
  try {
    const text = JSON.stringify({ schemaVersion: SETTINGS_SCHEMA_VERSION, ...content }, null, 2);
    await file.writeFile(`${text}\n`);
    await file.sync();
  } finally {
    await file.close();
  }
  // A broken file never replaces the good backup: when the rename fails, that one is all there is.
  const copy = previous.kind === "ok" ? settingsBackupFile : `${settingsFile}.broken`;
  const backupProblem =
    previous.kind === "missing"
      ? null
      : await retryLocked(() => fs.copyFile(settingsFile, copy)).then(() => null, errorCode);
  await retryLocked(() => fs.rename(temporary, settingsFile));
  return backupProblem;
}
