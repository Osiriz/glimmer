import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SESSION_CHECK_MS, SESSION_IDLE_MS, sessionCookie, Sessions } from "./sessions";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** @returns sessions whose ends are recorded */
function setup() {
  const ended: string[] = [];
  const sessions = new Sessions({
    now: () => performance.now(),
    randomBytes,
    onEnded: (session) => ended.push(session),
  });
  return { sessions, ended };
}

it("finds a session by its cookie, sent over HTTP or HTTPS, among other cookies", () => {
  const { sessions } = setup();
  const session = sessions.begin();
  expect(session).toMatch(/^[0-9a-f]{64}$/);
  const plain = sessionCookie("abcd", false, session);
  const secure = sessionCookie("abcd", true, session);
  expect(plain).toBe(`glimmer_abcd=${session}; HttpOnly; SameSite=Lax`);
  expect(secure).toMatch(/; HttpOnly; SameSite=Lax; Secure$/);
  // A browser does not let a plain page replace a Secure cookie: they need different names.
  expect(secure.split("=")[0]).not.toBe(plain.split("=")[0]);
  for (const cookie of [plain, secure]) {
    const sent = cookie.split(";")[0] as string;
    expect(sessions.find(sent, "abcd")).toBe(session);
    expect(sessions.find(`x=1; ${sent}; y`, "abcd")).toBe(session);
    // The PIN was changed, or it is the cookie of another container on the same host.
    expect(sessions.find(sent, "ffff")).toBeNull();
  }
  // An old plain cookie does not hide the good one.
  expect(sessions.find(`glimmer_abcd=old; glimmer_abcd_s=${session}`, "abcd")).toBe(session);
  sessions.endAll();
});

it.each([undefined, "", "glimmer_abcd", "glimmer_abcd=", "glimmer_abcd=unknown", "other=1"])(
  "finds nothing for %j",
  (cookies) => {
    const { sessions } = setup();
    sessions.begin();
    expect(sessions.find(cookies, "abcd")).toBeNull();
    sessions.endAll();
  },
);

it("ends a session 12 hours after its last use, and tells it soon even when nobody asks", () => {
  const { sessions, ended } = setup();
  const [used, idle] = [sessions.begin(), sessions.begin()];
  const isOpen = (session: string): boolean => sessions.find(`glimmer_a=${session}`, "a") === session;
  vi.advanceTimersByTime(SESSION_IDLE_MS - 1);
  expect(isOpen(idle)).toBe(true);
  sessions.use(used);
  vi.advanceTimersByTime(1);
  expect(isOpen(idle)).toBe(false);
  vi.advanceTimersByTime(SESSION_CHECK_MS);
  expect(ended).toEqual([idle]);
  expect(isOpen(used)).toBe(true);
  // A session that is over does not come back.
  sessions.use(idle);
  expect(isOpen(idle)).toBe(false);
  vi.advanceTimersByTime(SESSION_IDLE_MS);
  expect(ended).toEqual([idle, used]);
  expect(vi.getTimerCount()).toBe(0);
});

it("does not accept a session that ran out since the last check", () => {
  const { sessions, ended } = setup();
  sessions.begin();
  vi.advanceTimersByTime(SESSION_CHECK_MS / 2);
  const session = sessions.begin();
  vi.advanceTimersByTime(SESSION_IDLE_MS - 1);
  expect(sessions.find(`glimmer_a=${session}`, "a")).toBe(session);
  vi.advanceTimersByTime(1);
  expect(ended).not.toContain(session);
  expect(sessions.find(`glimmer_a=${session}`, "a")).toBeNull();
  sessions.endAll();
});

it("ends one session or all of them", () => {
  const { sessions, ended } = setup();
  const [one, two, three] = [sessions.begin(), sessions.begin(), sessions.begin()];
  sessions.end(two);
  expect(ended).toEqual([two]);
  expect(vi.getTimerCount()).toBe(1);
  sessions.endAll();
  expect(ended).toEqual([two, one, three]);
  expect(sessions.find(`glimmer_a=${one}`, "a")).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
  sessions.begin();
  expect(vi.getTimerCount()).toBe(1);
  sessions.endAll();
});

it("ends a session at exactly the limit, not one check later", () => {
  const { sessions, ended } = setup();
  const session = sessions.begin();
  vi.advanceTimersByTime(SESSION_IDLE_MS);
  expect(ended).toEqual([session]);
});
