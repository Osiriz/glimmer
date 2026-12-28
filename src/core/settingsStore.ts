/**
 * The settings while the app or the server runs: the one source of truth, which the window or every
 * browser sees (D118). A change is checked field by field with the schema, written to `settings.json`
 * atomically (a temporary file that is flushed, the previous file kept as `settings.json.bak`, then a rename) and only
 * then taken over, so the file and the running app never disagree. Changes run one after the other.
 */

import { errorCode } from "./security";
import { readSettingsFile, usable, writeSettingsFile } from "./settingsFile";
import type { LoadedSettings, SettingsFiles, SettingsLimits, SettingsWriteFs } from "./settingsFile";
import { AppSettingsSchema, modeExists, withKeptCards, withoutGoneCards } from "../shared/settings";
import type { AppSettings, KeptCard } from "../shared/settings";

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
  readonly initial: Pick<LoadedSettings, "settings" | "kept"> & Partial<Pick<LoadedSettings, "unread">>;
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
  private keptCards: readonly KeptCard[];
  private queue: Promise<unknown> = Promise.resolve();
  private readonly options: SettingsStoreOptions;
  /** Whether the last backup failed (it was reported then). */
  private backupFailed = false;
  /** Whether the file holds settings that nobody has read: it was locked at the start. */
  private unread: boolean;

  /** @param options the first settings, the files and the log */
  constructor(options: SettingsStoreOptions) {
    this.options = options;
    this.current = options.initial.settings;
    this.keptCards = options.initial.kept;
    this.unread = options.initial.unread ?? false;
  }

  /** @returns the settings now */
  get(): AppSettings {
    return this.current;
  }

  /** @returns the own cards this version cannot read */
  kept(): readonly KeptCard[] {
    return this.keptCards;
  }

  /**
   * Delete one of the own cards this version cannot read, also from the file.
   * @param id its id
   * @returns false when the file could not be written; the card is still there then
   */
  dropKept(id: string): Promise<boolean> {
    const result = this.queue.then(
      async () =>
        (await this.readAgain()) &&
        this.write(
          this.current,
          this.keptCards.filter((card) => card.id !== id),
        ),
    );
    this.queue = result;
    return result;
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
    if (!(await this.readAgain())) return { ok: false, reason: "writeFailed" };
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
    if (!(await this.write(settings, this.keptCards))) return { ok: false, reason: "writeFailed" };
    return { ok: true, settings, previous, changed };
  }

  /**
   * Take over the settings of a file that could not be read at the start, before the first change would replace them.
   * What runs already goes on with the settings of the start until it is changed or started again.
   * @returns false while the file still cannot be read: nothing may be written then
   */
  private async readAgain(): Promise<boolean> {
    if (!this.unread) return true;
    const { files, fs, limits, log } = this.options;
    const file = await readSettingsFile(files.settingsFile, fs);
    if (file.kind === "unreadable") {
      log.warn(`settings.json still cannot be read (${errorCode(file.error)}); the change was not saved.`);
      return false;
    }
    this.unread = false;
    if (file.kind !== "ok") return true;
    const { settings, kept } = usable(file, "settings.json", { limits, log });
    this.current = settings;
    this.keptCards = kept;
    log.warn(
      "settings.json can be read again: its settings are kept, and all of them apply after a restart.",
    );
    return true;
  }

  /**
   * Write the file and take over what is in it now. A backup that could not be kept is logged once, and the write counts.
   * @param settings the settings
   * @param kept the own cards this version cannot read
   * @returns false when it could not be written: nothing has changed then, here and on the disk
   */
  private async write(settings: AppSettings, kept: readonly KeptCard[]): Promise<boolean> {
    const { files, fs, log } = this.options;
    let backupProblem: string | null;
    try {
      backupProblem = await writeSettingsFile(files, fs, withKeptCards(settings, kept));
    } catch (error) {
      log.warn(`settings.json could not be written (${errorCode(error)}); the change was not saved.`);
      return false;
    }
    this.current = settings;
    this.keptCards = kept;
    if (backupProblem !== null && !this.backupFailed) {
      log.warn(`The backup of settings.json could not be written (${backupProblem}).`);
    }
    this.backupFailed = backupProblem !== null;
    return true;
  }
}
