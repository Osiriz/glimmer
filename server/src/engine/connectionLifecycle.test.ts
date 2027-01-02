import { describe, expect, it, vi } from "vitest";
import { ConnectionFacts } from "../../../src/shared/diagnostics/connectionFacts";
import { Orientation, type PanelDriver } from "../../../src/shared/display/panelDriver";
import { createSerialDriver, type SerialPanel } from "../../../src/shared/display/panelDrivers";
import { Cmd, LcdCommRevA } from "../../../src/shared/display/drivers/lcdRevA";
import { FakePort } from "../../../src/testContracts/fakePort";
import {
  FatalSerialError,
  NoAnswerError,
  UnrecognisedDisplayError,
  UnsupportedDisplayError,
} from "../../../src/shared/display/serialErrors";
import {
  DeviceMissingError,
  NoPermissionError,
  NotASerialPortError,
  PortLockedError,
} from "../display/serialErrorMap";
import { ConnectionLifecycle, stateOfError } from "./connectionLifecycle";
import type { DisplayLink, DisplayState, LifecycleDeps } from "./connectionLifecycle";

const OFF = [0, 0, 0] as const;

/** A transport that records the commands it carries. */
class FakeLink implements DisplayLink {
  readonly commands: number[] = [];
  readonly close = vi.fn(async () => undefined);
  /** The display behind it: a 3.5" Rev A panel, unless a test says otherwise. */
  panel: SerialPanel = { protocol: "revA" };
  failWrites = false;
  onLost: (error: FatalSerialError) => void = () => undefined;

  /** A command that waits for `release()` before it goes out. */
  holdCommand: number | null = null;
  held = false;
  /** The held command fails once it is released. */
  failHeld = false;
  release: () => void = () => undefined;

  createDriver(): PanelDriver {
    return createSerialDriver(this.panel, this);
  }

  async write(data: Uint8Array): Promise<void> {
    if (this.failWrites) throw new FatalSerialError(new Error("EIO"));
    if (data.length === 6 && data[5] === this.holdCommand) {
      this.held = true;
      await new Promise<void>((resolve) => (this.release = resolve));
      if (this.failHeld) throw new FatalSerialError(new Error("EIO"));
    }
    if (data.length === 6 || data.length === 16) this.commands.push(data[5]!);
  }

  readonly drain = vi.fn(async (): Promise<void> => undefined);
}

type Outcome = FakeLink | Error;

/** Deps that differ; `undefined` takes a dep away (the default applies). */
type Overrides = { [K in keyof LifecycleDeps]?: LifecycleDeps[K] | undefined };

/**
 * A lifecycle over scripted transports: each open takes the next outcome (the last one repeats).
 * @param outcomes the links or errors the opens produce
 * @param overrides deps that differ
 * @returns the lifecycle, its deps and the states it went through
 */
function setup(outcomes: Outcome[], overrides: Overrides = {}) {
  const states: DisplayState[] = [];
  const opened: FakeLink[] = [];
  let next = 0;
  const base: LifecycleDeps = {
    openLink: vi.fn(async (onLost: (error: FatalSerialError) => void) => {
      const outcome = outcomes[Math.min(next++, outcomes.length - 1)]!;
      if (outcome instanceof Error) throw outcome;
      outcome.onLost = onLost;
      opened.push(outcome);
      return outcome;
    }),
    settings: () => ({ brightness: 15, orientation: Orientation.LANDSCAPE, ledColor: OFF }),
    resetOnStartup: true,
    watchReset: vi.fn(async () => true),
    onConnected: vi.fn(),
    onDisconnected: vi.fn(async () => undefined),
    onState: (state) => states.push(state),
    log: { info: vi.fn(), notice: vi.fn(), warn: vi.fn(), debug: vi.fn() },
    // Yields to the timers once per wait, so a retry loop cannot starve the test.
    sleep: () => new Promise((resolve) => setTimeout(resolve, 0)),
    random: () => 0.5,
  };
  // The lifecycle reads an absent dep and an undefined one alike.
  const deps = { ...base, ...overrides } as LifecycleDeps;
  return { lifecycle: new ConnectionLifecycle(deps), deps, states, opened };
}

/**
 * A wait that never ends.
 * @returns a promise that never settles
 */
const forever = (): Promise<void> => new Promise(() => undefined);

const INIT = [Cmd.SCREEN_ON, Cmd.SET_BRIGHTNESS, Cmd.SET_ORIENTATION, Cmd.SET_ORIENTATION];

/**
 * Wait until a condition holds (the lifecycle runs on its own).
 * @param condition what to wait for
 */
async function until(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 2000 && !condition(); i++) await new Promise((resolve) => setTimeout(resolve, 1));
  expect(condition()).toBe(true);
}

/**
 * The text arguments of the calls of a log function.
 * @param log the mock
 * @returns the messages
 */
function logged(log: (message: string) => void): string[] {
  return vi.mocked(log).mock.calls.map(([message]) => message);
}

/**
 * Bring a lifecycle to the end of its init, with a new brightness that it has not sent yet.
 * @param links the links the opens produce
 * @returns the lifecycle, its first link and a way to change the settings
 */
async function changedDuringInit(...links: [FakeLink, ...FakeLink[]]) {
  let settings = { brightness: 15, orientation: Orientation.PORTRAIT as Orientation, ledColor: OFF };
  const [link] = links;
  link.holdCommand = Cmd.SCREEN_ON;
  const { lifecycle, deps } = setup(links, { resetOnStartup: false, settings: () => settings });
  lifecycle.start();
  await until(() => link.held);
  settings = { ...settings, brightness: 40 };
  link.held = false;
  link.holdCommand = null;
  link.release();
  await until(() => link.commands.length === INIT.length);
  const turn = (): void => {
    settings = { ...settings, orientation: Orientation.LANDSCAPE };
  };
  return { lifecycle, deps, link, turn };
}

// A revision B panel that only knows on and off.
function switchOnly(): { readonly link: DisplayLink; readonly port: FakePort } {
  const port = new FakePort((data) =>
    data[0] === 0xca ? Uint8Array.of(0xca, 0x48, 0x45, 0x4c, 0x4c, 0x4f, 0x0a, 0x01, 0, 0xca) : null,
  );
  const link = {
    createDriver: () => createSerialDriver({ protocol: "revB" }, port),
    close: async () => undefined,
  };
  return { link, port };
}
// The values of the brightness commands (0 is on, 1 is off).
const backlight = (port: FakePort): number[] =>
  port.writes.filter((data) => data[0] === 0xce).map((data) => data[1]!);

describe("a panel that can do less", () => {
  it("gets no reset, and stays lit whatever the brightness is, until the server stops", async () => {
    const { link, port } = switchOnly();
    let brightness = 0;
    const openLink = vi.fn(async () => link);
    const { lifecycle, deps } = setup([], {
      openLink,
      settings: () => ({ brightness, orientation: Orientation.PORTRAIT, ledColor: OFF }),
    });
    lifecycle.start();
    await until(() => lifecycle.current === "connected");
    expect(openLink).toHaveBeenCalledTimes(1);
    expect(deps.watchReset).not.toHaveBeenCalled();
    brightness = 1;
    await lifecycle.setBrightness(0);
    expect(new Set(backlight(port))).toEqual(new Set([0]));
    await lifecycle.stop();
    expect(backlight(port).at(-1)).toBe(1);
  });
});

describe("opening that takes a while", () => {
  it("is interrupted by a stop", async () => {
    const sleep = vi.fn(forever);
    const { lifecycle, deps } = setup([], {
      openLink: async (_onLost, wait) => {
        await wait(15_000);
        throw new Error("not reached");
      },
      sleep,
    });
    lifecycle.start();
    await until(() => sleep.mock.calls.length === 1);
    await lifecycle.stop();
    expect(lifecycle.current).toBe("stopped");
    expect(deps.onConnected).not.toHaveBeenCalled();
    expect(deps.log.warn).not.toHaveBeenCalled();
  });
});

describe("before and after the connection", () => {
  it("starts out connecting, and ignores a loss, a brightness or a reconfigure while nothing is up", async () => {
    const { lifecycle, deps } = setup([new FakeLink()]);
    expect(lifecycle.current).toBe("connecting");
    expect(() => lifecycle.lost(new FatalSerialError(new Error("EIO")))).not.toThrow();
    await lifecycle.setBrightness(40);
    expect(lifecycle.reconfigure()).toBe(false);
    expect(deps.openLink).not.toHaveBeenCalled();
    await lifecycle.stop();
    expect(lifecycle.reconfigure()).toBe(false);
  });

  it("sends a new brightness while connected, and not while the panel is not responding", async () => {
    const ok = setup([new FakeLink()], { resetOnStartup: false });
    ok.lifecycle.start();
    await until(() => ok.lifecycle.current === "connected");
    await ok.lifecycle.setBrightness(40);
    expect(ok.opened[0]!.commands.at(-1)).toBe(Cmd.SET_BRIGHTNESS);
    expect(ok.opened[0]!.commands).toHaveLength(INIT.length + 1);
    await ok.lifecycle.stop();

    const silent = setup([new FakeLink(), new FakeLink()], { watchReset: async () => false });
    silent.lifecycle.start();
    await until(() => silent.lifecycle.current === "notResponding");
    const sent = silent.opened[1]!.commands.length;
    await silent.lifecycle.setBrightness(40);
    expect(silent.opened[1]!.commands).toHaveLength(sent);
    await silent.lifecycle.stop();
  });

  it.each([
    { change: { orientation: Orientation.LANDSCAPE }, command: Cmd.SET_ORIENTATION, width: 480 },
    { change: { brightness: 40 }, command: Cmd.SET_BRIGHTNESS, width: 320 },
  ])("sends what changed during the init: $change", async ({ change, command, width }) => {
    let settings = { brightness: 15, orientation: Orientation.PORTRAIT as Orientation, ledColor: OFF };
    const level = vi.spyOn(LcdCommRevA.prototype, "setBrightness");
    const link = new FakeLink();
    link.holdCommand = Cmd.SET_BRIGHTNESS;
    const { lifecycle, deps } = setup([link], { resetOnStartup: false, settings: () => settings });
    lifecycle.start();
    await until(() => link.held);
    settings = { ...settings, ...change };
    link.holdCommand = null;
    link.release();
    await until(() => lifecycle.current === "connected");
    expect(link.commands.slice(0, INIT.length)).toEqual(INIT);
    expect(link.commands.slice(INIT.length)).toEqual([command]);
    expect(level).toHaveBeenLastCalledWith(settings.brightness);
    level.mockRestore();
    expect(vi.mocked(deps.onConnected).mock.calls[0]![1]).toMatchObject({ width });
    await lifecycle.stop();
  });

  it("stops, and turns the screen off, while a change after the init is being sent", async () => {
    const { lifecycle, deps, link } = await changedDuringInit(new FakeLink());
    link.holdCommand = Cmd.SET_BRIGHTNESS;
    await until(() => link.held);
    let stopped = false;
    void lifecycle.stop().then(() => (stopped = true));
    link.holdCommand = null;
    link.release();
    await until(() => stopped);
    expect(lifecycle.current).toBe("stopped");
    expect(link.commands.at(-1)).toBe(Cmd.SCREEN_OFF);
    expect(deps.onConnected).not.toHaveBeenCalled();
  });

  it("sends a second change that arrives while the first one goes out, and only what changed", async () => {
    const { lifecycle, deps, link, turn } = await changedDuringInit(new FakeLink());
    link.holdCommand = Cmd.SET_BRIGHTNESS;
    await until(() => link.held);
    turn();
    link.holdCommand = null;
    link.release();
    await until(() => lifecycle.current === "connected");
    expect(link.commands.slice(INIT.length)).toEqual([Cmd.SET_BRIGHTNESS, Cmd.SET_ORIENTATION]);
    expect(deps.onConnected).toHaveBeenCalledWith(expect.anything(), { width: 480, height: 320 });
    await lifecycle.stop();
  });

  it("connects again when a change after the init cannot be sent", async () => {
    const { lifecycle, deps, link } = await changedDuringInit(new FakeLink(), new FakeLink());
    link.failWrites = true;
    await until(() => lifecycle.current === "connected");
    expect(link.close).toHaveBeenCalledTimes(1);
    expect(deps.onConnected).toHaveBeenCalledTimes(1);
    await lifecycle.stop();
  });

  it("drains the writes of the link (every command is its own transfer)", async () => {
    const link = new FakeLink();
    const { lifecycle } = setup([link], { resetOnStartup: false });
    lifecycle.start();
    await until(() => lifecycle.current === "connected");
    expect(link.drain).toHaveBeenCalled();
    await lifecycle.stop();
  });

  it("stops once when asked twice at the same time", async () => {
    const link = new FakeLink();
    const { lifecycle, deps } = setup([link], { resetOnStartup: false });
    lifecycle.start();
    await until(() => lifecycle.current === "connected");
    const finish = vi.fn(async () => undefined);
    await Promise.all([lifecycle.stop(finish), lifecycle.stop(finish)]);
    expect(finish).toHaveBeenCalledTimes(1);
    expect(link.commands.filter((command) => command === Cmd.SCREEN_OFF)).toHaveLength(1);
    expect(deps.onDisconnected).toHaveBeenCalledTimes(1);
    expect(link.close).toHaveBeenCalledTimes(1);
  });
});

describe("reconfiguring", () => {
  it("connects again at once, without a reset and without a warning", async () => {
    const links = [new FakeLink(), new FakeLink(), new FakeLink()];
    const { lifecycle, deps, states } = setup(links, { resetOnStartup: false });
    lifecycle.start();
    await until(() => lifecycle.current === "connected");
    expect(lifecycle.reconfigure()).toBe(true);
    await until(() => vi.mocked(deps.onConnected).mock.calls.length === 2);
    expect(deps.onDisconnected).toHaveBeenCalledTimes(1);
    expect(links[0]!.close).toHaveBeenCalled();
    expect(links[1]!.commands).toEqual(INIT);
    expect(deps.log.warn).not.toHaveBeenCalled();
    expect(logged(deps.log.info).every((message) => message.length > 0)).toBe(true);
    expect(states).toEqual(["connected", "connecting", "connected"]);
    await lifecycle.stop();
  });
});

describe("a display that did not identify itself", () => {
  it("is not reported as retried", async () => {
    const { lifecycle, deps } = setup([new UnrecognisedDisplayError()], { sleep: forever });
    lifecycle.start();
    await until(() => lifecycle.current === "unrecognised");
    expect(logged(deps.log.warn)).toHaveLength(1);
    expect(logged(deps.log.warn)[0]).not.toContain("retrying");
    await lifecycle.stop();
  });
});

describe("another display model", () => {
  it("connects again when it was picked while the display was being connected", async () => {
    const links = [new FakeLink(), new FakeLink()];
    links[0]!.holdCommand = Cmd.SET_BRIGHTNESS;
    const { lifecycle, deps } = setup(links, { resetOnStartup: false });
    lifecycle.start();
    await until(() => links[0]!.held);
    lifecycle.changeModel();
    links[0]!.release();
    await until(() => vi.mocked(deps.onConnected).mock.calls.length === 2);
    expect(links[0]!.close).toHaveBeenCalled();
    expect(deps.log.warn).not.toHaveBeenCalled();
    await lifecycle.stop();
    expect(deps.openLink).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["at the first try", false],
    ["after a failed try", true],
  ])("goes on connecting when it was picked during the wait after a reset, %s", async (_name, failsFirst) => {
    // Bug this catches: only a stop may break off that wait. Broken off by the new model, the server would give up.
    let obeyed!: (value: boolean) => void;
    const check = new Promise<boolean>((resolve) => (obeyed = resolve));
    const missing = new DeviceMissingError(new Error("gone"));
    const links = [new FakeLink(), new FakeLink()] as const;
    const { lifecycle, deps, opened } = setup(failsFirst ? [missing, ...links] : [...links], {
      watchReset: vi.fn(() => check),
    });
    lifecycle.start();
    // The init is over once the second link took its last command; then only the check of the reset is left.
    await until(() => opened[1]?.commands.length === INIT.length);
    await new Promise((resolve) => setTimeout(resolve, 0));
    lifecycle.changeModel();
    obeyed(true);
    await until(() => vi.mocked(deps.onConnected).mock.calls.length === 2);
    await lifecycle.stop();
  });

  it("tries it at once instead of waiting for the next retry", async () => {
    let fail = true;
    const link = new FakeLink();
    const { lifecycle, deps } = setup([], {
      resetOnStartup: false,
      sleep: (ms) => (ms > 300 ? new Promise(() => undefined) : Promise.resolve()),
      openLink: vi.fn(async () => {
        if (fail) throw new FatalSerialError(new Error("The display did not answer to HELLO."));
        return link;
      }),
    });
    lifecycle.start();
    await until(() => vi.mocked(deps.openLink).mock.calls.length === 1 && lifecycle.current !== "connecting");
    fail = false;
    await new Promise((resolve) => setTimeout(resolve));
    lifecycle.changeModel();
    await until(() => lifecycle.current === "connected");
  });
});

describe("connecting", () => {
  it("resets at start, waits for the panel, reopens and runs the init sequence on the new link", async () => {
    const first = new FakeLink();
    const second = new FakeLink();
    const { lifecycle, deps, states } = setup([first, second]);
    lifecycle.start();
    lifecycle.start();
    await until(() => lifecycle.current === "connected");
    expect(first.commands).toEqual([Cmd.RESET]);
    expect(first.close).toHaveBeenCalled();
    expect(second.commands).toEqual(INIT);
    expect(deps.watchReset).toHaveBeenCalledTimes(1);
    expect(deps.onConnected).toHaveBeenCalledWith(expect.anything(), { width: 480, height: 320 });
    expect(states).toEqual(["connected"]);
    await lifecycle.stop();
  });

  it("does not reset at start when RESET_ON_STARTUP is off", async () => {
    const link = new FakeLink();
    const { lifecycle, deps } = setup([link], { resetOnStartup: false });
    lifecycle.start();
    await until(() => lifecycle.current === "connected");
    expect(link.commands).toEqual(INIT);
    expect(deps.watchReset).not.toHaveBeenCalled();
    await lifecycle.stop();
  });

  it("reports a panel that ignored the reset, and keeps running", async () => {
    const { lifecycle, deps } = setup([new FakeLink(), new FakeLink()], { watchReset: async () => false });
    lifecycle.start();
    await until(() => lifecycle.current === "notResponding");
    expect(deps.onConnected).toHaveBeenCalledTimes(1);
    expect(deps.log.warn).toHaveBeenCalledTimes(1);
    expect(logged(deps.log.warn)[0]!.length).toBeGreaterThan(0);
    await lifecycle.stop();
  });

  it("trusts the reset where there is no bus to watch (the simulated display)", async () => {
    const { lifecycle } = setup([new FakeLink(), new FakeLink()], { watchReset: undefined });
    lifecycle.start();
    await until(() => lifecycle.current === "connected");
    await lifecycle.stop();
  });

  it("waits for a missing device, logs that once, and resets when it appears", async () => {
    const missing = new DeviceMissingError(new Error("No such device or address"));
    const link = new FakeLink();
    const { lifecycle, deps, states } = setup([missing, missing, missing, link, new FakeLink()]);
    lifecycle.start();
    await until(() => lifecycle.current === "connected");
    expect(states).toEqual(["missing", "connected"]);
    expect(deps.log.warn).toHaveBeenCalledTimes(1);
    expect(logged(deps.log.warn)[0]).toContain("No such device");
    expect(link.commands).toEqual([Cmd.RESET]);
    // The reset is announced, and the debug log carries the steps of the init sequence.
    expect(logged(deps.log.info).some((message) => message.length > 0)).toBe(true);
    expect(deps.log.debug).toHaveBeenCalled();
    await lifecycle.stop();
  });

  it("resets only once while the init after the reset keeps failing", async () => {
    const failing = new FakeLink();
    failing.failWrites = true;
    const third = new FakeLink();
    // The first link takes the reset, the second fails its init, the third must get no second reset.
    const first = new FakeLink();
    const { lifecycle } = setup([first, failing, third]);
    lifecycle.start();
    await until(() => lifecycle.current === "connected");
    expect(first.commands).toEqual([Cmd.RESET]);
    expect(third.commands).toEqual(INIT);
    await lifecycle.stop();
  });

  it.each([
    [new PortLockedError(new Error("Cannot lock port")), "locked"],
    [new NotASerialPortError(new Error("Inappropriate ioctl")), "notASerialPort"],
    [new Error("strange"), "error"],
  ] as const)("names the reason of a failed open (%s)", async (error, state) => {
    const { lifecycle } = setup([error]);
    lifecycle.start();
    await until(() => lifecycle.current === state);
    await lifecycle.stop();
    expect(lifecycle.current).toBe("stopped");
  });

  it("names an odd failure that is no error object", async () => {
    const { lifecycle, deps } = setup([], {
      openLink: async () => {
        throw "odd";
      },
    });
    lifecycle.start();
    await until(() => lifecycle.current === "error");
    expect(vi.mocked(deps.log.warn).mock.calls[0]![0]).toContain("odd");
    await lifecycle.stop();
  });

  it("retries a reopen while the panel re-enumerates, and gives up after a while", async () => {
    const missing = new DeviceMissingError(new Error("No such file or directory"));
    const ok = setup([new FakeLink(), missing, missing, new FakeLink()]);
    ok.lifecycle.start();
    await until(() => ok.lifecycle.current === "connected");
    await ok.lifecycle.stop();

    const gone = setup([new FakeLink(), missing]);
    gone.lifecycle.start();
    await until(() => gone.lifecycle.current === "missing");
    expect(vi.mocked(gone.deps.openLink).mock.calls.length).toBeGreaterThanOrEqual(11);
    await gone.lifecycle.stop();

    // Exactly ten tries of the reopen (the first open of the connection not counted) before it gives up.
    let blocked = false;
    const counted = setup([new FakeLink(), missing], {
      onState: () => (blocked = true),
      sleep: (ms) => (blocked && ms !== 500 ? new Promise<void>(() => undefined) : Promise.resolve()),
    });
    counted.lifecycle.start();
    await until(() => blocked);
    expect(vi.mocked(counted.deps.openLink).mock.calls).toHaveLength(11);
    await counted.lifecycle.stop();
  });

  it("does not retry a reopen that fails for another reason", async () => {
    const { lifecycle } = setup([new FakeLink(), new PortLockedError(new Error("lock"))]);
    lifecycle.start();
    await until(() => lifecycle.current === "locked");
    await lifecycle.stop();
  });
});

describe("losing the connection", () => {
  it("closes the link, tells the engine and comes back with one reset", async () => {
    const links = [new FakeLink(), new FakeLink(), new FakeLink(), new FakeLink()];
    const { lifecycle, deps, states } = setup(links, { resetOnStartup: false });
    lifecycle.start();
    await until(() => lifecycle.current === "connected");
    lifecycle.lost(new FatalSerialError(new Error("EIO")));
    await until(() => vi.mocked(deps.onConnected).mock.calls.length === 2);
    expect(deps.onDisconnected).toHaveBeenCalledTimes(1);
    expect(links[0]!.close).toHaveBeenCalled();
    expect(links[1]!.commands).toEqual([Cmd.RESET]);
    expect(links[2]!.commands).toEqual(INIT);
    expect(states).toEqual(["connected", "connecting", "connected"]);
    // The loss is warned about once, with its reason, and the reset is announced.
    expect(deps.log.warn).toHaveBeenCalledTimes(1);
    expect(logged(deps.log.warn)[0]).toContain("EIO");
    expect(logged(deps.log.info).every((message) => message.length > 0)).toBe(true);
    expect(logged(deps.log.info)).toHaveLength(2);
    expect(deps.log.notice).toHaveBeenCalledTimes(1);
    await lifecycle.stop();
  });

  it("notices a loss the link reports on its own, also one reported during the init", async () => {
    const early = new FakeLink();
    const { lifecycle, deps } = setup([early, new FakeLink()], {
      resetOnStartup: false,
      settings: () => {
        early.onLost(new FatalSerialError(new Error("closed")));
        early.onLost(new FatalSerialError(new Error("closed again")));
        return { brightness: 15, orientation: Orientation.PORTRAIT, ledColor: OFF };
      },
    });
    lifecycle.start();
    await until(() => vi.mocked(deps.onDisconnected).mock.calls.length >= 1);
    await until(() => vi.mocked(deps.onConnected).mock.calls.length >= 2);
    await lifecycle.stop();
  });

  it("notices a loss the link reports on its own while it runs", async () => {
    const link = new FakeLink();
    const { lifecycle, deps } = setup([link, new FakeLink()], { resetOnStartup: false });
    lifecycle.start();
    await until(() => lifecycle.current === "connected");
    link.onLost(new FatalSerialError(new Error("EIO")));
    await until(() => vi.mocked(deps.onConnected).mock.calls.length === 2);
    expect(deps.onDisconnected).toHaveBeenCalledTimes(1);
    await lifecycle.stop();
  });

  it("lets the running transfer finish before it closes the link for new settings", async () => {
    const links = [new FakeLink(), new FakeLink()];
    const { lifecycle, deps } = setup(links, { resetOnStartup: false });
    let finish: () => void = vi.fn();
    vi.mocked(deps.onDisconnected).mockReturnValueOnce(new Promise<void>((resolve) => (finish = resolve)));
    lifecycle.start();
    await until(() => lifecycle.current === "connected");
    lifecycle.reconfigure();
    await until(() => vi.mocked(deps.onDisconnected).mock.calls.length === 1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(links[0]!.close).not.toHaveBeenCalled();
    finish();
    await until(() => vi.mocked(deps.onConnected).mock.calls.length === 2);
    await lifecycle.stop();
  });

  it("can be stopped while it waits for the running transfer", async () => {
    const link = new FakeLink();
    const { lifecycle, deps } = setup([link], { resetOnStartup: false });
    vi.mocked(deps.onDisconnected).mockReturnValueOnce(forever());
    lifecycle.start();
    await until(() => lifecycle.current === "connected");
    lifecycle.reconfigure();
    await until(() => vi.mocked(deps.onDisconnected).mock.calls.length === 1);
    await lifecycle.stop();
    expect(link.close).toHaveBeenCalledTimes(1);
    expect(deps.openLink).toHaveBeenCalledTimes(1);
  });

  it("says that a panel does not answer, with the cause in the log, and tries again", async () => {
    const { lifecycle, deps } = setup([new NoAnswerError(), new FakeLink()], { resetOnStartup: false });
    const seen = vi.fn();
    lifecycle.start();
    await until(() => (seen(lifecycle.current), lifecycle.current === "connected"));
    expect(seen).toHaveBeenCalledWith("notResponding");
    expect(logged(deps.log.warn)[0]).toContain("HELLO");
    await lifecycle.stop();
  });

  it("turns a failing init into a retry", async () => {
    const failing = new FakeLink();
    failing.failWrites = true;
    const { lifecycle } = setup([failing, new FakeLink()], { resetOnStartup: false });
    lifecycle.start();
    await until(() => lifecycle.current === "connected");
    await lifecycle.stop();
  });
});

describe("stopping", () => {
  it("lets the transfer finish, turns the screen off and closes the port", async () => {
    const link = new FakeLink();
    const { lifecycle, deps } = setup([link], { resetOnStartup: false });
    lifecycle.start();
    await until(() => lifecycle.current === "connected");
    const finish = vi.fn(async () => {
      expect(link.commands).not.toContain(Cmd.SCREEN_OFF);
    });
    await lifecycle.stop(finish);
    expect(finish).toHaveBeenCalledTimes(1);
    expect(link.commands.at(-1)).toBe(Cmd.SCREEN_OFF);
    expect(link.close).toHaveBeenCalled();
    expect(deps.onDisconnected).toHaveBeenCalledTimes(1);
    expect(lifecycle.current).toBe("stopped");
    await lifecycle.stop();
    expect(link.close).toHaveBeenCalledTimes(1);
    // "connected" and "screen turned off", both said in words.
    expect(logged(deps.log.info)).toHaveLength(2);
    expect(logged(deps.log.info).every((message) => message.length > 0)).toBe(true);
  });

  it("logs a screen that could not be turned off and still closes", async () => {
    const link = new FakeLink();
    const { lifecycle, deps } = setup([link], { resetOnStartup: false });
    lifecycle.start();
    await until(() => lifecycle.current === "connected");
    link.failWrites = true;
    await lifecycle.stop();
    expect(deps.log.warn).toHaveBeenCalledTimes(1);
    expect(logged(deps.log.warn)[0]).toContain("EIO");
    expect(link.close).toHaveBeenCalled();
  });

  it("stops at once while it waits to retry, and during the wait after a reset", async () => {
    const waiting = setup([new DeviceMissingError(new Error("gone"))], { sleep: forever });
    waiting.lifecycle.start();
    await until(() => waiting.lifecycle.current === "missing");
    await waiting.lifecycle.stop();
    expect(waiting.lifecycle.current).toBe("stopped");

    const resetting = setup([new FakeLink(), new FakeLink()], { sleep: forever });
    resetting.lifecycle.start();
    await until(() => vi.mocked(resetting.deps.watchReset!).mock.calls.length === 1);
    await resetting.lifecycle.stop();
    expect(resetting.deps.onConnected).not.toHaveBeenCalled();
  });

  it("stops before it ever started, and with the real timer", async () => {
    const { lifecycle } = setup([new FakeLink()]);
    await lifecycle.stop();
    expect(lifecycle.current).toBe("stopped");

    const real = setup([new DeviceMissingError(new Error("gone"))], { sleep: undefined });
    real.lifecycle.start();
    await until(() => real.lifecycle.current === "missing");
    await real.lifecycle.stop();
  });

  it("does not finish the init after a stop that came during a write", async () => {
    const link = new FakeLink();
    link.holdCommand = Cmd.SCREEN_ON;
    const { lifecycle, deps } = setup([link], { resetOnStartup: false });
    lifecycle.start();
    await until(() => link.held);
    const stopping = lifecycle.stop();
    link.release();
    await stopping;
    expect(link.commands).not.toContain(Cmd.SET_BRIGHTNESS);
    expect(deps.onConnected).not.toHaveBeenCalled();
  });

  it("stops at once during the wait after the reset even when that wait never ends, once a write was in flight", async () => {
    const first = new FakeLink();
    first.holdCommand = Cmd.RESET;
    const { lifecycle, deps } = setup([first, new FakeLink()], { sleep: forever });
    lifecycle.start();
    await until(() => first.held);
    const stopping = lifecycle.stop();
    first.release();
    await stopping;
    expect(lifecycle.current).toBe("stopped");
    expect(deps.onConnected).not.toHaveBeenCalled();
  });

  it("does not take a failure after the stop for a reason to retry", async () => {
    const link = new FakeLink();
    link.holdCommand = Cmd.SCREEN_ON;
    link.failHeld = true;
    const { lifecycle, states } = setup([link], { resetOnStartup: false });
    lifecycle.start();
    await until(() => link.held);
    const stopping = lifecycle.stop();
    link.release();
    await stopping;
    expect(states).not.toContain("error");
    expect(lifecycle.current).toBe("stopped");
  });

  it("does not wait for the reset check when it stops", async () => {
    const { lifecycle, deps, opened } = setup([new FakeLink(), new FakeLink()], {
      watchReset: vi.fn(() => new Promise<boolean>(() => undefined)),
    });
    lifecycle.start();
    // The init runs on instant sleeps, so it is over once the second link took its last command.
    await until(() => opened[1]?.commands.length === INIT.length);
    await lifecycle.stop();
    expect(lifecycle.current).toBe("stopped");
    expect(deps.onConnected).not.toHaveBeenCalled();
  });

  it("does not reopen after a stop that came during the reset", async () => {
    let release!: () => void;
    const { lifecycle, deps } = setup([new FakeLink(), new FakeLink()], {
      sleep: (ms) =>
        ms === 5000
          ? new Promise((resolve) => (release = resolve))
          : new Promise((resolve) => setTimeout(resolve, 0)),
    });
    lifecycle.start();
    await until(() => vi.mocked(deps.watchReset!).mock.calls.length === 1);
    const stopping = lifecycle.stop();
    release();
    await stopping;
    expect(vi.mocked(deps.openLink)).toHaveBeenCalledTimes(1);
  });
});

describe("stateOfError", () => {
  it("maps the error kinds to states", () => {
    expect(stateOfError(new DeviceMissingError("x"))).toBe("missing");
    expect(stateOfError(new PortLockedError("x"))).toBe("locked");
    expect(stateOfError(new NotASerialPortError("x"))).toBe("notASerialPort");
    expect(stateOfError(new UnsupportedDisplayError())).toBe("unsupported");
    expect(stateOfError(new NoAnswerError())).toBe("notResponding");
    expect(stateOfError("x")).toBe("error");
  });
});

describe("the log of an outage", () => {
  it("names every cause once, gives the hint for a missing permission, and tells how long it took", async () => {
    let now = 0;
    const { lifecycle, deps } = setup(
      [
        new FatalSerialError(new Error("first")),
        new FatalSerialError(new Error("second")),
        new FatalSerialError(new Error("first")),
        new NoPermissionError(new Error("Permission denied")),
        new FakeLink(),
      ],
      { resetOnStartup: false, now: () => (now += 45_000) },
    );
    lifecycle.start();
    await until(() => lifecycle.current === "connected");
    const warnings = logged(deps.log.warn);
    expect(warnings).toHaveLength(3);
    expect(warnings[0]).toContain("first");
    expect(warnings[1]).toContain("second");
    expect(warnings[2]).toContain("DEVICE_GID");
    expect(warnings.slice(0, 2).some((message) => message.includes("DEVICE_GID"))).toBe(false);
    expect(logged(deps.log.notice)).toEqual([expect.stringContaining("45 s")]);
    await lifecycle.stop();
  });

  it("maps a missing permission to a state of its own", () => {
    expect(stateOfError(new NoPermissionError(new Error("x")))).toBe("noPermission");
  });
});

/**
 * A link whose driver accepted something it did not expect.
 * @returns the link
 */
function oddLink(): FakeLink {
  const link = new FakeLink();
  const create = link.createDriver.bind(link);
  link.createDriver = () => Object.assign(create(), { notes: ["unknown panel variant 0x77"] });
  return link;
}

describe("what the problem report records", () => {
  it("follows a connect, a loss and the reconnect, and names protocol and step in the log", async () => {
    const facts = new ConnectionFacts(() => 1);
    facts.found({ ids: { vendor: 0x1a86, product: 0x5722 }, way: "serial", protocol: "revA" });
    const { lifecycle, deps, opened } = setup([new FakeLink(), new FakeLink()], {
      facts,
      resetOnStartup: false,
    });
    lifecycle.start();
    await until(() => lifecycle.current === "connected");
    expect(facts.snapshot().connection).toMatchObject({ state: "connected", losses: 0 });
    expect(facts.snapshot().display).toMatchObject({ width: 320, height: 480 });
    opened[0]!.onLost(new FatalSerialError(new Error("gone")));
    await until(() => facts.snapshot().connection.reconnects === 1);
    expect(facts.snapshot().connection).toMatchObject({ state: "connected", losses: 1 });
    expect(logged(deps.log.warn)[0]).toMatch(/connection lost .* \[revA, USB 1a86:5722, step firstFrame\]$/);
    await lifecycle.stop();
    expect(facts.snapshot().connection.state).toBe("idle");
  });

  it("records a failure with its step, and logs the same cause once", async () => {
    const facts = new ConnectionFacts(() => 1);
    const { lifecycle, deps } = setup([new DeviceMissingError(new Error("x"))], { facts });
    lifecycle.start();
    await until(() => vi.mocked(deps.openLink).mock.calls.length > 3);
    expect(facts.snapshot().connection).toMatchObject({
      state: "failed",
      lastFailure: { code: "missing", step: "open" },
    });
    expect(logged(deps.log.warn)).toEqual([expect.stringMatching(/missing .*\[no display, step open\]$/)]);
    await lifecycle.stop();
  });

  it("logs unexpected answers with other bytes once, and records a panel that ignored the reset", async () => {
    const failing = setup([new NoAnswerError("01"), new NoAnswerError("02")], { resetOnStartup: false });
    failing.lifecycle.start();
    await until(() => vi.mocked(failing.deps.openLink).mock.calls.length > 3);
    expect(logged(failing.deps.log.warn)).toHaveLength(1);
    await failing.lifecycle.stop();

    const facts = new ConnectionFacts(() => 1);
    const hung = setup([new FakeLink()], { facts, watchReset: async () => false });
    hung.lifecycle.start();
    await until(() => hung.lifecycle.current === "notResponding");
    expect(facts.snapshot().connection.lastFailure).toMatchObject({ code: "notResponding", step: "init" });
    await hung.lifecycle.stop();
  });

  it("warns once per connection about what a driver accepted but did not expect", async () => {
    // The reset opens the display a second time.
    const { lifecycle, deps, opened } = setup([oddLink(), oddLink(), oddLink()], {});
    lifecycle.start();
    await until(() => lifecycle.current === "connected");
    expect(logged(deps.log.warn)).toEqual(["Display: unknown panel variant 0x77."]);
    opened.at(-1)!.onLost(new FatalSerialError(new Error("gone")));
    await until(() => logged(deps.log.notice).length === 1);
    // The next connection says it again.
    expect(logged(deps.log.warn).filter((line) => line.includes("variant"))).toHaveLength(2);
    await lifecycle.stop();
  });
});

/**
 * Pick another model while the first open runs, then let that open fail.
 * @param error what it fails with
 * @param overrides deps that differ
 * @returns the lifecycle and what it did
 */
async function pickThenFail(error: Error, overrides: Overrides = {}) {
  let fail!: () => void;
  const link = new FakeLink();
  let first = true;
  const openLink = vi.fn(async () => {
    if (!first) return link;
    first = false;
    await new Promise<void>((resolve) => (fail = resolve));
    throw error;
  });
  const made = setup([], { openLink, resetOnStartup: false, ...overrides });
  made.lifecycle.start();
  await until(() => openLink.mock.calls.length === 1);
  made.lifecycle.changeModel();
  fail();
  await until(() => made.lifecycle.current === "connected");
  return made;
}

describe("a model picked while a connect is failing", () => {
  it("asks at once for a display that did not identify itself, with nothing that has to allow it", async () => {
    const { lifecycle, states } = await pickThenFail(new UnrecognisedDisplayError());
    expect(states).toEqual(["connected"]);
    await lifecycle.stop();
  });

  it("names every other failure and allows nothing", async () => {
    const allowAgain = vi.fn();
    const { lifecycle, states } = await pickThenFail(new DeviceMissingError("x"), { allowAgain });
    expect(states).toEqual(["missing", "connected"]);
    expect(allowAgain).not.toHaveBeenCalled();
    await lifecycle.stop();
  });
});

describe("a stop while the display greets", () => {
  it("waits for a greeting that cannot be cancelled", async () => {
    const link = new FakeLink();
    const create = link.createDriver.bind(link);
    let answer: (() => void) | undefined;
    link.createDriver = () => {
      const driver = create();
      const initSize = driver.initSize.bind(driver);
      return Object.assign(driver, {
        initSize: async () => {
          await new Promise<void>((resolve) => (answer = resolve));
          return initSize();
        },
      });
    };
    const { lifecycle, deps } = setup([link], { resetOnStartup: false });
    lifecycle.start();
    await until(() => answer !== undefined);
    const stopping = lifecycle.stop();
    answer?.();
    await expect(stopping).resolves.toBeUndefined();
    expect(lifecycle.current).toBe("stopped");
    expect(deps.onConnected).not.toHaveBeenCalled();
  });
});

describe("a stop just as a wait ends", () => {
  it("does not go on with the init", async () => {
    let stopping: Promise<void> | undefined;
    const { lifecycle, deps } = setup([new FakeLink(), new FakeLink()], {
      sleep: (ms) => {
        if (ms !== 5000) return new Promise((resolve) => setTimeout(resolve, 0));
        const waited = Promise.resolve();
        // Two steps later: the wait has its value, and nobody has continued with it yet.
        void waited.then(() => undefined).then(() => (stopping = lifecycle.stop()));
        return waited;
      },
    });
    lifecycle.start();
    await until(() => stopping !== undefined);
    await stopping;
    expect(deps.openLink).toHaveBeenCalledTimes(1);
    expect(deps.onConnected).not.toHaveBeenCalled();
  });
});

describe("the step of a failed connect", () => {
  it("is the greeting when the display does not answer it", async () => {
    const link = new FakeLink();
    const create = link.createDriver.bind(link);
    link.createDriver = () =>
      Object.assign(create(), { initSize: async () => Promise.reject(new NoAnswerError()) });
    const facts = new ConnectionFacts(() => 1);
    const { lifecycle } = setup([link], { facts, resetOnStartup: false, sleep: forever });
    lifecycle.start();
    await until(() => lifecycle.current === "notResponding");
    expect(facts.snapshot().connection.lastFailure?.step).toBe("greeting");
    await lifecycle.stop();
  });

  it("is the init when a command of it cannot be sent", async () => {
    const link = new FakeLink();
    link.failWrites = true;
    const facts = new ConnectionFacts(() => 1);
    const { lifecycle } = setup([link], { facts, resetOnStartup: false, sleep: forever });
    lifecycle.start();
    await until(() => lifecycle.current === "error");
    expect(facts.snapshot().connection.lastFailure?.step).toBe("init");
    await lifecycle.stop();
  });
});

describe("a panel that stays silent and then ignores the reset", () => {
  it("is not logged again for the same state", async () => {
    const { lifecycle, deps } = setup([new NoAnswerError(), new FakeLink(), new FakeLink()], {
      watchReset: async () => false,
    });
    lifecycle.start();
    await until(() => vi.mocked(deps.onConnected).mock.calls.length === 1);
    expect(deps.log.warn).toHaveBeenCalledTimes(1);
    await lifecycle.stop();
  });
});

/**
 * A driver that says it has LEDs, over a Rev A link.
 * @param link the link
 * @param setLedColor what records the colours
 */
function withLeds(link: FakeLink, setLedColor: (color: readonly number[]) => Promise<void>): void {
  const plain = link.createDriver.bind(link);
  link.createDriver = () => {
    const driver = plain();
    const capabilities = { ...driver.capabilities, leds: true as const };
    Object.defineProperty(driver, "capabilities", { get: () => capabilities });
    return Object.assign(driver, { setLedColor });
  };
}

describe("the LEDs on the back", () => {
  it("sends the colour with the connection, a change made during the init, and a later one", async () => {
    let ledColor: readonly [number, number, number] = [1, 2, 3];
    const link = new FakeLink();
    const sent = vi.fn(async (_color: readonly number[]) => {
      // A change while the first colour goes out has no connection to go to yet.
      if (sent.mock.calls.length === 1) ledColor = [4, 5, 6];
    });
    withLeds(link, sent);
    const { lifecycle } = setup([link], {
      resetOnStartup: false,
      settings: () => ({ brightness: 15, orientation: Orientation.PORTRAIT, ledColor }),
    });
    await lifecycle.setLedColor([9, 9, 9]);
    lifecycle.start();
    await until(() => lifecycle.current === "connected");
    await lifecycle.setLedColor([7, 8, 9]);
    expect(sent.mock.calls.map(([color]) => color)).toEqual([
      [1, 2, 3],
      [4, 5, 6],
      [7, 8, 9],
    ]);
    await lifecycle.stop();
  });

  it("tells a display without LEDs nothing", async () => {
    const link = new FakeLink();
    const { lifecycle } = setup([link], { resetOnStartup: false });
    lifecycle.start();
    await until(() => lifecycle.current === "connected");
    await lifecycle.setLedColor([7, 8, 9]);
    expect(link.commands).not.toContain(0xcd);
    await lifecycle.stop();
  });
});
