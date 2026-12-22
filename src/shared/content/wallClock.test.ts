import { describe, expect, it } from "vitest";
import { isOlderThan, timeLeft, timeSince } from "./wallClock";

const HOUR = 60 * 60_000;

describe("timeLeft", () => {
  it("is the distance to the deadline while the clock runs normally", () => {
    // Planned at 1000 for 3 minutes, asked one minute later.
    expect(timeLeft(1000 + 180_000, 180_000, 1000 + 60_000)).toBe(120_000);
  });

  it("is never longer than the planned wait after the clock was set back", () => {
    expect(timeLeft(1000 + 180_000, 180_000, 1000 - HOUR)).toBe(180_000);
  });

  it("is negative once the deadline has passed, also after the clock jumped ahead", () => {
    expect(timeLeft(1000, 500, 1001)).toBe(-1);
    expect(timeLeft(1000, 500, 1000 + HOUR)).toBe(-HOUR);
  });

  it("is -Infinity without a deadline", () => {
    expect(timeLeft(Number.NEGATIVE_INFINITY, 0, 1000)).toBe(Number.NEGATIVE_INFINITY);
    expect(timeLeft(Number.NEGATIVE_INFINITY, 500, 1000)).toBe(Number.NEGATIVE_INFINITY);
  });
});

describe("timeSince", () => {
  it("is the time passed while the clock runs normally", () => {
    expect(timeSince(1000, 61_000)).toBe(60_000);
    expect(timeSince(1000, 1000)).toBe(0);
  });

  it("counts a moment after now (the clock was set back) as no time passed", () => {
    expect(timeSince(1000, 1000 - HOUR)).toBe(0);
  });

  it("is Infinity for a moment that never was", () => {
    expect(timeSince(Number.NEGATIVE_INFINITY, 1000)).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("isOlderThan", () => {
  it("is false below the age and true from the age on", () => {
    expect(isOlderThan(1000, 500, 1499)).toBe(false);
    expect(isOlderThan(1000, 500, 1500)).toBe(true);
  });

  it("is false for data loaded right now", () => {
    expect(isOlderThan(1000, 500, 1000)).toBe(false);
  });

  it("is true for data loaded after now (the clock was set back): its age is unknown", () => {
    expect(isOlderThan(1000, 500, 999)).toBe(true);
  });
});
