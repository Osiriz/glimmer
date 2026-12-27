/**
 * The tray icon and its context menu: shortcuts for every content mode that is
 * set up, show window, autostart and quit.
 */

import { app, ipcMain, Menu, nativeImage, Tray } from "electron";
import type { MenuItemConstructorOptions } from "electron";
import { APP_ICON_PATH, APP_NAME } from "./appInfo";
import { isAutostartEnabled, setAutostart } from "./autostart";
import type { IsMainRenderer } from "../core/ipcAuth";
import { buildModeMenuItems } from "./trayMenu";
import type { WindowController } from "./windowController";
import { t } from "../shared/i18n/translate";
import { tryParseIpcArgs } from "../shared/ipc";
import type { ScreenModeSetting } from "../shared/settings";
import type { OwnName } from "../sources/customapi/ownCards";

/** Owns the tray icon and the mode list the renderer reported. */
export class TrayController {
  // Usable content modes, the active one and the names of the own cards, as last reported by the renderer
  // (null until its first report: the menu then has no mode entries).
  private modes: { available: ScreenModeSetting[]; current: ScreenModeSetting; names: OwnName[] } | null =
    null;
  private tray: Tray | null = null;
  // The newer version the update check found, and what a click on its entry does.
  private update: { version: string; open: () => void } | null = null;
  private readonly windows: WindowController;
  private readonly isMainRenderer: IsMainRenderer;

  /**
   * @param windows the main window controller
   * @param isMainRenderer the sender check of the main window
   */
  constructor(windows: WindowController, isMainRenderer: IsMainRenderer) {
    this.windows = windows;
    this.isMainRenderer = isMainRenderer;
  }

  /** Create the tray icon and listen for the renderer's mode reports. */
  setup(): void {
    const tray = new Tray(nativeImage.createFromPath(APP_ICON_PATH));
    this.tray = tray;
    tray.setToolTip(APP_NAME);
    this.updateMenu(tray);

    // The renderer reports which content modes are set up (and the active one),
    // so the menu only offers sources that can actually be started.
    ipcMain.on("tray:modes", (event, ...args: unknown[]) => {
      if (!this.isMainRenderer(event)) return;
      const parsed = tryParseIpcArgs("tray:modes", args);
      if (!parsed) return;
      const [available, current, names] = parsed;
      this.modes = { available, current, names };
      this.updateMenu(tray);
    });
  }

  /** Build the menu again (the language changed). */
  refresh(): void {
    if (this.tray) this.updateMenu(this.tray);
  }

  /**
   * Offer a newer version at the top of the menu.
   * @param version the version
   * @param open opens its release page
   */
  showUpdate(version: string, open: () => void): void {
    this.update = { version, open };
    this.refresh();
  }

  /**
   * (Re)build the context menu: a newer version, content-mode shortcuts, window, autostart, quit.
   * @param tray the tray icon whose menu is replaced
   */
  private updateMenu(tray: Tray): void {
    const modeItems = this.modes
      ? buildModeMenuItems(this.modes.available, this.modes.current, this.modes.names, (mode) => {
          // The renderer owns the content state; it switches and reports back.
          this.windows.send("tray:selectMode", mode);
        })
      : [];
    const { update } = this;
    const updateItems: MenuItemConstructorOptions[] = update
      ? [
          { label: t("update.available", { version: update.version }), click: () => update.open() },
          { type: "separator" },
        ]
      : [];
    const menu = Menu.buildFromTemplate([
      ...updateItems,
      ...modeItems,
      { label: t("tray.showWindow"), click: () => this.windows.show() },
      { type: "separator" },
      {
        label: t("tray.autostart"),
        type: "checkbox",
        checked: isAutostartEnabled(),
        click: (item) => setAutostart(item.checked),
      },
      { type: "separator" },
      {
        label: t("tray.quit"),
        click: () => {
          this.windows.markQuitting();
          app.quit();
        },
      },
    ]);
    tray.setContextMenu(menu);
  }
}
