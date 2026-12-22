/** What the LibreHardwareMonitor form remembers besides its controls. */

import { LHM_DEFAULT_LAYOUT } from "../model";
import type { LhmCardId } from "../model";

export const lhmState: {
  /** True once the card was loaded (saved): only then the tray menu and the switcher offer it, and it starts by itself. */
  configured: boolean;
  /** The cards of the screen in display order (saved). */
  layout: LhmCardId[];
  /** Whether the cards record and draw their history graphs (saved). */
  history: boolean;
} = { configured: false, layout: [...LHM_DEFAULT_LAYOUT], history: false };
