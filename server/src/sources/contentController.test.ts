import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../../../src/shared/settings";
import type { AppSettings } from "../../../src/shared/settings";
import { ContentController, MODE_SETTING_KEYS } from "./contentController";
import type { SourceControl } from "./sourceManager";
import { availableSources, SOURCE_TABLE } from "./sourceTable";
import type { ServerScreenMode } from "./sourceTable";

/**
 * A controller over fakes.
 * @param settings the settings that differ from the defaults
 * @param current the mode on the display
 * @param failing the mode that cannot be started
 * @returns the controller and its fakes
 */
function setup(
  settings: Partial<AppSettings> = {},
  current: ServerScreenMode | null = "clock",
  failing?: string,
) {
  const state = { settings: { ...DEFAULT_SETTINGS, ...settings }, current };
  const show = vi.fn(async (mode: ServerScreenMode) => {
    if (mode === failing) throw failing === "gallery" ? "plain text" : new Error("No key.");
    state.current = mode;
  });
  const sources = {
    get current() {
      return state.current;
    },
    usableModes: async () => [],
    show,
  } as SourceControl;
  const display = {
    applyBrightness: vi.fn(async () => undefined),
    applyLeds: vi.fn(async () => undefined),
    applyOrientation: vi.fn(),
    applyModel: vi.fn(),
  };
  const stopSwitcher = vi.fn();
  const restartSwitcher = vi.fn();
  const restartColorCycle = vi.fn();
  const log = { info: vi.fn(), warn: vi.fn() };
  const controller = new ContentController({
    sources,
    display,
    settings: () => state.settings,
    stopSwitcher,
    restartSwitcher,
    restartColorCycle,
    log,
  });
  return { controller, state, show, display, stopSwitcher, restartSwitcher, restartColorCycle, log };
}

describe("MODE_SETTING_KEYS", () => {
  it("has a row for every source the server offers", () => {
    expect(Object.keys(MODE_SETTING_KEYS).toSorted()).toEqual(Object.keys(SOURCE_TABLE).toSorted());
    expect(availableSources().every((mode) => MODE_SETTING_KEYS[mode] !== undefined)).toBe(true);
  });

  it("names only settings that exist", () => {
    for (const keys of Object.values(MODE_SETTING_KEYS)) {
      for (const key of keys) expect(Object.keys(DEFAULT_SETTINGS)).toContain(key);
    }
  });
});

describe("ContentController.applyChange", () => {
  it("sends a changed brightness to the panel and shows nothing new", async () => {
    const { controller, display, show } = setup();
    expect(await controller.applyChange(["brightness"])).toEqual({ shown: null });
    expect(display.applyBrightness).toHaveBeenCalledTimes(1);
    expect(display.applyOrientation).not.toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();
  });

  it("connects again for a new orientation and starts the source that is shown", async () => {
    const { controller, display, show } = setup({ orientation: "landscape" });
    expect(await controller.applyChange(["orientation", "brightness"])).toEqual({ shown: "clock" });
    expect(display.applyOrientation).toHaveBeenCalledTimes(1);
    expect(display.applyBrightness).not.toHaveBeenCalled();
    expect(show).toHaveBeenCalledWith("clock");
  });

  it("connects again for another display model, also when the orientation changed with it", async () => {
    const { controller, display, show } = setup();
    expect(await controller.applyChange(["displayModel", "brightness"])).toEqual({ shown: null });
    expect(display.applyModel).toHaveBeenCalledTimes(1);
    expect(show).not.toHaveBeenCalled();
    // The orientation alone would not reach a connection that is just being made.
    await controller.applyChange(["displayModel", "orientation"]);
    expect(display.applyModel).toHaveBeenCalledTimes(2);
    expect(display.applyOrientation).toHaveBeenCalledTimes(1);
  });

  it("restarts the rotation when a switcher setting changed", async () => {
    const { controller, restartSwitcher } = setup();
    await controller.applyChange(["switcherIntervalMin"]);
    expect(restartSwitcher).toHaveBeenCalledTimes(1);
    await controller.applyChange(["brightness"]);
    expect(restartSwitcher).toHaveBeenCalledTimes(1);
  });

  it("leaves the rotation running when a setting changed that has nothing to do with it", async () => {
    const { controller, stopSwitcher, restartSwitcher } = setup();
    await controller.applyChange(["brightness"]);
    expect(stopSwitcher).not.toHaveBeenCalled();
    expect(restartSwitcher).not.toHaveBeenCalled();
  });

  it("restarts the rotation for each of its three settings, also among others", async () => {
    for (const key of ["switcherEnabled", "switcherIntervalMin", "switcherOrder"] as const) {
      const { controller, restartSwitcher } = setup();
      await controller.applyChange(["brightness", key]);
      expect(restartSwitcher).toHaveBeenCalledTimes(1);
    }
  });

  it("stops the rotation while a picked source starts, and restarts it once the source is shown", async () => {
    const { controller, stopSwitcher, restartSwitcher, show } = setup({ screenMode: "weather" });
    await controller.applyChange(["screenMode"]);
    expect(restartSwitcher).toHaveBeenCalledTimes(1);
    const shown = show.mock.invocationCallOrder[0]!;
    expect(stopSwitcher.mock.invocationCallOrder[0]).toBeLessThan(shown);
    expect(restartSwitcher.mock.invocationCallOrder[0]).toBeGreaterThan(shown);
  });

  it("sends the brightness only when the brightness changed", async () => {
    const { controller, display } = setup();
    await controller.applyChange(["lhmTheme"]);
    expect(display.applyBrightness).not.toHaveBeenCalled();
    expect(display.applyOrientation).not.toHaveBeenCalled();
  });

  it("starts each source again when one of its own settings changed", async () => {
    const own = {
      website: ["websiteUrl", "websiteScroll"],
      gallery: ["galleryFolder", "galleryDurationSec", "galleryCover"],
      steam: ["steamId"],
      openrouter: ["openrouterBudget"],
      unraid: ["unraidUrl"],
      weather: ["weatherPlace"],
      discord: ["discordGuildId", "discordChannelId"],
      pihole: ["piholeUrl"],
      adguardhome: ["adguardhomeUrl"],
      uptimekuma: ["uptimekumaUrl", "uptimekumaTheme"],
      beszel: ["beszelUrl", "beszelSystem", "beszelTheme", "beszelLayout", "beszelHistory"],
      "customapi:main": ["customapiCards"],
    } as const;
    for (const [mode, keys] of Object.entries(own) as [ServerScreenMode, readonly (keyof AppSettings)[]][]) {
      for (const key of keys) {
        const { controller, show } = setup({}, mode);
        expect(await controller.applyChange([key])).toEqual({ shown: mode });
        expect(show).toHaveBeenCalledWith(mode);
      }
    }
  });

  it.each(["ledBrightness", "appHuePrimary", "appColorCycleSince"] as const)(
    "colours the LEDs again when %s changed",
    async (key) => {
      const { controller, display } = setup();
      await controller.applyChange([key]);
      expect(display.applyLeds).toHaveBeenCalledTimes(1);
      await controller.applyChange(["brightness"]);
      expect(display.applyLeds).toHaveBeenCalledTimes(1);
    },
  );

  it("restarts the colour cycle when its start changed, and only then", async () => {
    const { controller, restartColorCycle } = setup({}, null);
    await controller.applyChange(["appHuePrimary", "brightness"]);
    expect(restartColorCycle).not.toHaveBeenCalled();
    await controller.applyChange(["appColorCycleSince"]);
    expect(restartColorCycle).toHaveBeenCalledTimes(1);
  });

  it("starts the cards that follow the colours of the app again when the colour cycle is turned on or off", async () => {
    for (const mode of [
      "clock",
      "lhm",
      "rss",
      "calendar",
      "uptimekuma",
      "beszel",
      "customapi:main",
    ] as const) {
      const { controller, show } = setup({}, mode);
      expect(await controller.applyChange(["appColorCycleSince"])).toEqual({ shown: mode });
      expect(show).toHaveBeenCalledWith(mode);
    }
    const { controller, show } = setup({}, "weather");
    expect(await controller.applyChange(["appColorCycleSince"])).toEqual({ shown: null });
    expect(show).not.toHaveBeenCalled();
  });

  it("shows the mode that was picked", async () => {
    const { controller, show } = setup({ screenMode: "weather" });
    expect(await controller.applyChange(["screenMode"])).toEqual({ shown: "weather" });
    expect(show).toHaveBeenCalledWith("weather");
  });

  it("starts the shown source again when a setting of it changed, and only then", async () => {
    const { controller, show } = setup({}, "lhm");
    expect(await controller.applyChange(["lhmTheme"])).toEqual({ shown: "lhm" });
    expect(await controller.applyChange(["rssTheme", "steamId"])).toEqual({ shown: null });
    expect(await controller.applyChange(["appHuePrimary"])).toEqual({ shown: "lhm" });
    expect(show).toHaveBeenCalledTimes(2);
  });

  it("does nothing to a source for a setting when no source is shown", async () => {
    const { controller, show } = setup({}, null);
    expect(await controller.applyChange(["lhmTheme"])).toEqual({ shown: null });
    expect(show).not.toHaveBeenCalled();
  });

  it("returns why a source could not be started and keeps going", async () => {
    const { controller, log } = setup({ screenMode: "steam" }, "clock", "steam");
    expect(await controller.applyChange(["screenMode"])).toEqual({ shown: null, error: "No key." });
    expect(log.warn).toHaveBeenCalledTimes(1);
    // The log carries the reason.
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("No key"));
    expect(await controller.applyChange(["brightness"])).toEqual({ shown: null });
  });

  it("masks the path a system error quotes", async () => {
    const { controller, show } = setup({ screenMode: "weather" });
    show.mockRejectedValueOnce(new Error("EACCES: permission denied, open '/data/x.bin'"));
    expect(JSON.stringify(await controller.applyChange(["screenMode"]))).not.toContain("x.bin");
  });

  it("describes an error that is no Error object", async () => {
    const { controller } = setup({ screenMode: "gallery" }, "clock", "gallery");
    expect(await controller.applyChange(["screenMode"])).toEqual({ shown: null, error: "plain text" });
  });

  it("goes on with the next change after one that threw", async () => {
    const { controller, restartSwitcher } = setup();
    restartSwitcher.mockImplementationOnce(() => {
      throw new Error("boom");
    });
    await expect(controller.applyChange(["switcherEnabled"])).rejects.toThrow("boom");
    expect(await controller.applyChange(["brightness"])).toEqual({ shown: null });
  });

  it("runs changes one after the other", async () => {
    const { controller, show } = setup({ screenMode: "weather" });
    const order: string[] = [];
    show.mockImplementation(async (mode) => {
      order.push(`start ${mode}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      order.push(`end ${mode}`);
    });
    await Promise.all([controller.applyChange(["screenMode"]), controller.applyChange(["screenMode"])]);
    expect(order).toEqual(["start weather", "end weather", "start weather", "end weather"]);
  });
});

describe("ContentController.startAgain", () => {
  it("starts the source again when it is on the display", async () => {
    const { controller, show } = setup({}, "steam");
    expect(await controller.startAgain("steam")).toEqual({ shown: "steam" });
    expect(show).toHaveBeenCalledWith("steam");
  });

  it("brings up the source the settings ask for when the display shows something else", async () => {
    const { controller } = setup({ screenMode: "steam" }, "clock");
    expect(await controller.startAgain("steam")).toEqual({ shown: "steam" });
  });

  it("does not take the display from another source while the rotation runs", async () => {
    const { controller, show } = setup({ screenMode: "steam", switcherEnabled: true }, "clock");
    expect(await controller.startAgain("steam")).toEqual({ shown: null });
    expect(show).not.toHaveBeenCalled();
  });

  it("does nothing for a source nobody asks for", async () => {
    const { controller, show } = setup({ screenMode: "clock" }, "clock");
    expect(await controller.startAgain("steam")).toEqual({ shown: null });
    expect(show).not.toHaveBeenCalled();
  });
});
