import { expect, it } from "vitest";
import { AttemptLock, FIRST_LOCK_MS, FREE_ATTEMPTS, MAX_LOCK_MS } from "./attemptLock";

let now = 1000;
const wrong = (lock: AttemptLock, times: number): number[] =>
  Array.from({ length: times }, () => lock.failed());

it("lets a few wrong entries pass, then waits twice as long after every further one, up to a limit", () => {
  const lock = new AttemptLock(() => now);
  expect(wrong(lock, FREE_ATTEMPTS - 1).every((wait) => wait === 0)).toBe(true);
  expect(lock.remainingMs).toBe(0);
  expect(wrong(lock, 7)).toEqual([
    FIRST_LOCK_MS,
    2 * FIRST_LOCK_MS,
    4 * FIRST_LOCK_MS,
    8 * FIRST_LOCK_MS,
    16 * FIRST_LOCK_MS,
    MAX_LOCK_MS,
    MAX_LOCK_MS,
  ]);
  expect(lock.remainingMs).toBe(MAX_LOCK_MS);
  now += MAX_LOCK_MS - 1;
  expect(lock.remainingMs).toBe(1);
  now += 5;
  expect(lock.remainingMs).toBe(0);
  // The count goes on after the wait: one more wrong entry is enough for the next one.
  expect(lock.failed()).toBe(MAX_LOCK_MS);
});

it("starts again after a right entry", () => {
  const lock = new AttemptLock(() => now);
  wrong(lock, FREE_ATTEMPTS - 1);
  lock.succeeded();
  expect(wrong(lock, FREE_ATTEMPTS)).toEqual([0, 0, 0, 0, FIRST_LOCK_MS]);
});
