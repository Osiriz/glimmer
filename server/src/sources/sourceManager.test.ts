import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../../../src/shared/settings";
import { SourceManager } from "./sourceManager";
import type { ManagedSource } from "./sourceManager";
import type { ServerSource } from "./sourceTable";
import type { WebsiteRemote } from "./websiteSetup";

/**
 * A source that records what happens to it.
 * @param events the shared list of "<name> <event>" lines
 * @param name its name
 * @param options whether it is set up, and whether its start fails
 * @returns the source
 */
function fakeSource(
  events: string[],
  name: string,
  options: { ready?: boolean; failStart?: boolean; failRestart?: boolean } = {},
): ManagedSource {
  let starts = 0;
  return {
    show: async () => {
      starts++;
      events.push(`${name} show`);
      if (options.failStart || (options.failRestart && starts > 1)) throw new Error("no key");
    },
    hide: async () => {
      events.push(`${name} hide`);
    },
    shutdown: async () => {
      events.push(`${name} shutdown`);
    },
    ready: async () => options.ready ?? true,
  };
}

/**
 * A manager over the given sources.
 * @param sources the sources by mode
 * @returns the manager and its log
 */
function manager(sources: Record<string, ManagedSource>) {
  const log = { warn: vi.fn() };
  const value = new SourceManager({
    sources: new Map(Object.entries(sources)) as Map<ServerSource, ManagedSource>,
    settings: () => DEFAULT_SETTINGS,
    log,
  });
  return { value, log };
}

describe("SourceManager.remote", () => {
  it("is the page of the source on the display, if it has one", async () => {
    const remote = {} as WebsiteRemote;
    const { value } = manager({
      clock: fakeSource([], "clock"),
      website: { ...fakeSource([], "website"), remote },
    });
    expect(value.remote).toBeNull();
    await value.show("clock");
    expect(value.remote).toBeNull();
    await value.show("website");
    expect(value.remote).toBe(remote);
  });
});

describe("SourceManager.redraw", () => {
  it("starts the source on the display again, also one that is just being put there", async () => {
    const events: string[] = [];
    const { value } = manager({ clock: fakeSource(events, "clock") });
    const shown = value.show("clock");
    await value.redraw();
    await shown;
    expect(events).toEqual(["clock show", "clock hide", "clock show"]);
    expect(value.current).toBe("clock");
  });

  it("does nothing while no source is on the display", async () => {
    const events: string[] = [];
    const { value } = manager({ clock: fakeSource(events, "clock") });
    await value.redraw();
    expect(events).toEqual([]);
  });

  it("logs a source that does not start again", async () => {
    const { value, log } = manager({ clock: fakeSource([], "clock", { failRestart: true }) });
    await value.show("clock");
    await value.redraw();
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(value.current).toBeNull();
  });
});

describe("SourceManager.restyle", () => {
  it("recolours the source on the display with the settings now, and no other", async () => {
    const restyle = vi.fn();
    const other = vi.fn();
    const { value } = manager({
      clock: { ...fakeSource([], "clock"), restyle },
      lhm: { ...fakeSource([], "lhm"), restyle: other },
    });
    await value.show("clock");
    value.restyle();
    expect(restyle).toHaveBeenCalledWith(DEFAULT_SETTINGS);
    expect(other).not.toHaveBeenCalled();
  });

  it("does nothing while no source is on the display", async () => {
    const restyle = vi.fn();
    const { value } = manager({ clock: { ...fakeSource([], "clock"), restyle } });
    value.restyle();
    await value.show("clock");
    await value.show("clock");
    expect(restyle).not.toHaveBeenCalled();
  });

  it("does nothing for a source that has no colours to change", async () => {
    const { value } = manager({ clock: fakeSource([], "clock") });
    await value.show("clock");
    expect(() => value.restyle()).not.toThrow();
  });
});

describe("SourceManager", () => {
  it("shows one source and takes the first off before the next starts", async () => {
    const events: string[] = [];
    const { value } = manager({ clock: fakeSource(events, "clock"), lhm: fakeSource(events, "lhm") });
    expect(value.current).toBeNull();
    await value.show("clock");
    expect(value.current).toBe("clock");
    await value.show("lhm");
    expect(value.current).toBe("lhm");
    expect(events).toEqual(["clock show", "clock hide", "lhm show"]);
  });

  it("brings the old source back when the new one cannot start, and throws", async () => {
    const events: string[] = [];
    const { value } = manager({
      clock: fakeSource(events, "clock"),
      steam: fakeSource(events, "steam", { failStart: true }),
    });
    await value.show("clock");
    await expect(value.show("steam")).rejects.toThrow("no key");
    expect(value.current).toBe("clock");
    expect(events).toEqual(["clock show", "clock hide", "steam show", "clock show"]);
  });

  it("shows nothing when there was nothing before and the new source cannot start", async () => {
    const { value, log } = manager({ steam: fakeSource([], "steam", { failStart: true }) });
    await expect(value.show("steam")).rejects.toThrow();
    expect(value.current).toBeNull();
    // Nothing was shown before, so nothing is brought back (and nothing is logged about it).
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("does not start the same source a third time when its restart fails", async () => {
    const events: string[] = [];
    const { value, log } = manager({ clock: fakeSource(events, "clock", { failRestart: true }) });
    await value.show("clock");
    await expect(value.show("clock")).rejects.toThrow("no key");
    expect(events).toEqual(["clock show", "clock hide", "clock show"]);
    expect(value.current).toBeNull();
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("says so when the old source cannot come back either", async () => {
    const events: string[] = [];
    const { value, log } = manager({
      clock: fakeSource(events, "clock", { failRestart: true }),
      steam: fakeSource(events, "steam", { failStart: true }),
    });
    await value.show("clock");
    await expect(value.show("steam")).rejects.toThrow();
    expect(value.current).toBeNull();
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn).toHaveBeenCalledWith(expect.stringMatching(/clock.*no key/));
  });

  it("restarts the source that is asked for again", async () => {
    const events: string[] = [];
    const { value } = manager({ clock: fakeSource(events, "clock") });
    await value.show("clock");
    await value.show("clock");
    expect(events).toEqual(["clock show", "clock hide", "clock show"]);
  });

  it("refuses a mode the server does not offer", async () => {
    const { value } = manager({ clock: fakeSource([], "clock") });
    await expect(value.show("mediaplayer")).rejects.toThrow(/mediaplayer/);
    expect(value.current).toBeNull();
  });

  it("runs changes one after the other, also after a failed one", async () => {
    const events: string[] = [];
    const { value } = manager({
      clock: fakeSource(events, "clock"),
      steam: fakeSource(events, "steam", { failStart: true }),
    });
    const results = await Promise.allSettled([value.show("steam"), value.show("clock")]);
    expect(results.map((result) => result.status)).toEqual(["rejected", "fulfilled"]);
    expect(value.current).toBe("clock");
  });

  it("lists the sources that are set up, in order", async () => {
    const { value } = manager({
      clock: fakeSource([], "clock"),
      steam: fakeSource([], "steam", { ready: false }),
      lhm: fakeSource([], "lhm"),
    });
    expect(await value.usableModes()).toEqual(["clock", "lhm"]);
    // The own cards have modes of their own; there is none for the source itself.
    expect(await manager({ customapi: fakeSource([], "own") }).value.usableModes()).toEqual([]);
  });

  it("shows each own card through their one source, which says which of them are set up", async () => {
    const show = vi.fn(async () => undefined);
    const events: string[] = [];
    const { value } = manager({
      clock: fakeSource(events, "clock"),
      customapi: {
        ...fakeSource(events, "own"),
        show,
        ownModes: async () => ["customapi:main", "customapi:00000001"],
      },
      lhm: fakeSource(events, "lhm"),
    });
    expect(await value.usableModes()).toEqual(["clock", "customapi:main", "customapi:00000001", "lhm"]);
    await value.show("customapi:main");
    await value.show("customapi:00000001");
    expect(show.mock.calls).toEqual([
      [DEFAULT_SETTINGS, "customapi:main"],
      [DEFAULT_SETTINGS, "customapi:00000001"],
    ]);
    // The first one was taken off before the second.
    expect(events).toEqual(["own hide"]);
    expect(value.current).toBe("customapi:00000001");
  });

  it("ends every source on stop, also when one cannot clean up", async () => {
    const events: string[] = [];
    const failing: ManagedSource = {
      ...fakeSource(events, "steam"),
      shutdown: async () => {
        throw new Error("hangs");
      },
    };
    const { value, log } = manager({
      clock: fakeSource(events, "clock"),
      steam: failing,
      lhm: fakeSource(events, "lhm"),
    });
    await value.show("clock");
    await value.stop();
    expect(value.current).toBeNull();
    expect(events).toEqual(["clock show", "clock hide", "clock shutdown", "lhm shutdown"]);
    expect(log.warn).toHaveBeenCalledWith(expect.stringMatching(/steam.*hangs/));
  });
});
