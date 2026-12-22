/** The form of LibreHardwareMonitor. Thin DOM code: the rules are in `check.ts`. */

import { t } from "../../../../src/shared/i18n/translate";
import {
  LHM_CARD_IDS,
  LHM_CARD_TITLE_KEYS,
  LHM_DEFAULT_PORT,
  LHM_MAX_CARDS,
  type LhmCardId,
} from "../../../../src/sources/lhm/model";
import { badgeBoxes } from "../../ui/controls";
import { el } from "../../ui/dom";
import { type FormKit, note, type SourceForm } from "../../ui/formKit";
import { checkLhm } from "./check";

/**
 * The badge boxes for the cards of the screen and their order.
 * @param kit what the form is built with
 * @returns the node
 */
function cardBoxes(kit: FormKit): HTMLElement {
  return badgeBoxes<LhmCardId>({
    label: t("lhm.cards"),
    info: { label: "lhm.cardsInfoLabel", texts: ["lhm.cardsInfo1", "lhm.cardsInfo2"] },
    poolLabel: t("lhm.cardsPool"),
    items: LHM_CARD_IDS,
    emptyText: t("switcher.empty"),
    itemLabel: (id) => t(LHM_CARD_TITLE_KEYS[id]),
    removeLabel: (id) => t("lhm.cardRemove", { name: t(LHM_CARD_TITLE_KEYS[id]) }),
    min: 1,
    max: LHM_MAX_CARDS,
    order: kit.draft.lhmLayout,
    onChange: (items) => kit.set("lhmLayout", items),
  });
}

/**
 * Build the form.
 * @param kit what it is built with
 * @returns the fields and their check
 */
export function lhmForm(kit: FormKit): SourceForm {
  const host = kit.text("lhmHost", "lhm.hostLabel", {
    value: kit.draft.lhmHost,
    maxLength: 253,
    placeholder: "localhost",
    info: {
      label: "lhm.hostInfoLabel",
      texts: ["lhm.hostInfo2"],
      links: [{ url: "https://github.com/LibreHardwareMonitor/LibreHardwareMonitor", text: "lhm.github" }],
    },
  });
  const port = kit.text("port", "lhm.port", {
    value: String(kit.draft.lhmPort),
    maxLength: 5,
    placeholder: String(LHM_DEFAULT_PORT),
  });
  const user = kit.text("user", "lhm.userLabel", {
    value: "",
    maxLength: 128,
    placeholder: t("lhm.userPlaceholder"),
    info: { label: "lhm.loginInfoLabel", texts: ["lhm.loginInfo1"] },
  });
  const password = kit.text("secret", "common.password", {
    value: "",
    maxLength: 256,
    secret: true,
    placeholder: t("common.password"),
  });
  kit.addRemover("common.removeStoredLogin");
  return {
    nodes: [
      // The host and the port stand in one row (9 : 3), like in the Windows app.
      el("div", { class: "form-row" }, host.root, port.root),
      note("web.lhmSourceHint"),
      el("div", { class: "form-row form-row--even" }, user.root, password.root),
      kit.theme("lhmTheme"),
      ...kit.colors({ follow: "lhmUseAppColors", primary: "lhmHue", secondary: "lhmHue2" }),
      cardBoxes(kit),
      kit.flag("lhmHistory", "lhm.history"),
    ],
    check: () =>
      checkLhm(
        kit.draft,
        {
          host: host.input.value,
          port: port.input.value,
          user: user.input.value,
          password: password.input.value,
        },
        kit.hasSecret,
      ),
  };
}
