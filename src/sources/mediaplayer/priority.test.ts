import { describe, expect, it } from "vitest";
import { PRIORITY_IDLE, stepPriority } from "./priority";
import type { PriorityInput, PriorityState } from "./priority";

const ready: PriorityInput = { enabled: true, playing: true, ready: true, mode: "openrouter" };
const taken: PriorityState = { handled: true, resume: "openrouter" };

describe("stepPriority", () => {
  it("takes the Media Player over when media starts and remembers what was shown", () => {
    expect(stepPriority(PRIORITY_IDLE, ready)).toEqual({
      state: { handled: true, resume: "openrouter" },
      switchTo: "mediaplayer",
    });
  });

  it("does nothing while the option is off or nothing plays", () => {
    expect(stepPriority(PRIORITY_IDLE, { ...ready, enabled: false })).toEqual({
      state: PRIORITY_IDLE,
      switchTo: null,
    });
    expect(stepPriority(PRIORITY_IDLE, { ...ready, playing: false })).toEqual({
      state: PRIORITY_IDLE,
      switchTo: null,
    });
  });

  it("switches only once per playback: a source picked by hand stays", () => {
    const step = stepPriority(taken, { ...ready, mode: "weather" });
    expect(step.switchTo).toBeNull();
    expect(step.state).toBe(taken);
  });

  it("does not switch while the content must not change, and keeps the wish for later", () => {
    const step = stepPriority(PRIORITY_IDLE, { ...ready, ready: false });
    expect(step).toEqual({ state: PRIORITY_IDLE, switchTo: null });
    expect(stepPriority(step.state, ready).switchTo).toBe("mediaplayer");
  });

  it("restores what was shown when the playback ended", () => {
    expect(stepPriority(taken, { ...ready, playing: false, mode: "mediaplayer" })).toEqual({
      state: PRIORITY_IDLE,
      switchTo: "openrouter",
    });
  });

  it("restores when the option is turned off during the playback", () => {
    expect(stepPriority(taken, { ...ready, enabled: false, mode: "mediaplayer" }).switchTo).toBe(
      "openrouter",
    );
  });

  it("leaves a source that was picked by hand during the playback", () => {
    expect(stepPriority(taken, { ...ready, playing: false, mode: "weather" })).toEqual({
      state: PRIORITY_IDLE,
      switchTo: null,
    });
  });

  it("waits with the restore until the content may change", () => {
    const step = stepPriority(taken, { ...ready, playing: false, mode: "mediaplayer", ready: false });
    expect(step).toEqual({ state: taken, switchTo: null });
    expect(stepPriority(step.state, { ...ready, playing: false, mode: "mediaplayer" }).switchTo).toBe(
      "openrouter",
    );
  });

  it("has nothing to take over or restore when the card is already shown", () => {
    const step = stepPriority(PRIORITY_IDLE, { ...ready, mode: "mediaplayer" });
    expect(step).toEqual({ state: { handled: true, resume: null }, switchTo: null });
    expect(stepPriority(step.state, { ...ready, playing: false, mode: "mediaplayer" })).toEqual({
      state: PRIORITY_IDLE,
      switchTo: null,
    });
  });

  it("takes over again with the next playback", () => {
    const ended = stepPriority(taken, { ...ready, playing: false, mode: "mediaplayer" });
    expect(stepPriority(ended.state, { ...ready, mode: "openrouter" }).switchTo).toBe("mediaplayer");
  });
});

describe("PRIORITY_IDLE", () => {
  it("is the state before anything played: nothing handled, nothing to restore", () => {
    expect(PRIORITY_IDLE).toEqual({ handled: false, resume: null });
  });

  it("lets the first playback take over, which a handled state would not", () => {
    expect(stepPriority(PRIORITY_IDLE, ready).switchTo).toBe("mediaplayer");
  });
});
