/**
 * What the parts of the page share: the calls, the latest state and a way to read it again.
 */

import type { Api } from "../api";
import type { PageMode } from "../formModes";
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
  readonly notify: (mode: PageMode, text: string, failed: boolean) => void;
  /**
   * Choose an entry of the dropdown at the next refresh, also while the form has unsaved changes.
   * @param mode the entry, null for what is on the display
   */
  readonly choose: (mode: PageMode | null) => void;
  /** Set up the webpage on the display (a cookie banner, a login). */
  readonly setUpWebsite: () => Promise<void>;
  /** Read the state again and redraw what depends on it. Done when {@link state} is as new as this call, or could not be read. */
  readonly refresh: () => Promise<void>;
}
