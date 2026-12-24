/**
 * What the parts of the page share: the calls, the latest state and a way to read it again.
 */

import type { Api } from "../api";
import type { FormMode } from "../formModes";
import type { PageState } from "../state";

/** The shared parts of the page. */
export interface Context {
  readonly api: Api;
  /** The latest state of the server. */
  readonly state: () => PageState;
  /**
   * Keep what the last save said: every redraw of the form shows it until another source is chosen.
   * @param mode the source it is about; when another one was chosen meanwhile, the message is dropped
   * @param text the message
   * @param failed whether it tells about a failure
   */
  readonly notify: (mode: FormMode, text: string, failed: boolean) => void;
  /** Set up the webpage on the display (a cookie banner, a login). */
  readonly setUpWebsite: () => Promise<void>;
  /** Read the state again and redraw what depends on it. */
  readonly refresh: () => Promise<void>;
}
