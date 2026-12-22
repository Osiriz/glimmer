import { describe, expect, it } from "vitest";
import { StartupGate } from "./startupGate";

describe("StartupGate", () => {
  it("shows the window at once on a manual start", () => {
    const gate = new StartupGate();
    expect(gate.onReadyToShow()).toBe(true);
  });

  it("keeps the window hidden while the verdict is pending", () => {
    const gate = new StartupGate();
    gate.beginDeciding();
    expect(gate.onReadyToShow()).toBe(false);
  });

  it("hides the window for good when the settings are complete", () => {
    const gate = new StartupGate();
    gate.beginDeciding();
    expect(gate.settle(true)).toBe("hide");
    expect(gate.onReadyToShow()).toBe(false);
  });

  it("waits for ready-to-show when the settings are incomplete and nothing painted yet", () => {
    const gate = new StartupGate();
    gate.beginDeciding();
    expect(gate.settle(false)).toBe("wait");
    expect(gate.onReadyToShow()).toBe(true);
  });

  it("reveals the window right away when it already painted before an incomplete verdict", () => {
    const gate = new StartupGate();
    gate.beginDeciding();
    gate.onReadyToShow();
    expect(gate.settle(false)).toBe("show");
  });

  it("stops hiding when the verdict never arrives", () => {
    const gate = new StartupGate();
    gate.beginDeciding();
    gate.settle(true);
    gate.giveUp();
    expect(gate.onReadyToShow()).toBe(true);
  });
});
