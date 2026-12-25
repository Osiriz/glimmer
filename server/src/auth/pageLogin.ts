/**
 * The login of the configuration page. Nothing of the page is given to anybody without a session. While there is no PIN
 * (the first start, an update from a version without one, a deleted or unreadable file), the page can only set one up,
 * and that needs the code the display shows (`setupCode.ts`).
 *
 * All of it goes through one route, `POST /login`, whose answers say only what the login window needs. PINs and codes
 * are never logged, except the setup code itself: with a display that stays dark the log is the only place to read it.
 */

import * as z from "zod";
import { errorMessage } from "../../../src/shared/diagnostics/errorMessage";
import { redactPaths } from "../../../src/shared/diagnostics/redactPaths";
import { AttemptLock } from "./attemptLock";
import { createPinRecord, isPin, parsePinRecord } from "./pinHash";
import type { PinRecord } from "./pinHash";
import { CODE_PATTERN, PIN_PATTERN } from "./pinRules";
import { CODE_VALID_MS, SetupCode } from "./setupCode";
import { sessionCookie, Sessions } from "./sessions";

const PinSchema = z.string().regex(PIN_PATTERN);

/** What the login window can ask for. */
const LoginRequestSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("status") }),
  z.strictObject({ action: z.literal("showCode") }),
  z.strictObject({ action: z.literal("enterCode"), code: z.string().regex(CODE_PATTERN) }),
  z.strictObject({ action: z.literal("create"), ticket: z.string().max(64), pin: PinSchema }),
  z.strictObject({ action: z.literal("login"), pin: PinSchema }),
  z.strictObject({ action: z.literal("change"), pin: PinSchema, newPin: PinSchema }),
  z.strictObject({ action: z.literal("logout") }),
]);

/** Where the record of the PIN is kept (a `KeyStore`). */
export interface PinStore {
  load(): Promise<string | null>;
  save(record: string): Promise<void>;
}

/** What the login needs. */
export interface PageLoginOptions {
  readonly store: PinStore;
  /** A monotonic clock in milliseconds. */
  readonly now: () => number;
  readonly randomBytes: (size: number) => Buffer;
  /** Shows a setup code on the display, or takes it away (null). */
  readonly showCode: (code: string | null) => void;
  /** Called with every session that ended. */
  readonly onSessionEnded: (session: string) => void;
  readonly log: { info(message: string): void; warn(message: string): void; error(message: string): void };
}

/** The answer of the login route. */
export interface LoginAnswer {
  readonly status: number;
  readonly body: Readonly<Record<string, unknown>>;
  /** The `Set-Cookie` header of a new session. */
  readonly cookie?: string;
}

/**
 * An answer that refuses.
 * @param status the HTTP status
 * @param error the code of the reason
 * @param more what else the window needs
 * @returns the answer
 */
function refusal(status: number, error: string, more: Readonly<Record<string, unknown>> = {}): LoginAnswer {
  return { status, body: { ok: false, error, ...more } };
}

/**
 * The refusal while nothing is compared.
 * @param retryMs how long
 * @returns the answer
 */
function locked(retryMs: number): LoginAnswer {
  return refusal(429, "locked", { retryMs: Math.ceil(retryMs) });
}

/** The login of the page. */
export class PageLogin {
  private readonly options: PageLoginOptions;
  private readonly sessions: Sessions;
  private readonly lock: AttemptLock;
  private readonly code: SetupCode;
  private record: PinRecord | null = null;
  /** Whether a PIN is being stored: a second one must not overtake it. */
  private saving = false;

  /** @param options the store, the clock, the random source and the display */
  constructor(options: PageLoginOptions) {
    this.options = options;
    this.sessions = new Sessions({
      now: options.now,
      randomBytes: options.randomBytes,
      onEnded: options.onSessionEnded,
    });
    this.lock = new AttemptLock(options.now);
    this.code = new SetupCode({
      now: options.now,
      randomBytes: options.randomBytes,
      announce: (code) => {
        if (code !== null) {
          options.log.warn(
            `The code for setting up the PIN of the configuration page is ${code} (valid for ${CODE_VALID_MS / 60_000} minutes).`,
          );
        }
        options.showCode(code);
      },
      onLocked: (waitMs) => this.reportLock("setup codes", waitMs),
    });
  }

  /** Read the stored PIN; without one the page can only be set up. */
  async load(): Promise<void> {
    const text = await this.options.store.load();
    this.record = text === null ? null : parsePinRecord(text);
    if (this.record === null) {
      this.options.log.warn(
        "The configuration page has no PIN yet: open it, and the display shows a code for setting one up.",
      );
    }
  }

  /**
   * The session of a request.
   * @param cookies the `Cookie` header
   * @returns the session, null for somebody who is not logged in
   */
  sessionOf(cookies: string | undefined): string | null {
    return this.record === null ? null : this.sessions.find(cookies, this.record.id);
  }

  /**
   * Note that a session is being used: it ends 12 hours after the last time.
   * @param session the session
   */
  use(session: string): void {
    this.sessions.use(session);
  }

  /** End every session and take the code from the display (the server stops). */
  close(): void {
    this.code.end();
    this.sessions.endAll();
  }

  /**
   * Answer a request of the login window.
   * @param body the request
   * @param session the session of the request, null without one
   * @param secure whether the page was opened over HTTPS
   * @returns the answer
   */
  async answer(body: unknown, session: string | null, secure: boolean): Promise<LoginAnswer> {
    const parsed = LoginRequestSchema.safeParse(body);
    if (!parsed.success) return refusal(400, "invalidArguments");
    const request = parsed.data;
    switch (request.action) {
      case "status":
        return this.status();
      case "showCode":
        return this.showCode();
      case "enterCode":
        return this.enterCode(request.code);
      case "create":
        return this.create(request.ticket, request.pin, secure);
      case "login":
        return this.logIn(request.pin, secure);
      case "change":
        return session === null
          ? refusal(401, "loginRequired")
          : this.change(request.pin, request.newPin, secure);
      case "logout":
        if (session !== null) this.sessions.end(session);
        return { status: 200, body: { ok: true } };
    }
  }

  /** @returns what the window has to show */
  private status(): LoginAnswer {
    const { record } = this;
    const lockedMs = Math.ceil(record === null ? this.code.lockedMs : this.lock.remainingMs);
    return { status: 200, body: { ok: true, digits: record?.digits ?? null, lockedMs } };
  }

  /** @returns how long the code on the display is valid */
  private showCode(): LoginAnswer {
    if (this.record !== null) return refusal(409, "pinExists");
    const validMs = this.code.show();
    return validMs === null
      ? locked(this.code.lockedMs)
      : { status: 200, body: { ok: true, validMs: Math.floor(validMs) } };
  }

  /**
   * Check a setup code.
   * @param code the digits
   * @returns a ticket for the right code
   */
  private enterCode(code: string): LoginAnswer {
    if (this.record !== null) return refusal(409, "pinExists");
    const result = this.code.enter(code);
    switch (result.kind) {
      case "ticket":
        return { status: 200, body: { ok: true, ticket: result.ticket } };
      case "locked":
        return locked(result.retryMs);
      case "wrong":
        return refusal(403, "wrongCode");
      case "expired":
        return refusal(409, "codeExpired");
    }
  }

  /**
   * Set the first PIN.
   * @param ticket the ticket for the setup code
   * @param pin the PIN
   * @param secure whether the page was opened over HTTPS
   * @returns the answer; whoever set the PIN is logged in
   */
  private async create(ticket: string, pin: string, secure: boolean): Promise<LoginAnswer> {
    if (this.record !== null) return refusal(409, "pinExists");
    if (!this.code.accepts(ticket)) return refusal(409, "codeExpired");
    const answer = await this.store(pin, secure);
    if (answer.status === 200) {
      this.code.end();
      this.options.log.info("The PIN of the configuration page was set up.");
    }
    return answer;
  }

  /**
   * Log in.
   * @param pin the PIN
   * @param secure whether the page was opened over HTTPS
   * @returns the answer
   */
  private logIn(pin: string, secure: boolean): LoginAnswer {
    const { record } = this;
    if (record === null) return refusal(409, "noPin");
    const refused = this.compare(record, pin);
    if (refused !== null) return refused;
    this.options.log.info("Somebody logged in to the configuration page.");
    return this.begin(record, secure);
  }

  /**
   * Change the PIN. Everybody else is logged out.
   * @param pin the PIN until now
   * @param newPin the new one
   * @param secure whether the page was opened over HTTPS
   * @returns the answer
   */
  private async change(pin: string, newPin: string, secure: boolean): Promise<LoginAnswer> {
    // There is a session, so there is a PIN.
    const refused = this.compare(this.record as PinRecord, pin);
    if (refused !== null) return refused;
    const answer = await this.store(newPin, secure);
    if (answer.status === 200) this.options.log.info("The PIN of the configuration page was changed.");
    return answer;
  }

  /**
   * Compare a PIN, unless too many were wrong. The count and the comparison are one step without a wait in between.
   * @param record the stored PIN
   * @param pin the PIN that was entered
   * @returns null for the right one, else the refusal
   */
  private compare(record: PinRecord, pin: string): LoginAnswer | null {
    const retryMs = this.lock.remainingMs;
    if (retryMs > 0) return locked(retryMs);
    if (isPin(record, pin)) {
      this.lock.succeeded();
      return null;
    }
    const waitMs = this.lock.failed();
    if (waitMs === 0) return refusal(403, "wrongPin");
    this.reportLock("PINs", waitMs);
    return locked(waitMs);
  }

  /**
   * Store a PIN; the sessions of the one before end.
   * @param pin the PIN
   * @param secure whether the page was opened over HTTPS
   * @returns the answer with a new session
   */
  private async store(pin: string, secure: boolean): Promise<LoginAnswer> {
    if (this.saving) return refusal(409, "busy");
    this.saving = true;
    try {
      const record = createPinRecord(pin, this.options.randomBytes);
      await this.options.store.save(record.text);
      this.record = record;
      this.sessions.endAll();
      return this.begin(record, secure);
    } catch (error) {
      this.options.log.error(`The PIN could not be stored (${redactPaths(errorMessage(error))}).`);
      return refusal(500, "writeFailed");
    } finally {
      this.saving = false;
    }
  }

  /**
   * Begin a session.
   * @param record the PIN it belongs to
   * @param secure whether the page was opened over HTTPS
   * @returns the answer with its cookie
   */
  private begin(record: PinRecord, secure: boolean): LoginAnswer {
    return {
      status: 200,
      body: { ok: true },
      cookie: sessionCookie(record.id, secure, this.sessions.begin()),
    };
  }

  /**
   * Say in the log that a lock began. Nothing about the sender: behind a container it is often the same for everybody.
   * @param what what was entered wrongly
   * @param waitMs the wait
   */
  private reportLock(what: string, waitMs: number): void {
    this.options.log.warn(
      `Too many wrong ${what} were entered on the configuration page; no more are accepted for ${waitMs / 1000} s.`,
    );
  }
}
