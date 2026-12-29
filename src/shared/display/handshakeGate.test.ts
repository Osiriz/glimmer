import { describe, expect, it } from "vitest";
import { HandshakeGate, OTHER_DISPLAY, type GateStore } from "./handshakeGate";

describe("HandshakeGate", () => {
  it("blocks a display that never answered, until the user tries again", () => {
    const gate = new HandshakeGate();
    expect(gate.isBlocked("a")).toBe(false);
    gate.failed("a");
    expect(gate.isBlocked("a")).toBe(true);
    expect(gate.isBlocked("b")).toBe(false);
    gate.allowAgain();
    expect(gate.isBlocked("a")).toBe(false);
  });

  it("never blocks a display after a success, also after trying again", () => {
    const gate = new HandshakeGate();
    gate.failed("a");
    gate.succeeded("a");
    expect(gate.isBlocked("a")).toBe(false);
    expect(gate.hasSucceeded("a")).toBe(true);
    gate.allowAgain();
    gate.failed("a");
    expect(gate.isBlocked("a")).toBe(false);
    expect(gate.hasSucceeded("b")).toBe(false);
  });
});

/**
 * A store in memory.
 * @param text what it holds at the start
 * @returns the store
 */
function memory(text: string | null = null): GateStore {
  let held = text;
  return { load: () => held, save: (next) => void (held = next) };
}

/** A store that cannot be used. */
function fail(): never {
  throw new Error("no storage");
}

describe("HandshakeGate and other displays", () => {
  it("does not try a display without a success by itself while another one was in use", () => {
    const gate = new HandshakeGate();
    expect(gate.mayAutoTry("a")).toBe(true);
    gate.connected(OTHER_DISPLAY);
    expect(gate.otherInUse("a")).toBe(true);
    expect(gate.mayAutoTry("a")).toBe(false);
    expect(gate.mayAutoTry(OTHER_DISPLAY)).toBe(true);
    gate.allowAgain();
    expect(gate.mayAutoTry("a")).toBe(true);
    // The other one is still the one that was in use.
    expect(gate.otherInUse("a")).toBe(true);
    gate.connected(OTHER_DISPLAY);
    expect(gate.mayAutoTry("a")).toBe(false);
  });

  it("tries a display again that had a success, and never a blocked one", () => {
    const gate = new HandshakeGate();
    gate.succeeded("a");
    gate.connected(OTHER_DISPLAY);
    expect(gate.mayAutoTry("a")).toBe(true);
    gate.failed("b");
    expect(gate.mayAutoTry("b")).toBe(false);
  });

  it("keeps its memory in the store", () => {
    const store = memory();
    const first = new HandshakeGate(store);
    first.succeeded("a");
    first.failed("b");
    first.connected(OTHER_DISPLAY);
    const second = new HandshakeGate(store);
    expect(second.hasSucceeded("a")).toBe(true);
    expect(second.isBlocked("b")).toBe(true);
    expect(second.mayAutoTry("c")).toBe(false);
    second.allowAgain();
    expect(new HandshakeGate(store).mayAutoTry("c")).toBe(true);
  });

  it.each(["no JSON", "1", JSON.stringify({ successes: ["a"], blocked: ["a"], last: 1, lifted: false })])(
    "takes a broken value as empty: %s",
    (text) => {
      const gate = new HandshakeGate(memory(text));
      expect(gate.hasSucceeded("a")).toBe(false);
      expect(gate.isBlocked("a")).toBe(false);
    },
  );

  it("works without a store that can be used", () => {
    const gate = new HandshakeGate({ load: fail, save: fail });
    gate.failed("a");
    expect(gate.isBlocked("a")).toBe(true);
  });
});
