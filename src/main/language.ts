/**
 * The language of the app on the main-process side: which one is saved, which one this run uses,
 * saving a new choice. The choice lives in the start-up config file because the main process needs it
 * before any window or the renderer's `localStorage` exists (tray menu, dialog titles). A changed choice
 * reloads the main window, so every text is drawn again in the new language.
 */

import { readStartupConfig, writeStartupConfig } from "./startupConfig";
import type { StartupFs } from "./startupConfig";
import type { IpcRegistrar } from "../sourcekit/host/templateSourceIpc";
import type { IsMainRenderer } from "../core/ipcAuth";
import { resolveLanguage } from "../shared/i18n/languages";
import type { Language, LanguagePreference, LanguageState } from "../shared/i18n/languages";
import { setLanguage } from "../shared/i18n/translate";
import { parseIpcArgs } from "../shared/ipc";

/** What the language service needs. */
export interface LanguageServiceOptions {
  /** Absolute path of the start-up config file. */
  readonly file: string;
  /** The preferred languages of the operating system, most preferred first. */
  readonly systemLanguages: () => readonly string[];
  /** The file system (default: the real one). */
  readonly fs?: StartupFs;
}

/** The saved language choice and the language of this run. */
export class LanguageService {
  private preference: LanguagePreference;
  private readonly options: LanguageServiceOptions;

  /** @param options the config file and the language list of the operating system */
  constructor(options: LanguageServiceOptions) {
    this.options = options;
    this.preference = readStartupConfig(options.file, options.fs).language;
    setLanguage(this.language);
  }

  /** @returns the language texts are shown in (the choice resolved against the operating system) */
  get language(): Language {
    return resolveLanguage(this.preference, this.options.systemLanguages());
  }

  /** @returns what a page needs to know: the choice, the language, and what "system" stands for */
  get state(): LanguageState {
    return {
      preference: this.preference,
      language: this.language,
      systemLanguage: resolveLanguage("system", this.options.systemLanguages()),
    };
  }

  /**
   * Save a new choice and use it from now on in this process.
   * @param preference the choice
   * @returns whether the language of the texts changed
   * @throws Error when the choice cannot be saved
   */
  set(preference: LanguagePreference): boolean {
    const before = this.language;
    const { file, fs } = this.options;
    try {
      writeStartupConfig(file, { ...readStartupConfig(file, fs), language: preference }, fs);
    } catch {
      // The system's message names the path (and with it the user name): it must not reach the log.
      throw new Error("The language could not be saved.");
    }
    this.preference = preference;
    setLanguage(this.language);
    return this.language !== before;
  }
}

/** What the channels need besides the service. */
export interface LanguageIpcOptions {
  readonly ipc: Pick<IpcRegistrar, "handle" | "on">;
  readonly isMainRenderer: IsMainRenderer;
  readonly service: LanguageService;
  /** Called after a choice was saved and changed the language (rebuild the tray menu, reload the window). */
  readonly onChanged: () => void;
}

/**
 * Register `app:getLanguage` (synchronous: the page needs it before it draws) and `app:setLanguage`.
 * @param options the sender check, the service and what to do after a change
 */
export function registerLanguageIpc(options: LanguageIpcOptions): void {
  const { ipc, isMainRenderer, service, onChanged } = options;

  ipc.on("app:getLanguage", (event, ...args) => {
    const authorized = isMainRenderer(event);
    // A synchronous call must always be answered, or the page waits for ever.
    (event as unknown as { returnValue: unknown }).returnValue = authorized ? service.state : null;
    if (authorized) parseIpcArgs("app:getLanguage", args);
  });

  ipc.handle("app:setLanguage", (event, ...args): void => {
    if (!isMainRenderer(event)) throw new Error("Unauthorized renderer.");
    const [preference] = parseIpcArgs("app:setLanguage", args);
    if (service.set(preference)) onChanged();
  });
}
