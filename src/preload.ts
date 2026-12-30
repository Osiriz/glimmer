import { contextBridge, ipcRenderer } from "electron";
import type {
  AppInfoBridge,
  CardSourcesBridge,
  LanguageBridge,
  GalleryBridge,
  LoggerBridge,
  SettingsBridge,
  StartupBridge,
  SystemBridge,
  TrayBridge,
  UpdatesBridge,
  ViewLayoutBridge,
  WebsiteCaptureBridge,
} from "./shared/bridges";
import type { LanguagePreference } from "./shared/i18n/languages";
import type { LogLevel } from "./shared/diagnostics/logger";
import type { ReportContext } from "./shared/diagnostics/report";
import { TEMPLATE_MODES } from "./sources/names";

const websiteCapture: WebsiteCaptureBridge = {
  load: (url: string, scrollX: number, scrollY: number) =>
    ipcRenderer.invoke("website:load", url, scrollX, scrollY) as Promise<string>,
  // Returned as unknown: the renderer validates it (WebsiteCaptureResultSchema).
  capture: () => ipcRenderer.invoke("website:capture") as Promise<unknown>,
  // Returned as unknown: the renderer validates it (WebsiteScrollSchema).
  setup: (url: string, scrollX: number, scrollY: number) =>
    ipcRenderer.invoke("website:setup", url, scrollX, scrollY) as Promise<unknown>,
  clear: () => {
    ipcRenderer.send("website:clear");
  },
};

contextBridge.exposeInMainWorld("websiteCapture", websiteCapture);

const viewLayout: ViewLayoutBridge = {
  setLayoutSize: (width: number, height: number, round: boolean) => {
    ipcRenderer.send("view:setLayoutSize", width, height, round);
  },
  fitWindow: (contentWidth: number) => {
    ipcRenderer.send("view:fitWindow", contentWidth);
  },
};

contextBridge.exposeInMainWorld("viewLayout", viewLayout);

const gallery: GalleryBridge = {
  // Returned as unknown: the renderer validates them (GalleryFolderSchema).
  pickFolder: () => ipcRenderer.invoke("gallery:pickFolder") as Promise<unknown>,
  useFolder: (path: string) => ipcRenderer.invoke("gallery:useFolder", path) as Promise<unknown>,
  readImage: (path: string) => ipcRenderer.invoke("gallery:readImage", path) as Promise<string | null>,
};

contextBridge.exposeInMainWorld("gallery", gallery);

/**
 * Refuse a channel that does not belong to a card source (`<name>:<action>`).
 * @param channel the IPC channel
 * @returns the same channel
 * @throws Error when no card source has this name
 */
function sourceChannel(channel: string): string {
  const [source] = channel.split(":");
  if (!TEMPLATE_MODES.some((name) => name === source)) throw new Error("Not a channel of a content source.");
  return channel;
}

// One bridge for all card sources: a source declares its channels and their arguments in its own folder (ipc.ts), and
// the main process checks the sender and the arguments of every call. Nothing here knows a single source.
const cardSources: CardSourcesBridge = {
  // Returned as unknown: the renderer validates it.
  invoke: (channel: string, ...args: unknown[]) =>
    ipcRenderer.invoke(sourceChannel(channel), ...args) as Promise<unknown>,
  send: (channel: string, ...args: unknown[]) => {
    ipcRenderer.send(sourceChannel(channel), ...args);
  },
  on: (channel: string, callback: (...args: unknown[]) => void) => {
    ipcRenderer.on(sourceChannel(channel), (_event, ...args: unknown[]) => callback(...args));
  },
};

contextBridge.exposeInMainWorld("cardSources", cardSources);

// Lets the renderer tell the main process that the page is complete: the window is fitted to it then, and an
// autostart launch decides whether it stays hidden in the tray.
const startup: StartupBridge = {
  reportReady: () => ipcRenderer.send("app:settings-ready"),
};

contextBridge.exposeInMainWorld("startup", startup);

// The settings are in a file of the main process: the page reads them once and sends what it changes.
const settings: SettingsBridge = {
  load: () => ipcRenderer.invoke("settings:load") as Promise<unknown>,
  save: (patch) => ipcRenderer.invoke("settings:save", patch) as Promise<unknown>,
};

contextBridge.exposeInMainWorld("settings", settings);

// Tray menu shortcuts: the renderer reports which content modes are usable,
// the main process asks it to switch when one is picked in the tray menu.
const tray: TrayBridge = {
  reportModes: (available, current, names) => ipcRenderer.send("tray:modes", available, current, names),
  onSelectMode: (callback: (mode: unknown) => void) => {
    ipcRenderer.on("tray:selectMode", (_event, mode: unknown) => callback(mode));
  },
};

contextBridge.exposeInMainWorld("tray", tray);

// Forwards level-based log records from the renderer to the main process,
// which persists warn/error entries to a log file (see setupLogging in main.ts).
const loggerBridge: LoggerBridge = {
  append: (level: LogLevel, message: string) => ipcRenderer.send("log:append", level, message),
};

contextBridge.exposeInMainWorld("logger", loggerBridge);

// OS power events forwarded from the main process (see powerMonitor in main.ts).
// The renderer drops the serial session on suspend and reconnects on resume.
const system: SystemBridge = {
  onSuspend: (callback: () => void) => {
    ipcRenderer.on("system:suspend", () => callback());
  },
  onResume: (callback: () => void) => {
    ipcRenderer.on("system:resume", () => callback());
  },
  // The quit waits (for a limited time) until the renderer reports that the display is off.
  onQuit: (callback: () => void) => {
    ipcRenderer.on("system:quit", () => callback());
  },
  displayReleased: () => ipcRenderer.send("app:displayReleased"),
  // Fired after an exclusive-fullscreen (game) display mode change; the
  // renderer re-primes the capture/render pipeline (see main.ts kicker).
  onDisplayChanged: (callback: () => void) => {
    ipcRenderer.on("display:changed", () => callback());
  },
  // Whether the user can see the window (not minimized, not in the tray); the
  // renderer stops drawing what nobody sees. Anything but true counts as hidden.
  onVisibilityChanged: (callback: (visible: boolean) => void) => {
    ipcRenderer.on("system:visibility", (_event, visible: unknown) => callback(visible === true));
  },
  // The accent colour of Windows, as read by the main process; returned as unknown: the renderer
  // validates it (AccentColorResultSchema).
  getAccentColor: () => ipcRenderer.invoke("app:getAccentColor") as Promise<unknown>,
  // Fired when the user picks another accent colour in the Windows settings (the value is validated by the renderer).
  onAccentColorChanged: (callback: (color: unknown) => void) => {
    ipcRenderer.on("system:accentColor", (_event, color: unknown) => callback(color));
  },
};

contextBridge.exposeInMainWorld("system", system);

// Whether the app runs from a packaged build. The renderer uses this to gate
// the __turing diagnostics hook, which stays available in dev (CDP test
// scripts) but is not exposed to packaged builds.
const appInfo: AppInfoBridge = {
  isPackaged: () => ipcRenderer.invoke("app:isPackaged") as Promise<boolean>,
  getVersion: () => ipcRenderer.invoke("app:getVersion") as Promise<string>,
  copyReport: (context: ReportContext) => ipcRenderer.invoke("app:copyReport", context) as Promise<void>,
  openIssue: (context: ReportContext) => ipcRenderer.invoke("app:openIssue", context) as Promise<void>,
  openExternal: (url: string) => ipcRenderer.invoke("app:openExternal", url) as Promise<void>,
  getRendering: () => ipcRenderer.invoke("app:getRendering") as Promise<unknown>,
  setSoftwareRendering: (enabled: boolean) =>
    ipcRenderer.invoke("app:setSoftwareRendering", enabled) as Promise<void>,
  restart: () => ipcRenderer.invoke("app:restart") as Promise<void>,
};

contextBridge.exposeInMainWorld("appInfo", appInfo);

const updates: UpdatesBridge = {
  // Returned as unknown: the renderer validates them (UpdateStatusSchema, UpdateCheckResultSchema).
  status: () => ipcRenderer.invoke("update:status") as Promise<unknown>,
  setAutomatic: (automatic: boolean) => ipcRenderer.invoke("update:setAutomatic", automatic) as Promise<void>,
  check: () => ipcRenderer.invoke("update:check") as Promise<unknown>,
  openRelease: () => ipcRenderer.invoke("update:openRelease") as Promise<void>,
  onAvailable: (callback: () => void) => {
    ipcRenderer.on("update:available", () => callback());
  },
};

contextBridge.exposeInMainWorld("updates", updates);

// The language is asked synchronously, once, before the page draws: a page that was drawn in English first
// would flash. Returned as unknown: the renderer validates it (parseLanguageState).
const appLanguage: LanguageBridge = {
  state: ipcRenderer.sendSync("app:getLanguage") as unknown,
  set: (preference: LanguagePreference) => ipcRenderer.invoke("app:setLanguage", preference) as Promise<void>,
};

contextBridge.exposeInMainWorld("appLanguage", appLanguage);
