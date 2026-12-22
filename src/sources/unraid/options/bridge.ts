/** What the Unraid form asks of the main process. */

import { cardBridge, invokeSource, secretBridge } from "../../../sourcekit/options/cardBridge";

export const unraid = {
  ...cardBridge("unraid"),
  ...secretBridge("unraid"),
  // Open the template and start polling the server at the given URL (re-validated in main).
  start: (url: string) => invokeSource("unraid:start", url),
};
