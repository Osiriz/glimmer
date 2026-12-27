/** What the app does with the Steam form: the SteamID and the key are sent to the main process, which polls. */

import { cardFormActions } from "../../../sourcekit/options/cardFormActions";
import { STEAM_ID_PATTERN, SteamStatusSchema } from "../model";
import { steam } from "./bridge";
import { steamCardForm } from "./form";

export const steamActions = cardFormActions({
  mode: "steam",
  label: "Steam",
  form: steamCardForm,
  bridge: steam,
  secret: { store: steam, status: SteamStatusSchema, required: true, removed: "common.keyDeleted" },
  start: ({ steamId }) => (STEAM_ID_PATTERN.test(steamId) ? () => steam.start(steamId) : null),
});
