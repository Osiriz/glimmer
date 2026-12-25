/**
 * What the check of a form answers, the parts several forms share, and the order in which a checked form is sent. No
 * DOM, and the calls come in as an argument, so that it is tested without a browser. The rules are the exe's (`src/`),
 * so a form refuses what the exe refuses; the server checks everything again.
 */

import type { MessageKey } from "../../src/shared/i18n/messages";
import type { IpcChannel } from "../../src/shared/ipc";
import type { AppSettings } from "../../src/shared/settings";
import { BasicPasswordSchema, BasicUserSchema } from "../../src/sourcekit/basicLogin";
import type { Api, Result, SaveOutcome } from "./api";

/** A call of a secret channel that saves what was typed. */
export interface SecretCall {
  readonly channel: IpcChannel;
  readonly args: readonly string[];
}

/** The outcome of checking a form. */
export type FormCheck =
  | {
      readonly ok: true;
      /** The settings to send: the form's own and nothing else. */
      readonly patch: Readonly<Partial<AppSettings>>;
      /** The secrets to store, in order; `sendForm` sends them after the settings. */
      readonly secrets: readonly SecretCall[];
    }
  | {
      readonly ok: false;
      /** The text per wrong field, by the name the form gave the field. */
      readonly errors: Readonly<Record<string, MessageKey>>;
    };

/**
 * The outcome for a form whose fields were checked.
 * @param problems the text per field, null for a field that is fine
 * @param patch the settings to send
 * @param secrets the secrets to store
 * @returns the errors when a field is wrong, else what to send
 */
export function formCheck(
  problems: Readonly<Record<string, MessageKey | null>>,
  patch: Readonly<Partial<AppSettings>>,
  secrets: readonly SecretCall[] = [],
): FormCheck {
  const errors: Record<string, MessageKey> = {};
  for (const [name, problem] of Object.entries(problems)) if (problem !== null) errors[name] = problem;
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, patch, secrets };
}

/**
 * The settings of the controls a form sends.
 * @param draft the settings as the controls have them
 * @param keys the names
 * @returns these settings alone
 */
export function pick<K extends keyof AppSettings>(
  draft: AppSettings,
  keys: readonly K[],
): Pick<AppSettings, K> {
  return Object.fromEntries(keys.map((key) => [key, draft[key]])) as Pick<AppSettings, K>;
}

/** What a secret has to look like, and the texts when it does not. */
export interface SecretRule {
  readonly pattern: RegExp;
  readonly invalid: MessageKey;
  /** The text when nothing is typed and the server holds none. */
  readonly missing: MessageKey;
}

/**
 * Check what is typed in a secret field; an empty field keeps the stored secret.
 * @param typed what the user typed
 * @param stored whether the server already holds one
 * @param rule what is asked for
 * @returns the key of the text to show, or null when it is fine
 */
export function checkSecret(typed: string, stored: boolean, rule: SecretRule): MessageKey | null {
  if (typed === "") return stored ? null : rule.missing;
  return rule.pattern.test(typed) ? null : rule.invalid;
}

/**
 * The call that stores a typed secret.
 * @param channel the channel of the source
 * @param typed what the user typed
 * @returns the call, or none for an empty field
 */
export function saveSecret(channel: IpcChannel, typed: string): SecretCall[] {
  return typed === "" ? [] : [{ channel, args: [typed] }];
}

/**
 * Check a login: both fields or none (which keeps a stored login). A user without a password, or the reverse, is
 * refused: the two are stored together.
 * @param user what the user typed as the user name
 * @param password what the user typed as the password
 * @param texts the texts for a user name and a password that cannot be used
 * @returns the text per field, null for one that is fine
 */
export function checkLogin(
  user: string,
  password: string,
  texts: Readonly<Record<"user" | "secret", MessageKey>>,
): Record<"user" | "secret", MessageKey | null> {
  if (user === "" && password === "") return { user: null, secret: null };
  return {
    user: BasicUserSchema.safeParse(user).success ? null : texts.user,
    secret: BasicPasswordSchema.safeParse(password).success ? null : texts.secret,
  };
}

/**
 * The call that stores a typed login.
 * @param channel the channel of the source
 * @param user what the user typed as the user name
 * @param password what the user typed as the password
 * @returns the call, or none for empty fields
 */
export function saveLogin(channel: IpcChannel, user: string, password: string): SecretCall[] {
  return user === "" || password === "" ? [] : [{ channel, args: [user, password] }];
}

/**
 * Send a checked form. The address goes before the secret, which must not
 * go to the address from before (which would also delete it again when the address changes, see `secretBinding.ts`).
 * The last save starts the source, once, so that a wrong login is sent only once.
 * @param api the calls
 * @param form the checked form
 * @param mode the source to put on the display
 * @returns what the last save did, or the first problem
 */
export async function sendForm(
  api: Pick<Api, "call" | "saveSettings">,
  form: Extract<FormCheck, { readonly ok: true }>,
  mode: string,
): Promise<Result<SaveOutcome>> {
  if (form.secrets.length > 0) {
    const saved = await api.saveSettings(form.patch);
    if (!saved.ok) return saved;
  }
  for (const { channel, args } of form.secrets) {
    const stored = await api.call(channel, args, form.patch);
    if (!stored.ok) return stored;
  }
  return api.saveSettings({ ...form.patch, screenMode: mode });
}
