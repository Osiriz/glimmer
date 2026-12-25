import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FIRST_LOCK_MS, FREE_ATTEMPTS } from "./attemptLock";
import { CODE_VALID_MS, SetupCode } from "./setupCode";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/**
 * Make a setup code.
 * @param random where its digits come from
 * @returns a setup code whose announcements and locks are recorded
 */
function setup(random = randomBytes) {
  const announced: (string | null)[] = [];
  const locks: number[] = [];
  const code = new SetupCode({
    now: () => performance.now(),
    randomBytes: random,
    announce: (text) => announced.push(text),
    onLocked: (waitMs) => locks.push(waitMs),
  });
  return { code, announced, locks, shown: () => announced.at(-1) as string };
}

/**
 * A wrong code.
 * @param code the right one
 * @returns six digits that are not the given ones
 */
const other = (code: string): string => (code === "000000" ? "000001" : "000000");

describe("the setup code", () => {
  it("is shown when somebody asks for it, and is the same for the next one who asks", () => {
    const { code, announced } = setup();
    expect(code.show()).toBe(CODE_VALID_MS);
    expect(announced).toEqual([expect.stringMatching(/^[0-9]{6}$/)]);
    vi.advanceTimersByTime(60_000);
    expect(code.show()).toBe(CODE_VALID_MS - 60_000);
    expect(announced).toHaveLength(1);
  });

  it("has six digits even for a small number", () => {
    const { code, shown } = setup((size) => Buffer.alloc(size, 0));
    code.show();
    expect(shown()).toBe("000000");
  });

  it("gives a ticket once and leaves the display", () => {
    const { code, announced, shown } = setup();
    code.show();
    const digits = shown();
    const result = code.enter(digits);
    expect(result).toEqual({ kind: "ticket", ticket: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(announced).toEqual([digits, null]);
    expect(code.enter(digits)).toEqual({ kind: "expired" });
    const ticket = result.kind === "ticket" ? result.ticket : "";
    expect(code.accepts(ticket)).toBe(true);
    expect(code.accepts("")).toBe(false);
    vi.advanceTimersByTime(CODE_VALID_MS);
    expect(code.accepts(ticket)).toBe(false);
  });

  it("counts for ten minutes and leaves the display then", () => {
    const { code, announced, shown } = setup();
    expect(code.enter("123456")).toEqual({ kind: "expired" });
    code.show();
    const digits = shown();
    vi.advanceTimersByTime(CODE_VALID_MS);
    expect(announced).toEqual([digits, null]);
    expect(code.enter(digits)).toEqual({ kind: "expired" });
  });

  it("does not count any more even when the timer is late", () => {
    let now = 0;
    const announced: (string | null)[] = [];
    const code = new SetupCode({
      now: () => now,
      randomBytes,
      announce: (text) => announced.push(text),
      onLocked: () => undefined,
    });
    code.show();
    now = CODE_VALID_MS;
    expect(code.enter(announced[0] as string)).toEqual({ kind: "expired" });
    expect(code.show()).toBe(CODE_VALID_MS);
    expect(announced).toHaveLength(2);
    // The timer of the first code is gone: it must not take the second one away early.
    expect(vi.getTimerCount()).toBe(1);
    code.end();
  });

  it("is replaced after too many wrong entries, and a new one has to wait", () => {
    const { code, announced, locks, shown } = setup();
    code.show();
    const digits = shown();
    for (let i = 1; i < FREE_ATTEMPTS; i++) expect(code.enter(other(digits))).toEqual({ kind: "wrong" });
    expect(code.enter(other(digits))).toEqual({ kind: "locked", retryMs: FIRST_LOCK_MS });
    expect(locks).toEqual([FIRST_LOCK_MS]);
    expect(announced).toEqual([digits, null]);
    expect(code.show()).toBeNull();
    expect(code.enter(digits)).toEqual({ kind: "locked", retryMs: FIRST_LOCK_MS });
    expect(code.lockedMs).toBe(FIRST_LOCK_MS);
    vi.advanceTimersByTime(FIRST_LOCK_MS);
    expect(code.show()).toBe(CODE_VALID_MS);
    // One more wrong entry is enough for the next, longer wait.
    expect(code.enter(other(shown()))).toEqual({ kind: "locked", retryMs: 2 * FIRST_LOCK_MS });
    vi.advanceTimersByTime(2 * FIRST_LOCK_MS);
    code.show();
    expect(code.enter(shown()).kind).toBe("ticket");
    code.show();
    expect(code.enter(other(shown()))).toEqual({ kind: "wrong" });
  });

  it("counts nothing any more after the end of the setup", () => {
    const { code, announced, shown } = setup();
    code.show();
    const result = code.enter(shown());
    code.show();
    code.end();
    expect(announced.at(-1)).toBeNull();
    expect(result.kind === "ticket" && code.accepts(result.ticket)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    const count = announced.length;
    code.end();
    expect(announced).toHaveLength(count);
  });
});
