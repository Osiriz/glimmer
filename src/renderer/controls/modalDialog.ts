/** Shared open/close behaviour of the app's modal dialogs (settings, about). */

/**
 * Wire a modal dialog to its buttons.
 * @param dialog the dialog element
 * @param openButton the button that opens it
 * @param closeButton the button inside it that closes it
 */
export function wireModalDialog(
  dialog: HTMLDialogElement,
  openButton: HTMLButtonElement,
  closeButton: HTMLButtonElement,
): void {
  openButton.addEventListener("click", () => dialog.showModal());
  closeButton.addEventListener("click", () => dialog.close());
  // Light dismiss (click on the backdrop) — progressive enhancement; Esc and
  // focus return to the opener are handled natively by <dialog>. A click on the
  // dialog's own padding also has the dialog as its target, so only a click
  // outside its box counts as a click on the backdrop.
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    if (isOutside(dialog.getBoundingClientRect(), event.clientX, event.clientY)) dialog.close();
  });
}

/**
 * Whether a point lies outside a box.
 * @param box the box (the dialog's bounding rectangle)
 * @param x the point's horizontal position in the viewport
 * @param y the point's vertical position in the viewport
 * @returns true when the point is left of, right of, above or below the box
 */
export function isOutside(box: DOMRectReadOnly, x: number, y: number): boolean {
  return x < box.left || x > box.right || y < box.top || y > box.bottom;
}
