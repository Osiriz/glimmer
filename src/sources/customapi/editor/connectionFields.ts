/** The address and the login of the editor: the controls, and the marks on what is wrong in them. */

import type { MessageKey } from "../../../shared/i18n/messages";
import { t } from "../../../shared/i18n/translate";
import { CUSTOMAPI_ADDRESS_MAX_LENGTH, CUSTOMAPI_TOKEN_MAX_LENGTH, parseApiAddress } from "../connection";
import type { LoginKind } from "../connection";
import { placesOf } from "../fileAddress";
import type { FileAddress } from "../fileAddress";
import { findToken } from "../addressToken";
import {
  connectionToSend,
  LOGIN_FIELDS,
  LOGIN_TYPES,
  loginView,
  NO_CONNECTION,
  sendsLoginOpenly,
} from "./connectionForm";
import type { ConnectionField, ConnectionState, LoginType, TypedConnection } from "./connectionForm";
import { announce, button, dropdown, el, labelled, markInvalid, textField } from "./dom";

/** The fields of all kinds of login; two kinds have a token. */
const ALL_LOGIN_FIELDS = [...new Set(LOGIN_TYPES.flatMap((type) => LOGIN_FIELDS[type]))];

/** The controls of the address and the login. */
export interface ConnectionFields {
  /** The labelled controls, in order. */
  readonly boxes: readonly HTMLElement[];
  /** Says that the login is sent without encryption. */
  readonly note: HTMLElement;
  /** Offers to move a key out of the typed address into the field for it. */
  readonly offer: HTMLElement;
  /** @returns the typed address */
  readonly address: () => string;
  /** Show the fields of the picked login and, with a stored address, its host. */
  readonly show: (isStored: boolean, storedHost: string | null) => void;
  /**
   * Read what was typed; wrong fields are marked and the first one gets the focus.
   * @returns the text to store, null to use the stored one, undefined when something is wrong
   */
  readonly read: (isStored: boolean, allowLoopback: boolean) => string | null | undefined;
  /** @returns everything that is typed and picked, to tell whether it changed */
  readonly stamp: () => string;
  /** @returns the kind of the typed login, null without a typed address */
  readonly kind: () => LoginKind | null;
  /**
   * Take the address and the kind of the login of a file. The user fills in what is missing.
   * @param address the address, null when the file has none
   * @param login the kind, null when the file does not say
   */
  readonly fill: (address: FileAddress | null, login: LoginKind | null) => void;
  /** Says to which host a login goes that is typed for the address of a file. */
  readonly origin: HTMLElement;
  /** The address of the file was asked: the user knows where it leads. */
  readonly trust: () => void;
  /** @returns what the controls hold, for {@link restore} */
  readonly state: () => ConnectionState;
  /** Go back to what the controls held; nothing is marked as wrong then. */
  readonly restore: (state: ConnectionState) => void;
  /** Empty the fields. */
  readonly clear: () => void;
}

/** What the controls tell the dialog. */
export interface ConnectionEvents {
  /** Something was typed. */
  readonly input: () => void;
  /** Another kind of login was picked. */
  readonly login: () => void;
  /**
   * Say what is wrong.
   * @returns the id of the element that says it
   */
  readonly problem: (text: string) => string;
}

/**
 * Build the controls.
 * @param events what they tell
 * @returns the controls
 */
export function connectionFields(events: ConnectionEvents): ConnectionFields {
  const field = (
    label: string,
    maxLength: number,
    more: { placeholder?: string; type?: "password" } = {},
  ): HTMLInputElement => {
    const input = textField({
      ...more,
      label,
      value: "",
      maxLength,
      focusKey: "",
      onInput: () => {
        // What was wrong is about the text from before.
        input.removeAttribute("aria-describedby");
        events.input();
      },
    });
    return input;
  };
  const login = dropdown(
    t("customapi.login"),
    [{ choices: LOGIN_TYPES.map((type) => ({ value: type, text: t(`customapi.login.${type}`) })) }],
    "none",
    () => events.login(),
    "",
  );
  const address = field(t("customapi.address"), CUSTOMAPI_ADDRESS_MAX_LENGTH, {
    placeholder: "http://192.168.1.10/api/status",
  });
  const controls: Readonly<Record<ConnectionField, HTMLInputElement | HTMLSelectElement>> = {
    address,
    login,
    user: field(t("common.userName"), 128),
    password: field(t("common.password"), 256, { type: "password" }),
    header: field(t("customapi.header"), 64, { placeholder: "X-API-Key" }),
    token: field(t("customapi.token"), CUSTOMAPI_TOKEN_MAX_LENGTH, { type: "password" }),
  };
  const boxes: Readonly<Record<ConnectionField, HTMLElement>> = {
    address: labelled(t("customapi.address"), controls.address, [
      "customapi.addressInfo1",
      "customapi.addressInfo2",
    ]),
    login: labelled(t("customapi.login"), login, ["customapi.loginStored", "customapi.tokenPlaceInfo"]),
    user: labelled(t("common.userName"), controls.user),
    password: labelled(t("common.password"), controls.password),
    header: labelled(t("customapi.header"), controls.header, ["customapi.headerInfo"]),
    token: labelled(t("customapi.token"), controls.token),
  };
  boxes.address.classList.add("capi-address");
  const loginType = (): LoginType => login.value as LoginType;
  const typed = (): TypedConnection => ({
    address: controls.address.value,
    login: loginType(),
    user: controls.user.value,
    password: controls.password.value,
    header: controls.header.value,
    token: controls.token.value,
  });
  const names = Object.keys(controls) as ConnectionField[];
  let { places, isFromFile } = NO_CONNECTION;
  const unmark = (): void => {
    for (const name of names) {
      markInvalid(controls[name], false);
      controls[name].removeAttribute("aria-describedby");
    }
  };
  const restore = (state: ConnectionState): void => {
    ({ places, isFromFile } = state);
    for (const name of names) controls[name].value = state.typed[name];
    unmark();
  };
  const origin = el("p", { class: "capi-hint capi-origin", attrs: { "aria-live": "polite" } });
  const showOrigin = (): void => {
    if (address.value.trim() === "") isFromFile = false;
    const checked = isFromFile ? parseApiAddress(address.value, true) : null;
    const host = checked !== null && "address" in checked ? new URL(checked.address).host : "";
    const isKnown = host !== "" && placesOf(host, places).length === 0;
    announce(origin, isKnown ? t("customapi.fileOrigin", { host }) : "");
    origin.hidden = !isKnown;
  };
  const note = el("p", { class: "capi-hint", attrs: { "aria-live": "polite" } });
  // A key belongs to one login: with another kind picked it stays where it is.
  const found = (): ReturnType<typeof findToken> =>
    login.value === "none" || login.value === "address" ? findToken(address.value) : null;
  const move = button(t("customapi.moveToken"), () => {
    const token = found();
    if (token === null) return;
    address.value = token.address;
    controls.token.value = token.value;
    login.value = "address";
    for (const name of ["address", "token"] as const) {
      markInvalid(controls[name], false);
      controls[name].removeAttribute("aria-describedby");
    }
    events.input();
    controls.token.focus();
  });
  const offerText = el("span", { attrs: { "aria-live": "polite" } });
  const offer = el("div", { class: "capi-offer" }, offerText, move);

  return {
    boxes: [boxes.address, boxes.login, ...ALL_LOGIN_FIELDS.map((name) => boxes[name])],
    note,
    offer,
    origin,
    kind: () => {
      if (address.value.trim() === "") return null;
      const type = loginType();
      return type === "header" ? { type, name: controls.header.value.trim() } : { type };
    },
    fill: (from, kind) => {
      restore({
        typed: {
          ...NO_CONNECTION.typed,
          address: from?.address ?? "",
          login: kind?.type ?? "none",
          header: kind?.type === "header" ? kind.name : "",
        },
        places: from?.placeholders ?? [],
        isFromFile: from !== null,
      });
    },
    state: () => ({ typed: typed(), places, isFromFile }),
    restore,
    trust: () => {
      isFromFile = false;
      showOrigin();
    },
    address: () => address.value,
    stamp: () => JSON.stringify(typed()),
    show: (isStored, storedHost) => {
      const view = loginView(address.value, loginType(), isStored);
      login.disabled = !view.enabled;
      const [first] = login.options;
      if (first) first.textContent = t(`customapi.login.${view.first}`);
      for (const name of ALL_LOGIN_FIELDS) boxes[name].hidden = !view.fields.includes(name);
      const isOpen = sendsLoginOpenly(address.value, loginType());
      announce(note, isOpen ? t("customapi.loginOpen") : "");
      note.hidden = !isOpen;
      showOrigin();
      const hasToken = found() !== null;
      announce(offerText, hasToken ? t("customapi.tokenFound") : "");
      offer.hidden = !hasToken;
      if (isStored) {
        const known = storedHost === null ? "" : `${storedHost} · `;
        address.placeholder = known + t("customapi.addressStored");
      }
    },
    read: (isStored, allowLoopback) => {
      unmark();
      const missing = placesOf(address.value, places);
      if (missing.length > 0) {
        const text = t("customapi.filePlaces", { names: missing.map((name) => `{${name}}`).join(", ") });
        markInvalid(address, true);
        address.setAttribute("aria-describedby", events.problem(text));
        address.focus();
        return undefined;
      }
      const result = connectionToSend(typed(), isStored, allowLoopback);
      if (result.ok) return result.text;
      const wrong = names.filter((name) => result.errors[name] !== undefined);
      for (const name of wrong) markInvalid(controls[name], true);
      const [first] = wrong;
      if (first !== undefined) {
        const id = events.problem(t(result.errors[first] as MessageKey));
        controls[first].setAttribute("aria-describedby", id);
        controls[first].focus();
      }
      return undefined;
    },
    clear: () => restore(NO_CONNECTION),
  };
}
