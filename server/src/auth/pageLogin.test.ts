import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FIRST_LOCK_MS, FREE_ATTEMPTS } from "./attemptLock";
import { PageLogin } from "./pageLogin";
import { createPinRecord } from "./pinHash";
import { SESSION_IDLE_MS } from "./sessions";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const PIN = "4711";

/**
 * A login over a store in memory.
 * @param pin the stored PIN, null for none
 * @returns the login and what it did
 */
async function setup(pin: string | null = PIN) {
  const stored = { text: pin === null ? null : createPinRecord(pin, randomBytes, 1).text };
  const save = vi.fn(async (record: string): Promise<void> => {
    stored.text = record;
  });
  const codes: (string | null)[] = [];
  const ended: string[] = [];
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const login = new PageLogin({
    store: { load: async () => stored.text, save },
    now: () => performance.now(),
    randomBytes,
    showCode: (code) => codes.push(code),
    onSessionEnded: (session) => ended.push(session),
    log,
  });
  await login.load();
  const ask = (body: unknown, session: string | null = null, secure = false) =>
    login.answer(body, session, secure);
  /** @returns every line of the log */
  const lines = (): string[] =>
    [log.info, log.warn, log.error].flatMap((level) => level.mock.calls.map(([line]) => String(line)));
  return { login, ask, stored, save, codes, ended, log, lines };
}

/**
 * The part of a cookie a browser sends back.
 * @param cookie the `Set-Cookie` header
 * @returns its name and value
 */
const sent = (cookie: string | undefined): string => (cookie ?? "").split(";")[0] as string;

describe("logging in", () => {
  it("opens a session with the right PIN and says how many digits it has before", async () => {
    const { login, ask, lines } = await setup();
    expect(await ask({ action: "status" })).toEqual({
      status: 200,
      body: { ok: true, digits: 4, lockedMs: 0 },
    });
    expect(login.sessionOf(undefined)).toBeNull();
    const answer = await ask({ action: "login", pin: PIN });
    expect(answer).toMatchObject({ status: 200, body: { ok: true } });
    expect(answer.cookie).not.toContain("Secure");
    expect(login.sessionOf(sent(answer.cookie))).toMatch(/^[0-9a-f]{64}$/);
    expect((await ask({ action: "login", pin: PIN }, null, true)).cookie).toContain("; Secure");
    expect(lines().join()).not.toContain(PIN);
    login.close();
  });

  it("compares nothing for a while after too many wrong PINs, not even the right one", async () => {
    const { login, ask, log, lines } = await setup();
    for (let i = 1; i < FREE_ATTEMPTS; i++)
      expect(await ask({ action: "login", pin: "0000" })).toEqual({
        status: 403,
        body: { ok: false, error: "wrongPin" },
      });
    const locked = { status: 429, body: { ok: false, error: "locked", retryMs: FIRST_LOCK_MS } };
    expect(await ask({ action: "login", pin: "0000" })).toEqual(locked);
    expect(await ask({ action: "login", pin: PIN })).toEqual(locked);
    expect((await ask({ action: "status" })).body).toEqual({ ok: true, digits: 4, lockedMs: FIRST_LOCK_MS });
    // Once per lock, and not a word about what was entered.
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(lines().join()).not.toContain("0000");
    vi.advanceTimersByTime(FIRST_LOCK_MS);
    expect((await ask({ action: "login", pin: PIN })).status).toBe(200);
    // The right one sets the count back.
    expect((await ask({ action: "login", pin: "0000" })).status).toBe(403);
    login.close();
  });

  it("counts wrong PINs that arrive at the same time", async () => {
    const { ask } = await setup();
    const answers = await Promise.all(
      Array.from({ length: 50 }, () => ask({ action: "login", pin: "0000" })),
    );
    expect(answers.filter(({ status }) => status === 403)).toHaveLength(FREE_ATTEMPTS - 1);
  });

  it("ends the session at the logout, and does not mind one without a session", async () => {
    const { login, ask, ended } = await setup();
    const cookie = sent((await ask({ action: "login", pin: PIN })).cookie);
    const session = login.sessionOf(cookie) as string;
    expect(await ask({ action: "logout" }, session)).toEqual({ status: 200, body: { ok: true } });
    expect(ended).toEqual([session]);
    expect(login.sessionOf(cookie)).toBeNull();
    expect((await ask({ action: "logout" })).status).toBe(200);
    // Without a session nothing ends: the live updates of nobody are closed.
    expect(ended).toEqual([session]);
  });

  it("keeps a session open that is used, and ends all of them when the server stops", async () => {
    const { login, ask, ended } = await setup();
    const cookie = sent((await ask({ action: "login", pin: PIN })).cookie);
    const session = login.sessionOf(cookie) as string;
    vi.advanceTimersByTime(SESSION_IDLE_MS - 1);
    login.use(session);
    vi.advanceTimersByTime(SESSION_IDLE_MS - 1);
    expect(login.sessionOf(cookie)).toBe(session);
    login.close();
    expect(ended).toEqual([session]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    null,
    "login",
    {},
    { action: "open" },
    { action: "login" },
    { action: "login", pin: "12" },
    { action: "login", pin: 4711 },
    { action: "login", pin: PIN, more: 1 },
    { action: "enterCode", code: "12345" },
    { action: "create", ticket: "a".repeat(65), pin: PIN },
    { action: "change", pin: PIN, newPin: "123456789" },
  ])("does not understand %j", async (body) => {
    const { ask } = await setup();
    expect(await ask(body)).toEqual({ status: 400, body: { ok: false, error: "invalidArguments" } });
  });

  it("cannot set the PIN up again", async () => {
    const { ask, codes, save } = await setup();
    for (const body of [
      { action: "showCode" },
      { action: "enterCode", code: "123456" },
      { action: "create", ticket: "", pin: "9999" },
    ])
      expect(await ask(body)).toEqual({ status: 409, body: { ok: false, error: "pinExists" } });
    expect(codes).toEqual([]);
    expect(save).not.toHaveBeenCalled();
  });
});

/**
 * Ask for a code and enter it.
 * @param parts the login and what it shows
 * @returns the ticket for setting the PIN
 */
async function ticketOf(parts: Awaited<ReturnType<typeof setup>>): Promise<string> {
  await parts.ask({ action: "showCode" });
  return (await parts.ask({ action: "enterCode", code: parts.codes.at(-1) })).body.ticket as string;
}

describe("setting the PIN up", () => {
  it("takes the code from the display, then a PIN, and logs in", async () => {
    const parts = await setup(null);
    const { login, ask, codes, stored, log } = parts;
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(login.sessionOf("glimmer_=x")).toBeNull();
    expect((await ask({ action: "status" })).body).toEqual({ ok: true, digits: null, lockedMs: 0 });
    expect(await ask({ action: "login", pin: PIN })).toEqual({
      status: 409,
      body: { ok: false, error: "noPin" },
    });
    // Nothing is on the display until somebody opens the page.
    expect(codes).toEqual([]);
    expect(await ask({ action: "showCode" })).toEqual({ status: 200, body: { ok: true, validMs: 600_000 } });
    const code = codes[0] as string;
    // The code is in the log too, for a display that stays dark.
    expect(log.warn.mock.calls.at(-1)?.[0]).toContain(code);
    const entered = await ask({ action: "enterCode", code });
    expect(entered.status).toBe(200);
    expect(codes).toEqual([code, null]);
    const answer = await ask({ action: "create", ticket: entered.body.ticket, pin: "123456" });
    expect(answer.status).toBe(200);
    expect(login.sessionOf(sent(answer.cookie))).not.toBeNull();
    expect(stored.text).toMatch(/^1:15:6:/);
    expect((await ask({ action: "status" })).body.digits).toBe(6);
    expect((await ask({ action: "login", pin: "123456" })).status).toBe(200);
    login.close();
  });

  it("refuses a wrong code, a code that is over and a PIN without the ticket", async () => {
    const parts = await setup(null);
    const { ask, codes, save, log } = parts;
    const expired = { status: 409, body: { ok: false, error: "codeExpired" } };
    expect(await ask({ action: "enterCode", code: "123456" })).toEqual(expired);
    expect(await ask({ action: "create", ticket: "", pin: PIN })).toEqual(expired);
    await ask({ action: "showCode" });
    const wrong = codes[0] === "000000" ? "000001" : "000000";
    for (let i = 1; i < FREE_ATTEMPTS; i++)
      expect((await ask({ action: "enterCode", code: wrong })).body.error).toBe("wrongCode");
    const locked = { status: 429, body: { ok: false, error: "locked", retryMs: FIRST_LOCK_MS } };
    expect(await ask({ action: "enterCode", code: wrong })).toEqual(locked);
    expect(await ask({ action: "showCode" })).toEqual(locked);
    expect((await ask({ action: "status" })).body.lockedMs).toBe(FIRST_LOCK_MS);
    // The missing PIN, the code and the lock.
    expect(log.warn).toHaveBeenCalledTimes(3);
    expect(save).not.toHaveBeenCalled();
  });

  it("lets only the first of two set the PIN", async () => {
    const parts = await setup(null);
    const { login, ask, save } = parts;
    const first = await ticketOf(parts);
    const second = await ticketOf(parts);
    // A newer code replaces the ticket of the one before.
    expect((await ask({ action: "create", ticket: first, pin: "1111" })).body.error).toBe("codeExpired");
    const answers = await Promise.all([
      ask({ action: "create", ticket: second, pin: "2222" }),
      ask({ action: "create", ticket: second, pin: "3333" }),
    ]);
    expect(answers.map(({ body }) => body.error)).toEqual([undefined, "busy"]);
    expect(save).toHaveBeenCalledTimes(1);
    expect((await ask({ action: "create", ticket: second, pin: "3333" })).body.error).toBe("pinExists");
    login.close();
  });

  it("takes a code from the display that somebody else asked for meanwhile", async () => {
    const parts = await setup(null);
    const { login, ask, codes } = parts;
    const ticket = await ticketOf(parts);
    await ask({ action: "showCode" });
    expect(codes.at(-1)).not.toBeNull();
    expect((await ask({ action: "create", ticket, pin: PIN })).status).toBe(200);
    expect(codes.at(-1)).toBeNull();
    login.close();
  });

  it("says that the PIN could not be stored, and lets the same ticket try again", async () => {
    const parts = await setup(null);
    const { login, ask, save, log } = parts;
    const ticket = await ticketOf(parts);
    save.mockRejectedValueOnce(new Error("EROFS: read-only file system"));
    expect(await ask({ action: "create", ticket, pin: PIN })).toEqual({
      status: 500,
      body: { ok: false, error: "writeFailed" },
    });
    expect(log.error.mock.calls[0]?.[0]).toContain("EROFS");
    expect(log.error.mock.calls[0]?.[0]).not.toContain(PIN);
    expect((await ask({ action: "status" })).body.digits).toBeNull();
    expect((await ask({ action: "create", ticket, pin: PIN })).status).toBe(200);
    login.close();
  });

  it("takes the code off the display when the server stops", async () => {
    const { login, ask, codes } = await setup(null);
    await ask({ action: "showCode" });
    login.close();
    expect(codes.at(-1)).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("changing the PIN", () => {
  it("needs a session and the old PIN, and ends every other session", async () => {
    const { login, ask, ended, save, lines } = await setup();
    const cookie = sent((await ask({ action: "login", pin: PIN })).cookie);
    const session = login.sessionOf(cookie) as string;
    expect((await ask({ action: "change", pin: PIN, newPin: "1234" })).body.error).toBe("loginRequired");
    expect((await ask({ action: "change", pin: "0000", newPin: "1234" }, session)).body.error).toBe(
      "wrongPin",
    );
    expect(save).not.toHaveBeenCalled();
    const answer = await ask({ action: "change", pin: PIN, newPin: "987654" }, session, true);
    expect(answer.status).toBe(200);
    expect(ended).toEqual([session]);
    expect(login.sessionOf(cookie)).toBeNull();
    expect(login.sessionOf(sent(answer.cookie))).not.toBeNull();
    expect((await ask({ action: "login", pin: PIN })).body.error).toBe("wrongPin");
    expect((await ask({ action: "login", pin: "987654" })).status).toBe(200);
    expect(lines().join()).not.toMatch(/987654|4711/);
    login.close();
  });

  it("keeps the old PIN and the sessions when the new one cannot be stored", async () => {
    const { login, ask, save, ended, log } = await setup();
    const cookie = sent((await ask({ action: "login", pin: PIN })).cookie);
    save.mockRejectedValueOnce(new Error("ENOSPC"));
    log.info.mockClear();
    const answer = await ask({ action: "change", pin: PIN, newPin: "1234" }, login.sessionOf(cookie));
    expect(answer.body.error).toBe("writeFailed");
    expect(log.info).not.toHaveBeenCalled();
    expect(ended).toEqual([]);
    expect((await ask({ action: "login", pin: PIN })).status).toBe(200);
    login.close();
  });
});
