/**
 * How the main window "goes to the tray": it is hidden for real (hide()) and shown again focused.
 *
 * Nothing the display shows needs the main window on screen: the cards and the website render in offscreen windows
 * of their own (D53, D54), and the clock pattern and the gallery draw into a canvas of the renderer, whose timers
 * keep running while the window is hidden (background throttling is off). Until D54 the window stayed an invisible
 * "ghost" while a website or a card was shown, because the native views of that time could not be captured from a
 * hidden window.
 */

/** The window methods this module uses (a BrowserWindow satisfies it). */
export interface TrayWindowLike {
  hide(): void;
  show(): void;
  focus(): void;
  isDestroyed(): boolean;
}

/**
 * Hide the window for real.
 * @param win the window
 */
export function hideWindow(win: TrayWindowLike): void {
  if (win.isDestroyed()) return;
  win.hide();
}

/**
 * Bring the window back to the user.
 * @param win the window
 */
export function revealWindow(win: TrayWindowLike): void {
  if (win.isDestroyed()) return;
  win.show();
  win.focus();
}
