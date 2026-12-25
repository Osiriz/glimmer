/** What the AdGuard Home form asks of the main process. */

import { cardBridge, invokeSource, secretBridge } from "../../../sourcekit/options/cardBridge";

export const adguardhome = {
  ...cardBridge("adguardhome"),
  ...secretBridge("adguardhome"),
  // Open the template and start polling the AdGuard Home at the given URL (re-validated in main).
  start: (url: string) => invokeSource("adguardhome:start", url),
};
