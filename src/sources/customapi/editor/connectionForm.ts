/** What the user typed as the address and the login, and whether it can be used. */

import type { MessageKey } from "../../../shared/i18n/messages";
import { isLoopbackHostname } from "../../../sourcekit/hostAddress";
import { BasicPasswordSchema, BasicUserSchema } from "../../../sourcekit/basicLogin";
import { connectionText, LoginSchema, parseApiAddress } from "../connection";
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

/** The kinds of login in the order of the dropdown, and the fields each one has. */
export const LOGIN_FIELDS: Readonly<Record<LoginType, readonly ConnectionField[]>> = {
  none: [],
  basic: ["user", "password"],
  header: ["header", "token"],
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
  const token = typed.token.trim();
  const name = typed.header.trim();
  if (typed.login === "basic") {
    if (!BasicUserSchema.safeParse(typed.user).success) errors.user = "customapi.userInvalid";
    if (!BasicPasswordSchema.safeParse(typed.password).success) errors.password = "customapi.passwordInvalid";
  } else if (typed.login === "header") {
    if (!LoginSchema.safeParse({ type: "header", name, value: "x" }).success)
      errors.header = "customapi.headerInvalid";
    if (!LoginSchema.safeParse({ type: "header", name: "X-Key", value: token }).success)
      errors.token = "customapi.tokenInvalid";
  }
  if ("problem" in checked || Object.keys(errors).length > 0) return { ok: false, errors };
  const login =
    typed.login === "basic"
      ? { type: typed.login, user: typed.user, password: typed.password }
      : typed.login === "header"
        ? { type: typed.login, name, value: token }
        : { type: typed.login };
  return { ok: true, text: connectionText({ address: checked.address, login }) };
}
