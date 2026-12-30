/**
 * The form of Beszel with the list of its servers, for the app window and the page of the server. Thin DOM code: the
 * rules are in `check.ts`.
 */

import { t } from "../../../shared/i18n/translate";
import { badgeBoxes, dropdown, statusLine } from "../../../sourcekit/form/controls";
import { button, el } from "../../../sourcekit/form/dom";
import type { FormParts, SourceForm } from "../../../sourcekit/form/formParts";
import {
  BESZEL_CARD_IDS,
  BESZEL_CARD_TITLE_KEYS,
  BESZEL_MAX_CARDS,
  BESZEL_URL_MAX_LENGTH,
  type BeszelCardId,
  BeszelListSchema,
  type BeszelOption,
  normalizeBeszelUrl,
} from "../model";
import { BESZEL_COLORS } from "../settings";
import { beszelReasonText, checkBeszel } from "./check";

/** The list of the servers. */
interface SystemList {
  readonly root: HTMLElement;
  /** Read it again while no server is picked. */
  readonly lookAgain: () => void;
}

/**
 * An entry of the list.
 * @param text its text
 * @param value the id of the server
 * @returns the node
 */
const optionNode = (text: string, value: string): HTMLElement => el("option", { text, attrs: { value } });

/**
 * The list of the servers. It is read once the form is on the screen: the app builds all forms when it starts, and no hub
 * may be asked then. A new login reads it again.
 * @param parts what the form is built with
 * @returns the node and how to read the list again
 */
function systemList(parts: FormParts): SystemList {
  const { draft } = parts;
  const status = statusLine();
  const systems = dropdown(t("beszel.system"), [], "", () => undefined);
  const { select } = systems;
  const show = (items: readonly BeszelOption[]): void => {
    const current = draft.beszelSystem;
    select.replaceChildren(
      optionNode(t("beszel.noSystem"), ""),
      ...items.map(({ id, name }) => optionNode(name === "" ? id : name, id)),
    );
    if (current !== "" && !items.some(({ id }) => id === current)) {
      select.append(optionNode(t("beszel.savedSystem"), current));
    }
    select.value = current;
  };
  let newest = 0;
  /** Whether the servers were read and one is picked. */
  let known = false;
  const draw = async (): Promise<void> => {
    newest += 1;
    const mine = newest;
    known = false;
    if (!parts.hasSecret || normalizeBeszelUrl(draft.beszelUrl) === null) {
      show([]);
      status.say(t("beszel.loginFirst"));
      return;
    }
    const answer = await parts.ask("beszel:systems", [draft.beszelUrl], BeszelListSchema);
    if (mine !== newest) return;
    if (!answer.ok || !answer.value.ok) {
      show([]);
      status.say(
        answer.ok
          ? t(answer.value.ok ? "beszel.listError" : beszelReasonText(answer.value.reason))
          : answer.text,
      );
      return;
    }
    const { items } = answer.value;
    const [only] = items;
    if (draft.beszelSystem === "" && only !== undefined && items.length === 1) {
      parts.set("beszelSystem", only.id);
    }
    known = draft.beszelSystem !== "";
    show(items);
    status.say(items.length === 0 ? t("beszel.noSystems") : "");
  };
  select.addEventListener("change", () => parts.set("beszelSystem", select.value));
  show([]);
  const reload = button(t("common.reload"), () => void draw(), { class: "btn-secondary btn-block" });
  const root = el(
    "div",
    { class: "form-row form-row--stack" },
    el("div", { class: "form-row" }, systems.root, reload),
    status.root,
  );
  new IntersectionObserver((entries) => {
    if (!known && entries.some((entry) => entry.isIntersecting)) void draw();
  }).observe(root);
  parts.drawnWithSecret(() => {
    known = false;
    if (root.checkVisibility()) void draw();
  });
  return {
    root,
    lookAgain: () => {
      if (parts.hasSecret && draft.beszelSystem === "") void draw();
    },
  };
}

/**
 * The badge boxes for the cards of the screen and their order.
 * @param parts what the form is built with
 * @returns the node
 */
function cardBoxes(parts: FormParts): HTMLElement {
  return badgeBoxes<BeszelCardId>({
    label: t("beszel.cards"),
    info: { label: "beszel.cardsInfoLabel", texts: ["beszel.cardsInfo1", "beszel.cardsInfo2"] },
    poolLabel: t("beszel.cardsPool"),
    items: BESZEL_CARD_IDS,
    emptyText: t("beszel.cardsEmpty"),
    itemLabel: (id) => t(BESZEL_CARD_TITLE_KEYS[id]),
    removeLabel: (id) => t("beszel.cardRemove", { name: t(BESZEL_CARD_TITLE_KEYS[id]) }),
    min: 1,
    max: BESZEL_MAX_CARDS,
    order: parts.draft.beszelLayout,
    onChange: (items) => parts.set("beszelLayout", items),
  });
}

/**
 * Build the form.
 * @param parts what it is built with
 * @returns the fields and their check
 */
export function beszelForm(parts: FormParts): SourceForm {
  const url = parts.text("beszelUrl", "beszel.urlLabel", {
    value: parts.draft.beszelUrl,
    maxLength: BESZEL_URL_MAX_LENGTH,
    placeholder: "192.168.1.10:8090",
    info: { label: "beszel.urlInfoLabel", texts: ["beszel.urlInfo"] },
  });
  const { root, user, password } = parts.login({
    userLabel: "beszel.emailLabel",
    userPlaceholder: "beszel.emailPlaceholder",
    info: {
      label: "beszel.loginInfoLabel",
      texts: ["beszel.loginInfo1", "beszel.loginInfo2", "beszel.loginInfo3"],
      links: [{ url: "https://www.beszel.dev/guide/user-accounts", text: "beszel.userGuide" }],
    },
  });
  const systems = systemList(parts);
  return {
    nodes: [
      url.root,
      root,
      parts.plainHttpHint(url, password, normalizeBeszelUrl, "plainHttp.login"),
      systems.root,
      parts.theme("beszelTheme"),
      ...parts.colors(BESZEL_COLORS),
      parts.roundHint("beszel.roundHint"),
      cardBoxes(parts),
      parts.flag("beszelHistory", "beszel.history"),
    ],
    check: () => {
      const result = checkBeszel(
        parts.draft,
        { url: url.input.value, email: user.input.value, password: password.input.value },
        parts.hasSecret,
      );
      // Read once the form has taken over the address; a server picked by itself then starts the card.
      if (result.ok) queueMicrotask(systems.lookAgain);
      return result;
    },
  };
}
