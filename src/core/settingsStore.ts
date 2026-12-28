/**
 * The settings while the app or the server runs: the one source of truth, which the window or every
 * browser sees (D118). A change is checked field by field with the schema, written to `settings.json`
 * atomically (a temporary file that is flushed, the previous file kept as `settings.json.bak`, then a rename) and only
 * then taken over, so the file and the running app never disagree. Changes run one after the other.
 */

import { errorCode } from "./security";
import { retryLocked } from "./lockedFile";
import { readSettingsFile } from "./settingsFile";
import type { LoadedSettings, SettingsFiles, SettingsFs, SettingsLimits } from "./settingsFile";
import { AppSettingsSchema, modeExists, withoutGoneCards } from "../shared/settings";
import type { AppSettings } from "../shared/settings";

/** The version of the file's layout, written as `schemaVersion` (a newer file with unknown fields still loads). */
export const SETTINGS_SCHEMA_VERSION = 1;

/** An open file that can be flushed. */
export interface SyncedFile {
  writeFile(data: string): Promise<void>;
  sync(): Promise<void>;
  close(): Promise<void>;
}

/** The part of fs/promises the store reads and writes with. */
export interface SettingsWriteFs extends SettingsFs {
  open(file: string, flags: "w", mode: number): Promise<SyncedFile>;
  copyFile(from: string, to: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
}

/** The names of the settings. */
export type SettingKey = keyof AppSettings;

/** The outcome of a change. */
export type UpdateResult =
  | {
      readonly ok: true;
      readonly settings: AppSettings;
      /** The settings before this change (the same object when nothing changed). */
      readonly previous: AppSettings;
      readonly changed: readonly SettingKey[];
    }
  | { readonly ok: false; readonly reason: "invalid"; readonly invalid: readonly string[] }
  /** The caller did not allow this change. */
  | { readonly ok: false; readonly reason: "refused" }
  | { readonly ok: false; readonly reason: "writeFailed" };

/** Decides about a valid change before it is written, with the settings before and after it. */
export type AllowChange = (previous: AppSettings, next: AppSettings) => boolean;

/** What the store needs. */
export interface SettingsStoreOptions {
  /** The settings read at the start. */
  readonly initial: Pick<LoadedSettings, "settings">;
  readonly files: SettingsFiles;
  readonly fs: SettingsWriteFs;
  /** What this variant of the app cannot offer; nothing when it is left out. */
  readonly limits?: SettingsLimits;
  readonly log: { warn(message: string): void };
  /** The clock the display follows, in milliseconds since 1970: it stamps the start of the colour cycle. */
  readonly now: () => number;
}

/** The settings and their changes. */
export class SettingsStore {
  private current: AppSettings;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly options: SettingsStoreOptions;
  /** Whether the last backup failed (it was reported then). */
  private backupFailed = false;

  /** @param options the first settings, the files and the log */
  constructor(options: SettingsStoreOptions) {
    this.options = options;
    this.current = options.initial.settings;
  }

  /** @returns the settings now */
  get(): AppSettings {
    return this.current;
  }

  /**
   * Change some settings. Nothing changes unless every given field is valid and the file could be written.
   * @param patch the fields to change, as an object (untrusted)
   * @param allowed whether the change may be made
   * @returns the new settings and which fields changed, or why not
   */
  update(patch: unknown, allowed: AllowChange = () => true): Promise<UpdateResult> {
    const result = this.queue.then(() => this.apply(patch, allowed));
    this.queue = result.catch(() => undefined);
    return result;
  }

  /**
   * Wait for the changes made so far.
   * @returns resolves when each of them is written or refused
   */
  async idle(): Promise<void> {
    await this.queue;
  }

  /**
   * Check, write and take over one change.
   * @param patch the fields to change
   * @param allowed whether the change may be made
   * @returns the outcome
   */
  private async apply(patch: unknown, allowed: AllowChange): Promise<UpdateResult> {
    if (typeof patch !== "object" || patch === null || Array.isArray(patch)) {
      return { ok: false, reason: "invalid", invalid: ["(body)"] };
    }
    const { limits } = this.options;
    const next: Record<string, unknown> = { ...this.current };
    const invalid: string[] = [];
    for (const [key, raw] of Object.entries(patch)) {
      const field = Object.hasOwn(AppSettingsSchema.shape, key)
        ? AppSettingsSchema.shape[key as SettingKey].safeParse(raw)
        : null;
      const accepted = field?.success && (limits?.accepts(key as SettingKey, field.data) ?? true);
      if (accepted) next[key] = field.data;
      else invalid.push(key);
    }
    if (
      Object.hasOwn(patch, "screenMode") &&
      !modeExists((next as AppSettings).screenMode, (next as AppSettings).customapiCards)
    ) {
      invalid.push("screenMode");
    }
    if (invalid.length > 0) return { ok: false, reason: "invalid", invalid };
    // The start of the colour cycle is read off this clock, whatever the client sent: the display follows it, and a
    // browser whose clock is wrong must neither stop the cycle nor make it jump.
    if (typeof next["appColorCycleSince"] === "number" && Object.hasOwn(patch, "appColorCycleSince")) {
      next["appColorCycleSince"] = this.options.now();
    }
    // A deleted own card leaves the selection and the rotation with it.
    const settings = withoutGoneCards(next as AppSettings);
    const changed = (Object.keys(settings) as SettingKey[]).filter(
      (key) => JSON.stringify(settings[key]) !== JSON.stringify(this.current[key]),
    );
    const previous = this.current;
    if (changed.length === 0) return { ok: true, settings: previous, previous, changed };
    if (!allowed(previous, settings)) return { ok: false, reason: "refused" };
    try {
      await this.write(settings);
    } catch (error) {
      this.options.log.warn(
        `settings.json could not be written (${errorCode(error)}); the change was not saved.`,
      );
      return { ok: false, reason: "writeFailed" };
    }
    this.current = settings;
    return { ok: true, settings, previous, changed };
  }

  /**
   * Write the file: a flushed temporary file, the old file kept as the backup, then the rename.
   * @param settings what to write
   * @throws Error when a step fails; the settings on the disk are then the old ones
   */
  private async write(settings: AppSettings): Promise<void> {
    const { files, fs } = this.options;
    const { settingsFile } = files;
    const previous = await readSettingsFile(settingsFile, fs);
    // It may hold what nobody has read: it is not replaced.
    if (previous.kind === "unreadable") throw previous.error;
    const temporary = `${settingsFile}.tmp`;
    const file = await retryLocked(() => fs.open(temporary, "w", 0o600));
    try {
      await file.writeFile(
        `${JSON.stringify({ schemaVersion: SETTINGS_SCHEMA_VERSION, ...settings }, null, 2)}\n`,
      );
      await file.sync();
    } finally {
      await file.close();
    }
    // A broken file never replaces the good backup: when the rename fails, that one is all there is.
    if (previous.kind === "ok") await this.keepBackup();
    await retryLocked(() => fs.rename(temporary, settingsFile));
  }

  /** Keep the file that is about to be replaced. A failure is logged once, and the write goes on. */
  private async keepBackup(): Promise<void> {
    const { files, fs, log } = this.options;
    try {
      await retryLocked(() => fs.copyFile(files.settingsFile, files.settingsBackupFile));
      this.backupFailed = false;
    } catch (error) {
      if (this.backupFailed) return;
      this.backupFailed = true;
      log.warn(`The backup of settings.json could not be written (${errorCode(error)}).`);
    }
  }
}
