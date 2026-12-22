/**
 * Decides whether the main window may be shown during start-up.
 *
 * A launch at login must not pop a window into the foreground when the app is
 * already configured. The renderer reports whether the settings are complete;
 * until then the window stays hidden ("deciding"). Pure state, no Electron.
 */

/** What to do with the window once the settings verdict is in. */
export type SettingsVerdictAction = "hide" | "show" | "wait";

/** Tracks the autostart verdict and whether the window painted its first frame. */
export class StartupGate {
  private deciding = false;
  private shouldHide = false;
  private painted = false;

  /** The app was launched at login: keep the window hidden until the verdict is in. */
  beginDeciding(): void {
    this.deciding = true;
  }

  /**
   * The window produced its first frame.
   * @returns true when it may be shown now
   */
  onReadyToShow(): boolean {
    this.painted = true;
    return !this.deciding && !this.shouldHide;
  }

  /** The verdict never came (renderer error): stop deciding, the window must be shown. */
  giveUp(): void {
    this.deciding = false;
    this.shouldHide = false;
  }

  /**
   * The renderer reported whether the settings are complete.
   * @param complete true when everything needed to run unattended is configured
   * @returns "hide" to go to the tray, "show" to reveal the window now,
   *          "wait" when ready-to-show will reveal it
   */
  settle(complete: boolean): SettingsVerdictAction {
    this.deciding = false;
    if (complete) {
      this.shouldHide = true;
      return "hide";
    }
    this.shouldHide = false;
    return this.painted ? "show" : "wait";
  }
}
