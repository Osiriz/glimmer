/** The settings of the Content Source Switcher (persisted). */

import type { SwitcherIntervalMin, SwitcherSource } from "../shared/settings";

export interface SwitcherState {
  enabled: boolean;
  /** Minutes per source. */
  intervalMin: SwitcherIntervalMin;
  /** The sources of the rotation, in their order. */
  order: SwitcherSource[];
}

export const switcherState: SwitcherState = {
  enabled: false,
  intervalMin: 1,
  order: [],
};
