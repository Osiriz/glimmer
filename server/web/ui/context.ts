/**
 * What the parts of the page share: the calls, the latest state and a way to read it again.
 */

import type { Api } from "../api";
import type { PageState } from "../state";

/** The shared parts of the page. */
export interface Context {
  readonly api: Api;
  /** The latest state of the server. */
  readonly state: () => PageState;
  /**
   * Keep a message for the form that is drawn next (a redraw would otherwise throw it away).
   * @param text the message
   * @param failed whether it tells about a failure
   */
  readonly notify: (text: string, failed: boolean) => void;
  /** Read the state again and redraw what depends on it. */
  readonly refresh: () => Promise<void>;
}
