/**
 * The settings of the server while it runs: the one source of truth that every
 * browser sees. A change is checked field by field with the schema of the exe, written to `settings.json`
 * atomically (a temporary file that is flushed, the previous file kept as `settings.json.bak`, then a rename) and only
 * then taken over, so the file and the running server never disagree. Changes run one after the other.
 */

import { errorCode } from "../../../src/core/security";
import { AppSettingsSchema, modeExists, sourceOf, withoutGoneCards } from "../../../src/shared/settings";
import type { AppSettings } from "../../../src/shared/settings";
import type { DataLayout } from "../config/dataDir";
import { availableSources } from "../sources/sourceTable";
import type { ServerScreenMode } from "../sources/sourceTable";
import { UNAVAILABLE_OPTIONS } from "../sources/unavailableOptions";
import type { UnavailableOptionName } from "../sources/unavailableOptions";

/** The version of the file's layout, written as `schemaVersion` (a newer file with unknown fields still loads). */
export const SETTINGS_SCHEMA_VERSION = 1;

/** An open file that can be flushed. */
export interface SyncedFile {
  writeFile(data: string): Promise<void>;
  sync(): Promise<void>;
  close(): Promise<void>;
}

/** The part of fs/promises the store writes with. */
export interface SettingsWriteFs {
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
  readonly initial: AppSettings;
  readonly layout: Pick<DataLayout, "settingsFile" | "settingsBackupFile">;
  readonly fs: SettingsWriteFs;
  readonly log: { warn(message: string): void };
  /** The server's clock, in milliseconds since 1970: it stamps the start of the colour cycle. */
  readonly now: () => number;
}

/**
 * Check a value for one setting beyond its schema: what the server cannot offer.
 * @param key the setting
 * @param value the value, already valid for the schema
 * @returns true when the server accepts it
 */
function acceptedByServer(key: SettingKey, value: unknown): boolean {
  if (key === "screenMode") return availableSources().includes(sourceOf(value as ServerScreenMode));
  if (key in UNAVAILABLE_OPTIONS) return value === UNAVAILABLE_OPTIONS[key as UnavailableOptionName].value;
  return true;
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
    this.current = options.initial;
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
   * Check, write and take over one change.
   * @param patch the fields to change
   * @param allowed whether the change may be made
   * @returns the outcome
   */
  private async apply(patch: unknown, allowed: AllowChange): Promise<UpdateResult> {
    if (typeof patch !== "object" || patch === null || Array.isArray(patch)) {
      return { ok: false, reason: "invalid", invalid: ["(body)"] };
    }
    const next: Record<string, unknown> = { ...this.current };
    const invalid: string[] = [];
    for (const [key, raw] of Object.entries(patch)) {
      const field = Object.hasOwn(AppSettingsSchema.shape, key)
        ? AppSettingsSchema.shape[key as SettingKey].safeParse(raw)
        : null;
      if (field?.success && acceptedByServer(key as SettingKey, field.data)) next[key] = field.data;
      else invalid.push(key);
    }
    if (
      Object.hasOwn(patch, "screenMode") &&
      !modeExists((next as AppSettings).screenMode, (next as AppSettings).customapiCards)
    ) {
      invalid.push("screenMode");
    }
    if (invalid.length > 0) return { ok: false, reason: "invalid", invalid };
    // The start of the colour cycle is read off the server's clock, whatever the client sent: the display follows that
    // clock, and a browser whose clock is wrong must neither stop the cycle nor make it jump.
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
        `settings.json could not be written (${errorCode(error)}); the change was not applied.`,
      );
      return { ok: false, reason: "writeFailed" };
    }
    this.current = settings;
    return { ok: true, settings, previous, changed };
  }

  /**
   * Write the file: a flushed temporary file, the old file kept as the backup, then the rename.
   * @param settings what to write
   */
  private async write(settings: AppSettings): Promise<void> {
    const { settingsFile, settingsBackupFile } = this.options.layout;
    const temporary = `${settingsFile}.tmp`;
    const file = await this.options.fs.open(temporary, "w", 0o600);
    try {
      await file.writeFile(
        `${JSON.stringify({ schemaVersion: SETTINGS_SCHEMA_VERSION, ...settings }, null, 2)}\n`,
      );
      await file.sync();
    } finally {
      await file.close();
    }
    await this.options.fs.copyFile(settingsFile, settingsBackupFile).then(
      () => {
        this.backupFailed = false;
      },
      (error: unknown) => {
        const code = errorCode(error);
        // There is nothing to keep before the first write.
        if (code === "ENOENT" || this.backupFailed) return;
        this.backupFailed = true;
        this.options.log.warn(`The backup of settings.json could not be written (${code}).`);
      },
    );
    await this.options.fs.rename(temporary, settingsFile);
  }
}
