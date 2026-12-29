import { describe, expect, it } from "vitest";
import { HandshakeGate } from "./handshakeGate";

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
