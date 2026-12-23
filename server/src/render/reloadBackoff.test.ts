import { expect, it } from "vitest";
import { FIRST_RELOAD_WAIT_MS, LONGEST_RELOAD_WAIT_MS, ReloadBackoff } from "./reloadBackoff";

it("reloads at once, waits longer and longer while the page keeps crashing, and starts over once it lived", () => {
  let now = 0;
  const backoff = new ReloadBackoff(5000, () => now);
  expect(backoff.crashed()).toBe(0);
  now += 4999;
  expect(backoff.crashed()).toBe(FIRST_RELOAD_WAIT_MS);
  now += FIRST_RELOAD_WAIT_MS;
  expect(backoff.failed()).toBe(2 * FIRST_RELOAD_WAIT_MS);
  for (let i = 0; i < 10; i++) backoff.failed();
  expect(backoff.failed()).toBe(LONGEST_RELOAD_WAIT_MS);
  now += LONGEST_RELOAD_WAIT_MS + 5000;
  expect(backoff.crashed()).toBe(0);
  expect(backoff.failed()).toBe(FIRST_RELOAD_WAIT_MS);
});

it("counts the life of a page from its delayed reload, not from the crash before it", () => {
  let now = 0;
  const backoff = new ReloadBackoff(5000, () => now);
  expect(backoff.failed()).toBe(FIRST_RELOAD_WAIT_MS);
  now += FIRST_RELOAD_WAIT_MS + 4999;
  expect(backoff.crashed()).toBe(2 * FIRST_RELOAD_WAIT_MS);
});
