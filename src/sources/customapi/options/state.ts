/** What the app remembers about the own cards besides the controls. */

import type { KeptName } from "../keptCards";
import type { OwnCard } from "../ownCards";

export const customapiState: {
  /** The cards (saved). */
  cards: readonly OwnCard[];
  /** The ids of the cards whose address the main process holds. */
  stored: readonly string[];
  /** The saved cards this version cannot read. */
  kept: readonly KeptName[];
  /** The id of the card whose colours the form shows, null while another source is chosen. */
  inForm: string | null;
} = { cards: [], stored: [], kept: [], inForm: null };
