/** The form of Steam, for the app window and the page of the server. Thin DOM code: the rules are in `check.ts`. */

import type { FormParts, SourceForm } from "../../../sourcekit/form/formParts";
import { checkSteam } from "./check";

/**
 * Build the form.
 * @param parts what it is built with
 * @returns the fields and their check
 */
export function steamForm(parts: FormParts): SourceForm {
  const id = parts.text("steamId", "web.steamId", {
    value: parts.draft.steamId,
    maxLength: 17,
    placeholder: "76561198…",
    inputMode: "numeric",
    info: { label: "steam.idInfoLabel", texts: ["steam.idInfo1", "steam.idInfo2"] },
  });
  const key = parts.secret("steam.keyLabel", {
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
    check: () => checkSteam({ id: id.input.value, key: key.input.value }, parts.hasSecret),
  };
}
