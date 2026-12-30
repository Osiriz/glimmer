/** The form of LibreHardwareMonitor, for the app window and the page of the server. Thin DOM code: the rules are in `check.ts`. */

import { t } from "../../../shared/i18n/translate";
import { badgeBoxes } from "../../../sourcekit/form/controls";
import { el } from "../../../sourcekit/form/dom";
import type { FormParts, SourceForm } from "../../../sourcekit/form/formParts";
import {
  LHM_ADDRESS_MAX_LENGTH,
  LHM_CARD_IDS,
  LHM_CARD_TITLE_KEYS,
  LHM_DEFAULT_PORT,
  LHM_MAX_CARDS,
  type LhmCardId,
  normalizeLhmEndpoint,
} from "../model";
import { LHM_COLORS } from "../settings";
import { checkLhm } from "./check";

/**
 * The badge boxes for the cards of the screen and their order.
 * @param parts what the form is built with
 * @returns the node
 */
function cardBoxes(parts: FormParts): HTMLElement {
  return badgeBoxes<LhmCardId>({
    label: t("lhm.cards"),
    info: { label: "lhm.cardsInfoLabel", texts: ["lhm.cardsInfo1", "lhm.cardsInfo2"] },
    poolLabel: t("lhm.cardsPool"),
    items: LHM_CARD_IDS,
    emptyText: t("lhm.cardsEmpty"),
    itemLabel: (id) => t(LHM_CARD_TITLE_KEYS[id]),
    removeLabel: (id) => t("lhm.cardRemove", { name: t(LHM_CARD_TITLE_KEYS[id]) }),
    min: 1,
    max: LHM_MAX_CARDS,
    order: parts.draft.lhmLayout,
    onChange: (items) => parts.set("lhmLayout", items),
  });
}

// The port plays no part in whether the login travels unencrypted.
const origin = (typed: string): string | null => normalizeLhmEndpoint(typed, LHM_DEFAULT_PORT);

/**
 * Build the form.
 * @param parts what it is built with
 * @returns the fields and their check
 */
export function lhmForm(parts: FormParts): SourceForm {
  const host = parts.text("lhmHost", "lhm.hostLabel", {
    value: parts.draft.lhmHost,
    maxLength: LHM_ADDRESS_MAX_LENGTH,
    placeholder: "localhost",
    info: {
      label: "lhm.hostInfoLabel",
      texts: [...parts.thisPc("lhm.hostInfo1"), "lhm.hostInfo2"],
      links: [{ url: "https://github.com/LibreHardwareMonitor/LibreHardwareMonitor", text: "lhm.github" }],
    },
  });
  const port = parts.text("port", "lhm.port", {
    value: String(parts.draft.lhmPort),
    maxLength: 5,
    inputMode: "numeric",
    placeholder: String(LHM_DEFAULT_PORT),
  });
  const { root, user, password } = parts.login({
    userLabel: "lhm.userLabel",
    userPlaceholder: "lhm.userPlaceholder",
    info: { label: "lhm.loginInfoLabel", texts: ["lhm.loginInfo1", ...parts.thisPc("lhm.loginInfo2")] },
  });
  return {
    nodes: [
      el("div", { class: "form-row form-row--fields" }, host.root, port.root),
      root,
      parts.plainHttpHint(host, password, origin, "plainHttp.login"),
      parts.theme("lhmTheme"),
      ...parts.colors(LHM_COLORS),
      parts.roundHint("lhm.roundHint"),
      cardBoxes(parts),
      parts.flag("lhmHistory", "lhm.history"),
    ],
    check: () =>
      checkLhm(parts.draft, {
        host: host.input.value,
        port: port.input.value,
        user: user.input.value,
        password: password.input.value,
      }),
  };
}
