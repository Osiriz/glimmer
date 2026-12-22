import { describe, expect, it } from "vitest";
import {
  backoffDelayMs,
  jitterDelayMs,
  nextReconnectDelayMs,
  RECONNECT_BASE_DELAY_MS,
  RECONNECT_MAX_DELAY_MS,
} from "./reconnectPolicy";

describe("reconnectPolicy", () => {
  it("grows exponentially and caps at the maximum", () => {
    expect(backoffDelayMs(0)).toBe(RECONNECT_BASE_DELAY_MS);
    expect(backoffDelayMs(1)).toBe(RECONNECT_BASE_DELAY_MS * 2);
    expect(backoffDelayMs(2)).toBe(RECONNECT_BASE_DELAY_MS * 4);
    expect(backoffDelayMs(5)).toBe(RECONNECT_MAX_DELAY_MS);
    expect(backoffDelayMs(10)).toBe(RECONNECT_MAX_DELAY_MS);
  });

  it("clamps negative attempts to 0", () => {
    expect(backoffDelayMs(-3)).toBe(RECONNECT_BASE_DELAY_MS);
  });

  it("applies jitter within the documented bounds", () => {
    expect(jitterDelayMs(1000, () => 0)).toBe(800);
    expect(jitterDelayMs(1000, () => 1)).toBe(1200);
    expect(jitterDelayMs(1000, () => 0.5)).toBe(1000);
  });

  it("keeps the full pipeline within the jittered window and hard cap", () => {
    for (const attempt of [0, 1, 2, 3, 6, 10]) {
      const base = backoffDelayMs(attempt);
      const low = Math.round(base * 0.8);
      const high = Math.min(Math.round(base * 1.2), RECONNECT_MAX_DELAY_MS);
      expect(nextReconnectDelayMs(attempt, () => 0)).toBe(low);
      expect(nextReconnectDelayMs(attempt, () => 1)).toBe(high);
      expect(nextReconnectDelayMs(attempt, () => 1)).toBeLessThanOrEqual(RECONNECT_MAX_DELAY_MS);
    }
  });

  it("base delays are monotonic", () => {
    expect(backoffDelayMs(3)).toBeGreaterThan(backoffDelayMs(2));
    expect(backoffDelayMs(2)).toBeGreaterThan(backoffDelayMs(1));
  });
});
