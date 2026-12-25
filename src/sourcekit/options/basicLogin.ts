/**
 * The optional login of a source's form (user name and password together): checking what was typed and handing it to
 * the main process, which stores it encrypted. It is never kept in the renderer.
 */

import { ipcErrorMessage } from "../../renderer/ipcErrors";
import { BasicPasswordSchema, BasicUserSchema } from "../basicLogin";

/** The part of an input the login uses. */
type LoginInput = Pick<HTMLInputElement, "value" | "focus" | "reportValidity" | "setCustomValidity">;

/** What differs between the sources with a login. */
export interface EnteredLogin {
  readonly user: LoginInput;
  readonly password: LoginInput;
  /** The text for a user name that cannot be used. */
  readonly userInvalid: string;
  /** The text for a missing or unusable password. */
  readonly passwordInvalid: string;
  /** Hand the login to the main process. */
  readonly save: (user: string, password: string) => Promise<unknown>;
  /** Show a line below the source's form. */
  readonly setStatus: (text: string) => void;
}

/**
 * Mark an input as wrong.
 * @param input the input
 * @param text what is wrong
 */
function complain(input: LoginInput, text: string): void {
  input.setCustomValidity(text);
  input.reportValidity();
  input.focus();
}

/**
 * Store a newly entered login; two empty fields keep the stored one.
 * @param login the fields and what differs for this source
 * @returns false when the input is invalid or saving failed (the reason is shown)
 */
export async function saveEnteredLogin(login: EnteredLogin): Promise<boolean> {
  const user = login.user.value.trim();
  // Not trimmed: a password may begin or end with a space.
  const password = login.password.value;
  login.user.setCustomValidity("");
  login.password.setCustomValidity("");
  if (user === "" && password === "") return true;
  if (!BasicUserSchema.safeParse(user).success) {
    complain(login.user, login.userInvalid);
    return false;
  }
  if (!BasicPasswordSchema.safeParse(password).success) {
    complain(login.password, login.passwordInvalid);
    return false;
  }
  try {
    await login.save(user, password);
  } catch (error) {
    login.setStatus(ipcErrorMessage(error));
    return false;
  }
  login.user.value = "";
  login.password.value = "";
  return true;
}
