/**
 * Who is logged in to the configuration page: a random token per login, kept in memory only (a restart ends all of
 * them), and the cookie that carries it.
 *
 * - The cookie is `HttpOnly` (no script reads it) and `SameSite=Lax` (another site cannot use it for a change, a link
 *   from a dashboard works). `Secure` depends on how the page was opened for this login, so that the same server works
 *   over a proxy with HTTPS and over its plain address. The two kinds have different names: a browser refuses to replace
 *   a `Secure` cookie from a page without HTTPS.
 * - It names no path: the browser takes the folder of the login route, which is right with and without a path prefix of a
 *   proxy.
 * - The name holds the id of the PIN, so two containers on one host do not overwrite each other's cookie (browsers do
 *   not tell ports apart).
 */

/** A session ends so long after it was last used. */
export const SESSION_IDLE_MS = 12 * 60 * 60_000;

/** How often the sessions that ran out are looked for (their live updates end then). */
export const SESSION_CHECK_MS = 60_000;

/** What the sessions need. */
export interface SessionsOptions {
  /** A monotonic clock in milliseconds. */
  readonly now: () => number;
  readonly randomBytes: (size: number) => Buffer;
  /** Called with every session that ended. */
  readonly onEnded: (session: string) => void;
}

/** The open sessions. */
export class Sessions {
  private readonly options: SessionsOptions;
  /** The tokens and when each was used last. */
  private readonly open = new Map<string, number>();
  private timer: ReturnType<typeof setInterval> | undefined;

  /** @param options the clock, the random source and who is told about an end */
  constructor(options: SessionsOptions) {
    this.options = options;
  }

  /**
   * Begin a session.
   * @returns its token
   */
  begin(): string {
    const session = this.options.randomBytes(32).toString("hex");
    this.open.set(session, this.options.now());
    this.timer ??= setInterval(() => this.endOld(), SESSION_CHECK_MS);
    return session;
  }

  /**
   * The session of a request.
   * @param cookies the `Cookie` header
   * @param id the id of the PIN
   * @returns the token, null without a session that is still open
   */
  find(cookies: string | undefined, id: string): string | null {
    for (const part of (cookies ?? "").split(";")) {
      const [name, value = ""] = part.trim().split("=", 2);
      if (name !== cookieName(id, false) && name !== cookieName(id, true)) continue;
      const used = this.open.get(value);
      if (used !== undefined && this.options.now() - used < SESSION_IDLE_MS) return value;
    }
    return null;
  }

  /**
   * Note that a session is being used (the page was opened or something was changed).
   * @param session the token of an open session
   */
  use(session: string): void {
    if (this.open.has(session)) this.open.set(session, this.options.now());
  }

  /**
   * End a session.
   * @param session the token
   */
  end(session: string): void {
    this.open.delete(session);
    if (this.open.size === 0) this.stopTimer();
    this.options.onEnded(session);
  }

  /** End every session. */
  endAll(): void {
    for (const session of this.open.keys()) this.end(session);
  }

  /** End the sessions nobody has used for too long. */
  private endOld(): void {
    const now = this.options.now();
    for (const [session, used] of this.open) if (now - used >= SESSION_IDLE_MS) this.end(session);
  }

  /** Stop looking for old sessions. */
  private stopTimer(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }
}

/**
 * The name of the cookie.
 * @param id the id of the PIN
 * @param secure whether the page was opened over HTTPS
 * @returns the name
 */
function cookieName(id: string, secure: boolean): string {
  return `glimmer_${id}${secure ? "_s" : ""}`;
}

/**
 * The `Set-Cookie` header of a session. The cookie ends with the browser session at the latest.
 * @param id the id of the PIN
 * @param secure whether the page was opened over HTTPS
 * @param session the token
 * @returns the value of the header
 */
export function sessionCookie(id: string, secure: boolean, session: string): string {
  return `${cookieName(id, secure)}=${session}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}
