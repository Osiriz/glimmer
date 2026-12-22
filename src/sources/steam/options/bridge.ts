/** What the Steam form asks of the main process. */

import { cardBridge, invokeSource, secretBridge } from "../../../sourcekit/options/cardBridge";

export const steam = {
  ...cardBridge("steam"),
  ...secretBridge("steam"),
  // Open the template and start polling for a SteamID64.
  start: (steamId: string) => invokeSource("steam:start", steamId),
};
