/** What the user typed as the address and the login, and whether it can be used. */

import type { MessageKey } from "../../../shared/i18n/messages";
import { isLoopbackHostname } from "../../../sourcekit/hostAddress";
import { BasicPasswordSchema, BasicUserSchema } from "../../../sourcekit/basicLogin";
import { connectionText, hasTokenPlace, LoginSchema, parseApiAddress } from "../connection";
import { decodedToken } from "../addressToken";
import type { Login } from "../connection";

export type LoginType = Login["type"];

/** The fields. */
export interface TypedConnection {
  readonly address: string;
  readonly login: LoginType;
  readonly user: string;
  readonly password: string;
  readonly header: string;
  readonly token: string;
}
export type ConnectionField = keyof TypedConnection;

/** The controls of the address and the login, to go back to. */
export interface ConnectionState {
  readonly typed: TypedConnection;
  /** The placeholders of the address of a file; other braces are part of an address. */
  readonly places: readonly string[];
  /** Whether the address is that of a file, which was not asked yet. */
  readonly isFromFile: boolean;
}

/** Nothing is typed. */
export const NO_CONNECTION: ConnectionState = {
  typed: { address: "", login: "none", user: "", password: "", header: "", token: "" },
  places: [],
  isFromFile: false,
};

/** The kinds of login in the order of the dropdown, and the fields each one has. */
export const LOGIN_FIELDS: Readonly<Record<LoginType, readonly ConnectionField[]>> = {
  none: [],
  basic: ["user", "password"],
  header: ["header", "token"],
  address: ["token"],
};
export const LOGIN_TYPES = Object.keys(LOGIN_FIELDS) as readonly LoginType[];

/**
 * Whether a login would be sent over the network without encryption.
 * @param address the typed address
 * @param login the picked kind of login
 * @returns true for a login at an `http://` address of another machine
 */
export function sendsLoginOpenly(address: string, login: LoginType): boolean {
  if (login === "none") return false;
  const checked = parseApiAddress(address, true);
  if ("problem" in checked) return false;
  const { protocol, hostname } = new URL(checked.address);
  return protocol === "http:" && !isLoopbackHostname(hostname);
}

/**
 * Check what was typed.
 * @param typed the fields
 * @param allowLoopback whether the machine Glimmer runs on may be asked
 * @returns the text to store, or the text per wrong field
 */
export function checkConnection(
  typed: TypedConnection,
  allowLoopback: boolean,
):
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly errors: Partial<Record<ConnectionField, MessageKey>> } {
  const errors: Partial<Record<ConnectionField, MessageKey>> = {};
  const checked = parseApiAddress(typed.address, allowLoopback);
  if ("problem" in checked) {
    errors.address = checked.problem === "refused" ? "customapi.addressRefused" : "customapi.addressInvalid";
  }
  const token = typed.login === "address" ? decodedToken(typed.token.trim()) : typed.token.trim();
  const name = typed.header.trim();
  if (typed.login === "basic") {
    if (!BasicUserSchema.safeParse(typed.user).success) errors.user = "customapi.userInvalid";
    if (!BasicPasswordSchema.safeParse(typed.password).success) errors.password = "customapi.passwordInvalid";
  } else if (typed.login === "header") {
    if (!LoginSchema.safeParse({ type: "header", name, value: "x" }).success)
      errors.header = "customapi.headerInvalid";
  } else if (typed.login === "address" && "address" in checked && !hasTokenPlace(checked.address)) {
    errors.address = "customapi.tokenPlaceMissing";
  }
  if (LOGIN_FIELDS[typed.login].includes("token")) {
    if (!LoginSchema.safeParse({ type: "address", value: token }).success)
      errors.token = "customapi.tokenInvalid";
  }
  if ("problem" in checked || Object.keys(errors).length > 0) return { ok: false, errors };
  const logins: { readonly [Type in LoginType]: Extract<Login, { type: Type }> } = {
    none: { type: "none" },
    basic: { type: "basic", user: typed.user, password: typed.password },
    header: { type: "header", name, value: token },
    address: { type: "address", value: token },
  };
  return { ok: true, text: connectionText({ address: checked.address, login: logins[typed.login] }) };
}

/**
 * What the controls of the login show. A login belongs to an address, so it needs a typed one.
 * @param address the typed address
 * @param login the picked kind of login
 * @param isStored whether an address is stored
 * @returns whether the kind can be picked, what its first entry means and the fields that are shown
 */
export function loginView(
  address: string,
  login: LoginType,
  isStored: boolean,
): {
  readonly enabled: boolean;
  /** A stored login is not none. */
  readonly first: "none" | "unchanged";
  readonly fields: readonly ConnectionField[];
} {
  const enabled = address.trim() !== "";
  return {
    enabled,
    first: isStored && !enabled ? "unchanged" : "none",
    fields: enabled ? LOGIN_FIELDS[login] : [],
  };
}

/**
 * The address and the login to send.
 * @param typed the fields
 * @param isStored whether an address is stored
 * @param allowLoopback whether the machine Glimmer runs on may be asked
 * @returns the text to store (null: keep the stored one), or the text per wrong field
 */
export function connectionToSend(
  typed: TypedConnection,
  isStored: boolean,
  allowLoopback: boolean,
):
  | { readonly ok: true; readonly text: string | null }
  | Extract<ReturnType<typeof checkConnection>, { readonly ok: false }> {
  if (typed.address.trim() === "" && isStored) return { ok: true, text: null };
  return checkConnection(typed, allowLoopback);
}
