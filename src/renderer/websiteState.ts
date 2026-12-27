/** What the website mode remembers. The capture part also serves the cards, whose pages are captured the same way. */

import type { SavedWebsiteScroll } from "../shared/settings";

export interface WebsiteState {
  url: string;
  /** Where the website was scrolled to in the setup window, with its address (persisted; null = top). */
  scroll: SavedWebsiteScroll | null;
  /** The setup window is open (D54): nothing switches the content meanwhile, because leaving the website mode would
   *  close the window in the middle of a login. */
  setupOpen: boolean;
  captureInProgress: boolean;
  /** A capture was asked for while another one was running: it is repeated once that one ends. */
  captureQueued: boolean;
  captureErrorLogged: boolean;
  sizeMismatchLogged: boolean;
  /** Turns the raw BGRA bitmap of the main process into something that can be drawn into the scene. */
  scratchCanvas: HTMLCanvasElement | null;
}

export const websiteState: WebsiteState = {
  url: "",
  scroll: null,
  setupOpen: false,
  captureInProgress: false,
  captureQueued: false,
  captureErrorLogged: false,
  sizeMismatchLogged: false,
  scratchCanvas: null,
};
