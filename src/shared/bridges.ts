/**
 * Typed bridge contracts exposed by the preload script to the renderer, plus
 * the payload shapes passed over IPC. Shared between preload.ts (which
 * implements the bridges) and renderer.ts (which consumes them) so the two
 * sides cannot drift apart. Payload shapes are derived from the Zod schemas
 * in ipc.ts (type-only imports here, so the sandboxed preload bundle does not
 * pull in zod).
 */

import type { LanguagePreference } from "./i18n/languages";
import type { GalleryFolder, WebsiteCaptureResult } from "./ipc";
import type { LogLevel } from "./diagnostics/logger";
import type { ReportContext } from "./diagnostics/report";
import type { OwnName } from "../sources/customapi/ownCards";

export type { GalleryFolder, WebsiteCaptureResult };

export interface WebsiteCaptureBridge {
  /** Validate and load a URL, scrolled to x/y (CSS pixels); resolves with the normalized URL. */
  load(url: string, scrollX: number, scrollY: number): Promise<string>;
  /** Capture a frame; the result is unvalidated IPC data (parse it). */
  capture(): Promise<unknown>;
  /**
   * Open the page in the setup window (the display's size, modal), scrolled to x/y; resolves when the window was
   * closed, with the scroll position it was left at or null. Unvalidated IPC data (parse with WebsiteScrollSchema).
   */
  setup(url: string, scrollX: number, scrollY: number): Promise<unknown>;
  /** Leave the website: close the display page (and a setup window). */
  clear(): void;
}

/**
 * The one bridge of all card sources. A channel is `<name>:<action>`; the preload script refuses every other one. The
 * typed calls of a source are in its `options/bridge.ts`, built with `sourcekit/options/cardBridge.ts`.
 */
export interface CardSourcesBridge {
  /** Call the main process; the answer is unvalidated IPC data (parse it). */
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  /** Tell the main process something, without an answer. */
  send(channel: string, ...args: unknown[]): void;
  /** Listen to an event of the main process; its values are unvalidated. */
  on(channel: string, callback: (...args: unknown[]) => void): void;
}

export interface GalleryBridge {
  /** Folder dialog; null when cancelled, otherwise unvalidated IPC data (parse with GalleryFolderSchema). */
  pickFolder(): Promise<unknown>;
  /** Rescan the confirmed folder; unvalidated IPC data (parse with GalleryFolderSchema). */
  useFolder(path: string): Promise<unknown>;
  readImage(path: string): Promise<string | null>;
}

export interface StartupBridge {
  /** Tell the main process that the page shows the saved settings. */
  reportReady(): void;
}

/** The saved settings; the main process owns them (D118). */
export interface SettingsBridge {
  /** All settings; unvalidated IPC data (parse with parseSettings). */
  load(): Promise<unknown>;
  /** Save the changed ones, without the own cards; true once they are on the disk. */
  save(patch: Readonly<Record<string, unknown>>): Promise<unknown>;
}

/** What the card views and the window need to know about the display. */
export interface ViewLayoutBridge {
  /** Tell the main process the size the cards are rendered at (the frame size in the current orientation) and whether the display is round. */
  setLayoutSize(width: number, height: number, round: boolean): void;
  /** Ask the main process to give the window this content width (and the height of its content) for the preview. */
  fitWindow(contentWidth: number): void;
}

/** Tray menu shortcuts for the content modes. */
export interface TrayBridge {
  /** Report the usable content modes, the active one and the names of the own cards (rebuilds the tray menu). */
  reportModes(available: readonly string[], current: string, names: readonly OwnName[]): void;
  /** Called when the user picks a mode in the tray menu; the value is unvalidated. */
  onSelectMode(callback: (mode: unknown) => void): void;
}

export interface LoggerBridge {
  append(level: LogLevel, message: string): void;
}

export interface SystemBridge {
  onSuspend(callback: () => void): void;
  onResume(callback: () => void): void;
  /** The app is quitting: turn the display off, then call displayReleased(). */
  onQuit(callback: () => void): void;
  /** The display is released: the app may quit. */
  displayReleased(): void;
  onDisplayChanged(callback: () => void): void;
  /** Whether the user can see the window: shown, not minimized, not hidden to the tray. */
  onVisibilityChanged(callback: (visible: boolean) => void): void;
  /** The accent colour of Windows; unvalidated IPC data (parse with AccentColorResultSchema). */
  getAccentColor(): Promise<unknown>;
  /** Called when the user changes the accent colour in the Windows settings; the value is unvalidated (parse with AccentColorResultSchema). */
  onAccentColorChanged(callback: (color: unknown) => void): void;
}

/** The language of the app: what it was at the start of the page, and the user's choice. */
export interface LanguageBridge {
  /** The saved choice, the language of this run and what "system" stands for (read once, before the page draws); unvalidated IPC data (parse with parseLanguageState). */
  readonly state: unknown;
  /** Save the choice. A changed language reloads the window, so the page that calls this is replaced. */
  set(preference: LanguagePreference): Promise<void>;
}

/** The update check (D84): looks for a newer release on GitHub; nothing is downloaded or installed. */
export interface UpdatesBridge {
  /** The on/off choice and the newer version, if one was found; unvalidated IPC data (parse with UpdateStatusSchema). */
  status(): Promise<unknown>;
  /** Turn the automatic check on or off and save the choice. */
  setAutomatic(automatic: boolean): Promise<void>;
  /** Check now; unvalidated IPC data (parse with UpdateCheckResultSchema). */
  check(): Promise<unknown>;
  /** Open the page of the found version in the browser. */
  openRelease(): Promise<void>;
  /** Called when a newer version was found (ask `status` for it). */
  onAvailable(callback: () => void): void;
}

export interface AppInfoBridge {
  isPackaged(): Promise<boolean>;
  /** The version of the app (from package.json), shown in the settings. */
  getVersion(): Promise<string>;
  /** Copy the problem report (versions, system, last log lines) to the clipboard. */
  copyReport(context: ReportContext): Promise<void>;
  /** Open the issue form in the default browser, filled with the variant and the display name. */
  openIssue(context: ReportContext): Promise<void>;
  /** Open one of the allowed addresses (shared/app/infoLinks.ts) in the default browser. */
  openExternal(url: string): Promise<void>;
  /** The saved rendering choice and the one of this run; unvalidated IPC data (parse with RenderingStatusSchema). */
  getRendering(): Promise<unknown>;
  /** Save the rendering choice for the next start (true: software rendering, less memory, more processor load). */
  setSoftwareRendering(enabled: boolean): Promise<void>;
  /** Quit and start the app again (applies the saved rendering choice). */
  restart(): Promise<void>;
}
