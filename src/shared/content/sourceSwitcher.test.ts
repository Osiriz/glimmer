import { describe, expect, it } from "vitest";
import { decideSwitcherTick, nextSource, switcherIntervalMs, switcherSources } from "./sourceSwitcher";
import {
  AppSettingsSchema,
  DEFAULT_SETTINGS,
  hasCompleteSettings,
  parseSettings,
  BuiltInModeSchema,
  SWITCHER_INTERVALS_MIN,
  SwitcherIntervalSchema,
  SwitcherOrderSchema,
} from "../settings";
import { ownCard } from "../../sources/customapi/testData";
import type { ScreenModeSetting, SwitcherSource } from "../settings";

const ALL: ScreenModeSetting[] = [...BuiltInModeSchema.options];

describe("switcher sources", () => {
  it("offers every mode except the test pattern, then the own cards in their order", () => {
    const builtIn = switcherSources([]);
    expect(builtIn).not.toContain("test");
    expect([...builtIn, "test"].toSorted()).toEqual(BuiltInModeSchema.options.toSorted());
    expect(switcherSources([ownCard("00000001"), ownCard("main")])).toEqual([
      ...builtIn,
      "customapi:00000001",
      "customapi:main",
    ]);
  });

  it("converts the interval to milliseconds", () => {
    expect(switcherIntervalMs(1)).toBe(60_000);
    expect(SWITCHER_INTERVALS_MIN.map(switcherIntervalMs)).toEqual([60_000, 120_000, 300_000, 600_000]);
  });
});

describe("nextSource", () => {
  it("follows the list order and wraps around", () => {
    const order: SwitcherSource[] = ["openrouter", "steam", "weather"];
    expect(nextSource(order, ALL, "openrouter")).toBe("steam");
    expect(nextSource(order, ALL, "steam")).toBe("weather");
    expect(nextSource(order, ALL, "weather")).toBe("openrouter");
  });

  it("skips sources that are not set up", () => {
    const order: SwitcherSource[] = ["openrouter", "steam", "weather"];
    expect(nextSource(order, ["test", "openrouter", "weather"], "openrouter")).toBe("weather");
    expect(nextSource(order, ["test", "openrouter", "weather"], "weather")).toBe("openrouter");
  });

  it("starts at the first usable entry when the current mode is not listed", () => {
    expect(nextSource(["steam", "openrouter"], ALL, "test")).toBe("steam");
    expect(nextSource(["steam", "openrouter"], ["test", "openrouter", "steam"], "gallery")).toBe("steam");
    expect(nextSource(["steam", "openrouter"], ["test", "openrouter"], "test")).toBeUndefined();
  });

  it("rotates away from a listed mode that is no longer usable", () => {
    expect(nextSource(["steam", "openrouter", "weather"], ["test", "openrouter", "weather"], "steam")).toBe(
      "openrouter",
    );
  });

  it("has nothing to rotate with fewer than two usable sources", () => {
    expect(nextSource([], ALL, "test")).toBeUndefined();
    expect(nextSource(["steam"], ALL, "test")).toBeUndefined();
    expect(nextSource(["steam", "openrouter"], ["test", "steam"], "steam")).toBeUndefined();
    expect(nextSource(["steam", "openrouter"], ["test"], "test")).toBeUndefined();
  });
});

describe("decideSwitcherTick", () => {
  const ready = { enabled: true, suspended: false, connected: true, dialogOpen: false, transferBusy: false };

  it("switches only when everything allows it", () => {
    expect(decideSwitcherTick(ready)).toBe("switch");
  });

  it("is off when disabled, whatever else holds", () => {
    expect(decideSwitcherTick({ ...ready, enabled: false })).toBe("off");
    expect(decideSwitcherTick({ ...ready, enabled: false, connected: false })).toBe("off");
  });

  it("is off while the Media Player priority holds the display, whatever else holds", () => {
    expect(decideSwitcherTick({ ...ready, suspended: true })).toBe("off");
    expect(decideSwitcherTick({ ...ready, suspended: true, connected: false })).toBe("off");
  });

  it("waits without a display, with the dialog open or while a transfer runs", () => {
    expect(decideSwitcherTick({ ...ready, connected: false })).toBe("wait");
    expect(decideSwitcherTick({ ...ready, dialogOpen: true })).toBe("wait");
    expect(decideSwitcherTick({ ...ready, transferBusy: true })).toBe("wait");
  });
});

describe("switcher settings", () => {
  it("is off with a 1 minute interval and an empty list by default", () => {
    expect(DEFAULT_SETTINGS.switcherEnabled).toBe(false);
    expect(DEFAULT_SETTINGS.switcherIntervalMin).toBe(1);
    expect(DEFAULT_SETTINGS.switcherOrder).toEqual([]);
  });

  it("settings saved before the switcher existed are still complete and get the defaults", () => {
    const legacy: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    delete legacy["switcherEnabled"];
    delete legacy["switcherIntervalMin"];
    delete legacy["switcherOrder"];
    expect(AppSettingsSchema.safeParse(legacy).success).toBe(true);
    expect(parseSettings(legacy)).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps valid values", () => {
    const parsed = parseSettings({
      switcherEnabled: true,
      switcherIntervalMin: 5,
      switcherOrder: ["weather", "steam"],
    });
    expect(parsed).toMatchObject({
      switcherEnabled: true,
      switcherIntervalMin: 5,
      switcherOrder: ["weather", "steam"],
    });
  });

  it("falls back per field for hostile values without touching other fields", () => {
    for (const bad of [
      { switcherEnabled: "yes" },
      { switcherIntervalMin: 3 },
      { switcherIntervalMin: "5" },
      { switcherOrder: ["test"] },
      { switcherOrder: ["hologram"] },
      { switcherOrder: "steam" },
      { switcherOrder: Array.from({ length: 33 }, () => "steam") },
    ]) {
      expect(parseSettings({ brightness: 20, ...bad })).toEqual({ ...DEFAULT_SETTINGS, brightness: 20 });
    }
  });

  it("drops duplicates in a tampered list but keeps the order", () => {
    expect(SwitcherOrderSchema.parse(["steam", "openrouter", "steam"])).toEqual(["steam", "openrouter"]);
    expect(parseSettings({ switcherOrder: ["openrouter", "openrouter", "weather"] })?.switcherOrder).toEqual([
      "openrouter",
      "weather",
    ]);
  });

  it("accepts exactly the offered intervals", () => {
    for (const minutes of SWITCHER_INTERVALS_MIN)
      expect(SwitcherIntervalSchema.safeParse(minutes).success).toBe(true);
    expect(SwitcherIntervalSchema.safeParse(0).success).toBe(false);
  });
});

describe("nextSource with a repeated entry", () => {
  it("never offers the mode that is shown now again", () => {
    expect(nextSource(["steam", "steam"], ALL, "steam")).toBeUndefined();
  });

  it("keeps the rest of a saved rotation when one of its sources no longer exists", () => {
    const saved = { ...DEFAULT_SETTINGS, switcherOrder: ["steam", "claude", "weather"] };
    expect(parseSettings(saved)?.switcherOrder).toEqual(["steam", "weather"]);
    expect(hasCompleteSettings(saved)).toBe(true);
    expect(parseSettings({ ...saved, screenMode: "claude" })?.screenMode).toBe(DEFAULT_SETTINGS.screenMode);
  });
});
