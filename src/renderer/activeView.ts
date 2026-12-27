/** Whether the page of the shown content mode (the website or a card) is open. */

import { state } from "./state";

/**
 * Whether the content on the display is a page that is open and can be captured. A page that was opened for another mode
 * does not count: right after a switch it is still on its way out.
 * @returns true while the page of the active mode is open
 */
export function isViewOpen(): boolean {
  return state.activeView !== null && state.activeView === state.screenMode;
}
