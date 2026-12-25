/** What the Custom API form remembers besides its controls. */

import type { CustomapiSetup } from "../model";

export const customapiState: {
  /** The cards (saved); null while nothing is set up. */
  setup: CustomapiSetup | null;
  /** Whether the main process holds an address. */
  hasConnection: boolean;
} = { setup: null, hasConnection: false };
