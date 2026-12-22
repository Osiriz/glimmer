/** What the Pi-hole form asks of the main process. */

import { cardBridge, invokeSource, secretBridge } from "../../../sourcekit/options/cardBridge";

export const pihole = {
  ...cardBridge("pihole"),
  ...secretBridge("pihole"),
  // Open the template and start polling the Pi-hole at the given URL (re-validated in main).
  start: (url: string) => invokeSource("pihole:start", url),
};
