import { describe, expect, it } from "vitest";
import { WAKE_ATTEMPTS, WAKE_INTERVAL_MS, wakePanel } from "./panelWakeUp";

// A panel that needs some knocks; the clock only counts.
function sleeper(knocksNeeded: number) {
  const seen = { knocks: 0, waited: 0 };
  const steps = {
    knock: async () => {
      seen.knocks++;
      // The device vanishes while its port is open.
      if (seen.knocks === knocksNeeded) throw new Error("gone");
    },
    findAwake: async () => (seen.knocks >= knocksNeeded ? "port" : null),
    sleep: async (ms: number) => void (seen.waited += ms),
  };
  return { seen, steps };
}

describe("wakePanel", () => {
  it("knocks until the panel is there and then gives its firmware time", async () => {
    const { seen, steps } = sleeper(3);
    expect(await wakePanel(steps)).toBe("port");
    expect(seen).toEqual({ knocks: 3, waited: 4 * WAKE_INTERVAL_MS });
  });

  it("gives up on a panel that never wakes up", async () => {
    const { seen, steps } = sleeper(Infinity);
    expect(await wakePanel(steps)).toBeNull();
    expect(seen.knocks).toBe(WAKE_ATTEMPTS);
  });

  it("passes on an error that is not about the sleeping port", async () => {
    const { steps } = sleeper(1);
    const stopped = { ...steps, sleep: async () => Promise.reject(new Error("stopped")) };
    await expect(wakePanel(stopped)).rejects.toThrow("stopped");
  });
});
