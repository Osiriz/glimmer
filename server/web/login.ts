/**
 * The login window's calls and decisions, without a DOM: what the server said, what the window shows for it, and which
 * inputs count as typed. The window itself is `ui/loginWindow.ts`.
 */

import * as z from "zod";
import type { MessageKey } from "../../src/shared/i18n/messages";
import { PIN_MAX_DIGITS, PIN_MIN_DIGITS, PIN_PATTERN } from "../src/auth/pinRules";
import type { FetchFn } from "./api";
import type { Say } from "./view";

/** Why a request of the login window failed. */
export type LoginFailure =
  | "network"
  | "wrongPin"
  | "wrongCode"
  /** The code or the ticket for it does not count any more. */
  | "codeExpired"
  /** Somebody else set the PIN up meanwhile. */
  | "pinExists"
  /** The PIN was reset meanwhile. */
  | "noPin"
  | "writeFailed"
  | "loginRequired"
  | "other";

/** The answer to a request of the login window; `locked` says how long no entry is accepted. */
export type LoginResult<T> =
  | { readonly kind: "ok"; readonly value: T }
  | { readonly kind: "locked"; readonly retryMs: number }
  | { readonly kind: "failed"; readonly why: LoginFailure };

/** What the window has to show. */
export interface LoginStatus {
  /** The number of digits of the PIN; null while there is none and it has to be set up. */
  readonly digits: number | null;
  /** How long no entry is accepted, in milliseconds (0: one is). */
  readonly lockedMs: number;
}

const StatusSchema = z.object({
  ok: z.literal(true),
  digits: z.number().int().min(PIN_MIN_DIGITS).max(PIN_MAX_DIGITS).nullable(),
  lockedMs: z.number().nonnegative(),
});
const CodeShownSchema = z.object({ ok: z.literal(true), validMs: z.number().nonnegative() });
const TicketSchema = z.object({ ok: z.literal(true), ticket: z.string() });
const DoneSchema = z.object({ ok: z.literal(true) });
const RefusalSchema = z.object({
  ok: z.literal(false),
  error: z.string(),
  retryMs: z.number().nonnegative().optional(),
});

/** The codes of the server the window has a text of its own for. */
const FAILURES = [
  "wrongPin",
  "wrongCode",
  "codeExpired",
  "pinExists",
  "noPin",
  "writeFailed",
  "loginRequired",
] as const satisfies readonly LoginFailure[];

/** The requests of the login window. */
export interface LoginApi {
  status(): Promise<LoginResult<LoginStatus>>;
  /** Have the display show the setup code; the value is how long it is valid in milliseconds. */
  showCode(): Promise<LoginResult<number>>;
  /** Check the setup code; the value is the ticket for setting the PIN. */
  enterCode(code: string): Promise<LoginResult<string>>;
  /** Set the first PIN; the browser is logged in then. */
  create(ticket: string, pin: string): Promise<LoginResult<null>>;
  logIn(pin: string): Promise<LoginResult<null>>;
  change(pin: string, newPin: string): Promise<LoginResult<null>>;
  logOut(): Promise<LoginResult<null>>;
}

/**
 * Create the requests.
 * @param send the `fetch` of the browser
 * @returns the requests
 */
export function createLoginApi(send: FetchFn): LoginApi {
  /**
   * Send a request to the login route.
   * @param request the action and its values
   * @param schema what a good answer looks like
   * @param read takes the value out of it
   * @returns the result
   */
  const ask = async <A, T>(
    request: Readonly<Record<string, string>>,
    schema: z.ZodType<A>,
    read: (answer: A) => T,
  ): Promise<LoginResult<T>> => {
    let response: Response;
    try {
      response = await send("login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
      });
    } catch {
      return { kind: "failed", why: "network" };
    }
    const body: unknown = await response.json().catch(() => null);
    const good = schema.safeParse(body);
    if (response.ok && good.success) return { kind: "ok", value: read(good.data) };
    const refusal = RefusalSchema.safeParse(body);
    if (!refusal.success) return { kind: "failed", why: "other" };
    const { error, retryMs } = refusal.data;
    if (error === "locked" && retryMs !== undefined) return { kind: "locked", retryMs };
    return { kind: "failed", why: FAILURES.find((code) => code === error) ?? "other" };
  };
  const done = (request: Readonly<Record<string, string>>): Promise<LoginResult<null>> =>
    ask(request, DoneSchema, () => null);

  return {
    status: () => ask({ action: "status" }, StatusSchema, ({ digits, lockedMs }) => ({ digits, lockedMs })),
    showCode: () => ask({ action: "showCode" }, CodeShownSchema, ({ validMs }) => validMs),
    enterCode: (code) => ask({ action: "enterCode", code }, TicketSchema, ({ ticket }) => ticket),
    create: (ticket, pin) => done({ action: "create", ticket, pin }),
    logIn: (pin) => done({ action: "login", pin }),
    change: (pin, newPin) => done({ action: "change", pin, newPin }),
    logOut: () => done({ action: "logout" }),
  };
}

/** The text of every failure. */
const FAILURE_TEXTS: Readonly<Record<LoginFailure, MessageKey>> = {
  network: "web.error.network",
  wrongPin: "web.login.wrongPin",
  wrongCode: "web.login.wrongCode",
  codeExpired: "web.login.codeExpired",
  pinExists: "web.login.pinExists",
  noPin: "web.login.noPin",
  writeFailed: "web.login.pinNotSaved",
  loginRequired: "web.error.loginRequired",
  other: "web.error.other",
};

/**
 * The text for a request that did not work.
 * @param result the answer
 * @returns the text
 */
export function loginProblemText(result: Exclude<LoginResult<unknown>, { kind: "ok" }>): Say {
  return result.kind === "locked"
    ? { key: "web.login.locked", params: { time: formatRemaining(result.retryMs) } }
    : { key: FAILURE_TEXTS[result.why] };
}

/**
 * A remaining time as minutes and seconds.
 * @param ms the time in milliseconds
 * @returns for example `9:41`; the last second counts until it is over
 */
export function formatRemaining(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * The digits of an entry.
 * @param text what is in the field (a pasted code may have a space in the middle)
 * @param digits how many the field takes
 * @returns the digits only, no more than that
 */
export function digitsOf(text: string, digits: number): string {
  return text.replaceAll(/[^0-9]/g, "").slice(0, digits);
}

/**
 * Whether somebody typed or pasted what changed in a field. A browser that fills in a saved PIN by itself does not count:
 * an old one would be sent again and again and lock the login.
 * @param inputType the `inputType` of the event, undefined when it has none
 * @returns true for typed and pasted digits
 */
export function isTyped(inputType: string | undefined): boolean {
  return /^insert(?:Text|CompositionText|FromPaste|FromDrop)$/.test(inputType ?? "");
}

/**
 * What is wrong with the fields for changing the PIN.
 * @param pin the PIN until now
 * @param newPin the new one
 * @param repeated the new one again
 * @returns the text, null when they can be sent
 */
export function pinChangeProblem(pin: string, newPin: string, repeated: string): MessageKey | null {
  if (!PIN_PATTERN.test(pin) || !PIN_PATTERN.test(newPin)) return "web.pin.invalid";
  return newPin === repeated ? null : "web.login.repeatDiffers";
}
