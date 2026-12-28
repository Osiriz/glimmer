import { describe, expect, it, vi } from "vitest";
import { RESET_REBOOT_MS, runInitSequence } from "./initSequence";
import type { InitLcd, InitSequenceDeps } from "./initSequence";

/** Fake LCD whose session can be killed, like a SerialPort after the panel's
 *  USB re-enumeration: once dead, every command rejects. */
class FakeLcd implements InitLcd {
  readonly capabilities: { dimming: boolean };
  dead = false;
  readonly name: string;
  readonly calls: string[];
  constructor(name: string, calls: string[], dimming = true) {
    this.capabilities = { dimming };
    this.name = name;
    this.calls = calls;
  }
  private send(cmd: string): Promise<void> {
    if (this.dead) return Promise.reject(new Error(`${this.name}: port closed`));
    this.calls.push(`${this.name}.${cmd}`);
    return Promise.resolve();
  }
  reset(): Promise<void> {
    return this.send("reset");
  }
  screenOn(): Promise<void> {
    return this.send("screenOn");
  }
  setBrightness(level: number): Promise<void> {
    return this.send(`setBrightness(${level})`);
  }
}

function setup(): {
  calls: string[];
  first: FakeLcd;
  second: FakeLcd;
  deps: InitSequenceDeps<FakeLcd>;
} {
  const calls: string[] = [];
  const first = new FakeLcd("first", calls);
  const second = new FakeLcd("second", calls);
  const deps: InitSequenceDeps<FakeLcd> = {
    closeSession: vi.fn(async () => {
      first.dead = true;
      calls.push("closeSession");
    }),
    reopenSession: vi.fn(async () => {
      calls.push("reopenSession");
      return second;
    }),
    applyOrientation: vi.fn(async () => {
      calls.push("applyOrientation");
    }),
    sleep: vi.fn(async (ms: number) => {
      calls.push(`sleep(${ms})`);
    }),
    log: vi.fn(),
  };
  return { calls, first, second, deps };
}

describe("runInitSequence", () => {
  it("initializes without reset on a fresh connect", async () => {
    const { calls, first, deps } = setup();
    const lcd = await runInitSequence(first, { resetFirst: false, brightness: () => 15 }, deps);

    expect(lcd).toBe(first);
    expect(calls).toEqual([
      "first.screenOn",
      "sleep(150)",
      "first.setBrightness(15)",
      "sleep(150)",
      "applyOrientation",
      "sleep(200)",
      "applyOrientation",
      "sleep(200)",
    ]);
    expect(deps.closeSession).not.toHaveBeenCalled();
    expect(deps.reopenSession).not.toHaveBeenCalled();
  });

  it("closes and reopens the session after a reset before sending init commands", async () => {
    const { calls, first, second, deps } = setup();
    const lcd = await runInitSequence(first, { resetFirst: true, brightness: () => 40 }, deps);

    // Regression (log 2026-12-05): init commands must target the reopened
    // session, never the pre-reset one whose USB link the RESET dropped.
    expect(lcd).toBe(second);
    expect(calls.slice(0, 6)).toEqual([
      "first.reset",
      "closeSession",
      `sleep(${RESET_REBOOT_MS})`,
      "reopenSession",
      "second.screenOn",
      "sleep(150)",
    ]);
    expect(calls).toContain("second.setBrightness(40)");
    expect(calls.filter((c) => c.endsWith(".reset"))).toHaveLength(1);
    expect(calls.some((c) => c.startsWith("first.") && c !== "first.reset")).toBe(false);
    expect(deps.log).toHaveBeenCalled();
  });

  it("sends the brightness that is set when the command goes out, not the one from before the reset", async () => {
    // Bug this catches: a brightness picked while the panel rebooted was shown in the window but never sent.
    const { calls, first, deps } = setup();
    let brightness = 20;
    deps.reopenSession = vi.fn(async () => {
      brightness = 50;
      return new FakeLcd("second", calls);
    });
    await runInitSequence(first, { resetFirst: true, brightness: () => brightness }, deps);
    expect(calls.filter((call) => call.includes("setBrightness"))).toEqual(["second.setBrightness(50)"]);
  });

  it("waits the full reboot time between close and reopen", async () => {
    const { deps, first } = setup();
    await runInitSequence(first, { resetFirst: true, brightness: () => 15 }, deps);
    expect(RESET_REBOOT_MS).toBe(5000);
    expect(deps.sleep).toHaveBeenCalledWith(RESET_REBOOT_MS);
  });

  it("propagates a failed reopen instead of continuing on the dead session", async () => {
    const { first, deps } = setup();
    deps.reopenSession = vi.fn(async () => {
      throw new Error("reopen failed");
    });
    await expect(runInitSequence(first, { resetFirst: true, brightness: () => 15 }, deps)).rejects.toThrow(
      "reopen failed",
    );
    expect(deps.applyOrientation).not.toHaveBeenCalled();
  });

  it("propagates a failing init command so the caller can schedule a retry", async () => {
    const { first, deps } = setup();
    first.dead = true;
    await expect(runInitSequence(first, { resetFirst: false, brightness: () => 15 }, deps)).rejects.toThrow(
      "port closed",
    );
  });
});

describe("runInitSequence, log lines", () => {
  it("tells about the reset and the reopened display with two different lines", async () => {
    const { first, deps } = setup();
    await runInitSequence(first, { resetFirst: true, brightness: () => 15 }, deps);
    const lines = vi.mocked(deps.log).mock.calls.map((call) => call[0]);
    expect(lines).toHaveLength(2);
    expect(lines.every((line) => line !== "")).toBe(true);
    expect(new Set(lines).size).toBe(2);
  });

  it("logs nothing on a fresh connect", async () => {
    const { first, deps } = setup();
    await runInitSequence(first, { resetFirst: false, brightness: () => 15 }, deps);
    expect(deps.log).not.toHaveBeenCalled();
  });
});

describe("runInitSequence with a panel that cannot be dimmed", () => {
  it("lights it up fully, even when the saved brightness is 0", async () => {
    const calls: string[] = [];
    await runInitSequence(
      new FakeLcd("a", calls, false),
      { resetFirst: false, brightness: () => 0 },
      {
        closeSession: vi.fn(),
        reopenSession: vi.fn(),
        applyOrientation: async () => undefined,
        sleep: async () => undefined,
        log: vi.fn(),
      },
    );
    expect(calls).toContain("a.setBrightness(100)");
  });
});
