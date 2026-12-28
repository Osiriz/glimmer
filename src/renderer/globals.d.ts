/**
 * Globals the preload script exposes on `window` via contextBridge (see
 * src/preload.ts), plus the dev-only diagnostics hook. Declared here so the
 * renderer reads them typed instead of through `window as unknown as {...}`.
 */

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
} from "../shared/bridges";

declare global {
  interface Window {
    readonly websiteCapture: WebsiteCaptureBridge;
    readonly viewLayout: ViewLayoutBridge;
    readonly gallery: GalleryBridge;
    readonly cardSources: CardSourcesBridge;
    readonly startup: StartupBridge;
    readonly settings: SettingsBridge;
    readonly logger: LoggerBridge;
    readonly system: SystemBridge;
    readonly tray: TrayBridge;
    readonly appInfo: AppInfoBridge;
    readonly updates: UpdatesBridge;
    readonly appLanguage: LanguageBridge;
    /** Diagnostics hook for the CDP test scripts; unpackaged builds only. */
    __turing?: unknown;
  }
}
