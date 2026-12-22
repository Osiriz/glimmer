/** The form of Steam. Thin DOM code: the rules are in `check.ts`. */

import type { FormKit, SourceForm } from "../../ui/formKit";
import { checkSteam } from "./check";

/**
 * Build the form.
 * @param kit what it is built with
 * @returns the fields and their check
 */
export function steamForm(kit: FormKit): SourceForm {
  const id = kit.text("steamId", "web.steamId", {
    value: kit.draft.steamId,
    maxLength: 17,
    placeholder: "76561198…",
    info: { label: "steam.idInfoLabel", texts: ["steam.idInfo1", "steam.idInfo2"] },
  });
  const key = kit.secret("steam.keyLabel", {
    placeholder: "steam.keyPlaceholder",
    removeLabel: "common.removeStoredKey",
    info: {
      label: "steam.keyInfoLabel",
      texts: ["steam.keyInfo1", "steam.keyInfo2"],
      links: [
        { url: "https://steamcommunity.com/dev/apikey", text: "steam.keyCreate" },
        { url: "https://partner.steamgames.com/doc/webapi_overview", text: "steam.keyDocs" },
      ],
    },
  });
  return {
    nodes: [id.root, key.root],
    check: () => checkSteam({ id: id.input.value, key: key.input.value }, kit.hasSecret),
  };
}
