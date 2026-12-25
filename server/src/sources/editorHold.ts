/**
 * Keeps the Content Source Switcher waiting while the editor of a source is open on a configuration page: its picture
 * of the display must not change to another source. The page says again and again that the editor is open, so a closed
 * browser or a sleeping computer ends the wait by itself.
 */

/** The wait ends when no page asked for it for this long (the page asks every 20 s). */
export const EDITOR_HOLD_MS = 60_000;

/** The wait for the editor; it is one for all pages. */
export class EditorHold {
  private readonly holdRotation: (held: boolean) => void;
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** @param holdRotation keeps the rotation from going on, or lets it */
  constructor(holdRotation: (held: boolean) => void) {
    this.holdRotation = holdRotation;
  }

  /**
   * Hold the rotation for a while longer, or let it go on.
   * @param open whether the editor is open
   */
  set(open: boolean): void {
    const held = this.timer !== undefined;
    clearTimeout(this.timer);
    this.timer = open ? setTimeout(() => this.set(false), EDITOR_HOLD_MS) : undefined;
    if (held !== open) this.holdRotation(open);
  }
}
