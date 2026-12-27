import { beforeEach, describe, expect, it, vi } from "vitest";

const { controls, tray } = vi.hoisted(() => ({
  controls: {
    websiteUrlInput: { value: "" },
    steamIdInput: { value: "" },
    unraidUrlInput: { value: "" },
    piholeUrlInput: { value: "" },
    adguardhomeUrlInput: { value: "" },
    uptimekumaUrlInput: { value: "" },
    openrouterBudgetInput: { value: "" },
    lhmHostInput: { value: "localhost" },
    lhmPortInput: { value: "8085" },
    ...Object.fromEntries(
      [
        "clockForm",
        "discordForm",
        "lhmForm",
        "mediaplayerForm",
        "openrouterForm",
        "piholeForm",
        "adguardhomeForm",
        "uptimekumaForm",
        "customapiForm",
        "rssForm",
        "calendarForm",
        "steamForm",
        "unraidForm",
        "weatherForm",
        "clockAppColorsCheckbox",
        "clockMinimalCheckbox",
        "clockPrimaryRange",
        "clockSecondaryRange",
        "lhmAppColorsCheckbox",
        "lhmHueRange",
        "lhmHue2Range",
        "lhmThemeSelect",
        "lhmSwatch",
        "lhmSwatch2",
        "rssAppColorsCheckbox",
        "rssHueRange",
        "rssHue2Range",
        "rssPageSecondsSelect",
        "rssThemeSelect",
        "rssSwatch",
        "rssSwatch2",
        "calendarAppColorsCheckbox",
        "calendarHueRange",
        "calendarHue2Range",
        "calendarThemeSelect",
        "calendarSwatch",
        "calendarSwatch2",
        "uptimekumaAppColorsCheckbox",
        "uptimekumaHueRange",
        "uptimekumaHue2Range",
        "uptimekumaThemeSelect",
        "uptimekumaSwatch",
        "uptimekumaSwatch2",
        "customapiAppColorsCheckbox",
        "customapiHueRange",
        "customapiHue2Range",
        "customapiThemeSelect",
        "customapiSwatch",
        "customapiSwatch2",
        "ownCardNewBtn",
      ].map((name) => [name, { value: "", checked: false }]),
    ),
    galleryFolderLabel: { dataset: {} as Record<string, string> },
  },
  tray: { reportModes: vi.fn(), onSelectMode: vi.fn() },
}));

vi.mock("./elements", () => ({ ...controls, trayBridge: tray }));
vi.mock("./appThemeForm", () => ({ readAppStyle: vi.fn() }));
vi.mock("../sources/clock/options/elements", () => ({ ...controls }));
vi.mock("../sources/discord/options/elements", () => ({ ...controls }));
vi.mock("../sources/lhm/options/elements", () => ({ ...controls }));
vi.mock("../sources/mediaplayer/options/elements", () => ({ ...controls }));
vi.mock("../sources/openrouter/options/elements", () => ({ ...controls }));
vi.mock("../sources/pihole/options/elements", () => ({ ...controls }));
vi.mock("../sources/adguardhome/options/elements", () => ({ ...controls }));
vi.mock("../sources/rss/options/elements", () => ({ ...controls }));
vi.mock("../sources/calendar/options/elements", () => ({ ...controls }));
vi.mock("../sources/uptimekuma/options/elements", () => ({ ...controls }));
vi.mock("../sources/customapi/options/elements", () => ({ ...controls }));
vi.mock("../sources/steam/options/elements", () => ({ ...controls }));
vi.mock("../sources/unraid/options/elements", () => ({ ...controls }));
vi.mock("../sources/weather/options/elements", () => ({ ...controls }));
vi.mock("../sources/rss/options/feedList", () => ({ showRssFeeds: vi.fn() }));
vi.mock("../sources/calendar/options/calendarList", () => ({ showCalendarList: vi.fn() }));
vi.mock("../sources/weather/options/places", () => ({ showWeatherPlaces: vi.fn() }));
vi.mock("../sources/discord/options/selects", () => ({ showDiscordSelection: vi.fn() }));

import { ownCard } from "../sources/customapi/testData";
import type { WeatherPlace } from "../sources/weather/model";

/**
 * A fresh copy of the module: its "stored" flags and last report are module state.
 * @returns the module's exports and its state
 */
async function load() {
  vi.resetModules();
  // The module's own copies of the shared state, not the ones of an earlier import.
  const { state } = await import("./state");
  const { weatherState } = await import("../sources/weather/options/state");
  const { lhmState } = await import("../sources/lhm/options/state");
  const { rssState } = await import("../sources/rss/options/state");
  const { calendarState } = await import("../sources/calendar/options/state");
  const { customapiState } = await import("../sources/customapi/options/state");
  const { discordState } = await import("../sources/discord/options/state");
  return {
    ...(await import("./trayModes")),
    state,
    weatherState,
    lhmState,
    rssState,
    calendarState,
    customapiState,
    discordState,
  };
}

const STEAM_ID = "76561198000000000";

beforeEach(() => {
  vi.clearAllMocks();
  controls.websiteUrlInput.value = "";
  controls.steamIdInput.value = "";
  controls.unraidUrlInput.value = "";
  controls.piholeUrlInput.value = "";
  controls.adguardhomeUrlInput.value = "";
  controls.uptimekumaUrlInput.value = "";
  controls.lhmPortInput.value = "8085";
  controls.galleryFolderLabel.dataset = {};
});

describe("getAvailableModes", () => {
  it("offers only the clock (never the test pattern) when nothing is set up", async () => {
    const { getAvailableModes } = await load();
    expect(getAvailableModes()).toEqual(["clock", "mediaplayer"]);
  });

  it("offers website and gallery once a URL and a folder are entered", async () => {
    const { getAvailableModes } = await load();
    controls.websiteUrlInput.value = "https://example.com";
    controls.galleryFolderLabel.dataset = { path: "C:\\pics" };
    expect(getAvailableModes()).toEqual(["clock", "website", "gallery", "mediaplayer"]);
  });

  it("offers LibreHardwareMonitor once it was loaded and while its host and port are usable", async () => {
    const { getAvailableModes, lhmState } = await load();
    expect(getAvailableModes()).not.toContain("lhm");
    lhmState.configured = true;
    expect(getAvailableModes()).toContain("lhm");
    controls.lhmPortInput.value = "0x50";
    expect(getAvailableModes()).not.toContain("lhm");
  });

  it("offers RSS once a feed is saved", async () => {
    const { getAvailableModes, rssState } = await load();
    expect(getAvailableModes()).not.toContain("rss");
    rssState.feeds = ["https://a.example/feed"];
    expect(getAvailableModes()).toContain("rss");
  });

  it("offers the calendar once one is in the list", async () => {
    const { getAvailableModes, calendarState } = await load();
    expect(getAvailableModes()).not.toContain("calendar");
    calendarState.list = [{ id: "a".repeat(32), kind: "file", name: "Waste" }];
    expect(getAvailableModes()).toContain("calendar");
  });

  it("offers Discord only with a stored token and a picked server", async () => {
    const { getAvailableModes, setSecretStored, discordState } = await load();
    setSecretStored("discord", true);
    expect(getAvailableModes()).not.toContain("discord");
    discordState.guildId = "123456789012345678";
    expect(getAvailableModes()).toContain("discord");
    expect(tray.reportModes).toHaveBeenCalledTimes(1);
    setSecretStored("discord", false);
    expect(getAvailableModes()).not.toContain("discord");
    expect(tray.reportModes).toHaveBeenCalledTimes(1);
  });

  it("offers a saved weather place", async () => {
    const { getAvailableModes, weatherState } = await load();
    weatherState.place = { name: "Berlin" } as WeatherPlace;
    expect(getAvailableModes()).toContain("weather");
  });

  it("offers Steam only with a stored key and a valid SteamID", async () => {
    const { getAvailableModes, setSecretStored } = await load();
    controls.steamIdInput.value = STEAM_ID;
    expect(getAvailableModes()).not.toContain("steam");
    setSecretStored("steam", true);
    expect(getAvailableModes()).toContain("steam");
    controls.steamIdInput.value = "123";
    expect(getAvailableModes()).not.toContain("steam");
  });

  it("offers Unraid only with a stored key and a usable server URL", async () => {
    const { getAvailableModes, setSecretStored } = await load();
    setSecretStored("unraid", true);
    expect(getAvailableModes()).not.toContain("unraid");
    controls.unraidUrlInput.value = "192.168.1.10";
    expect(getAvailableModes()).toContain("unraid");
  });
});

describe("getAvailableModes (OpenRouter)", () => {
  it("offers OpenRouter once a management key is stored (no other setting is needed)", async () => {
    const { getAvailableModes, setSecretStored } = await load();
    expect(getAvailableModes()).not.toContain("openrouter");
    setSecretStored("openrouter", true);
    expect(getAvailableModes()).toContain("openrouter");
    setSecretStored("openrouter", false);
    expect(getAvailableModes()).not.toContain("openrouter");
  });
});

describe("getAvailableModes (Pi-hole)", () => {
  it("offers Pi-hole only with a stored password and a usable address", async () => {
    const { getAvailableModes, setSecretStored } = await load();
    setSecretStored("pihole", true);
    expect(getAvailableModes()).not.toContain("pihole");
    controls.piholeUrlInput.value = "http://192.168.1.53/admin/";
    expect(getAvailableModes()).toContain("pihole");
    setSecretStored("pihole", false);
    expect(getAvailableModes()).not.toContain("pihole");
  });
});

describe("getAvailableModes (AdGuard Home)", () => {
  it("offers AdGuard Home with a usable address, also without a login", async () => {
    const { getAvailableModes } = await load();
    expect(getAvailableModes()).not.toContain("adguardhome");
    controls.adguardhomeUrlInput.value = "http://192.168.1.2:3000/login.html";
    expect(getAvailableModes()).toContain("adguardhome");
    controls.adguardhomeUrlInput.value = "ftp://x";
    expect(getAvailableModes()).not.toContain("adguardhome");
  });
});

describe("getAvailableModes (Uptime Kuma)", () => {
  it("offers Uptime Kuma with the address of a status page", async () => {
    const { getAvailableModes } = await load();
    expect(getAvailableModes()).not.toContain("uptimekuma");
    controls.uptimekumaUrlInput.value = "http://kuma.example/status/home";
    expect(getAvailableModes()).toContain("uptimekuma");
    controls.uptimekumaUrlInput.value = "http://kuma.example/dashboard";
    expect(getAvailableModes()).not.toContain("uptimekuma");
  });
});

describe("getAvailableModes (own cards)", () => {
  it("offers each card whose address is stored", async () => {
    const { getAvailableModes, customapiState } = await load();
    customapiState.cards = [ownCard("main"), ownCard("00000001")];
    expect(getAvailableModes()).toEqual(["clock", "mediaplayer"]);
    customapiState.stored = ["00000001", "00000002"];
    expect(getAvailableModes()).toEqual(["clock", "mediaplayer", "customapi:00000001"]);
  });
});

describe("syncTrayModes", () => {
  it("reports the usable modes with the active one", async () => {
    const { syncTrayModes, state } = await load();
    state.screenMode = "clock";
    syncTrayModes();
    expect(tray.reportModes).toHaveBeenCalledWith(["clock", "mediaplayer"], "clock", []);
  });

  it("drops a report that equals the last one", async () => {
    const { syncTrayModes } = await load();
    syncTrayModes();
    syncTrayModes();
    expect(tray.reportModes).toHaveBeenCalledTimes(1);
  });

  it("reports again when the active mode or the usable modes change", async () => {
    const { syncTrayModes, setSecretStored, state } = await load();
    syncTrayModes();
    state.screenMode = "gallery";
    syncTrayModes();
    setSecretStored("openrouter", true);
    expect(tray.reportModes).toHaveBeenCalledTimes(3);
  });

  it("reports the names of the own cards, also a new one", async () => {
    const { syncTrayModes, customapiState } = await load();
    customapiState.cards = [ownCard("main", "Solar")];
    syncTrayModes();
    customapiState.cards = [ownCard("main", "Roof")];
    syncTrayModes();
    expect(tray.reportModes.mock.calls.map(([, , names]) => names)).toEqual([
      [{ mode: "customapi:main", name: "Solar" }],
      [{ mode: "customapi:main", name: "Roof" }],
    ]);
  });

  it("refreshes the menu when a key or token is stored or removed", async () => {
    const { setSecretStored } = await load();
    controls.steamIdInput.value = STEAM_ID;
    controls.unraidUrlInput.value = "nas.local";
    setSecretStored("steam", true);
    setSecretStored("openrouter", true);
    setSecretStored("unraid", true);
    expect(tray.reportModes).toHaveBeenLastCalledWith(
      ["clock", "steam", "openrouter", "unraid", "mediaplayer"],
      "clock",
      [],
    );
    setSecretStored("steam", false);
    expect(tray.reportModes).toHaveBeenLastCalledWith(
      ["clock", "openrouter", "unraid", "mediaplayer"],
      "clock",
      [],
    );
  });
});

describe("wireTrayModes", () => {
  it("switches to a mode picked in the tray menu", async () => {
    const { wireTrayModes } = await load();
    const select = vi.fn();
    wireTrayModes(select);
    const onPick = tray.onSelectMode.mock.calls[0]?.[0] as (value: unknown) => void;
    onPick("gallery");
    expect(select).toHaveBeenCalledWith("gallery");
  });

  it("ignores a value that is no mode", async () => {
    const { wireTrayModes } = await load();
    const select = vi.fn();
    wireTrayModes(select);
    const onPick = tray.onSelectMode.mock.calls[0]?.[0] as (value: unknown) => void;
    onPick("nonsense");
    onPick(42);
    expect(select).not.toHaveBeenCalled();
  });
});

describe("trayModes, details", () => {
  it("offers nothing that needs a stored key or token before one was reported", async () => {
    const { getAvailableModes, discordState } = await load();
    controls.steamIdInput.value = STEAM_ID;
    controls.unraidUrlInput.value = "192.168.1.10";
    controls.piholeUrlInput.value = "192.168.1.53";
    discordState.guildId = "123456789012345678";
    const modes = getAvailableModes();
    for (const mode of ["steam", "openrouter", "unraid", "discord", "pihole"] as const) {
      expect(modes).not.toContain(mode);
    }
  });

  it("accepts a SteamID with spaces around it", async () => {
    const { getAvailableModes, setSecretStored } = await load();
    setSecretStored("steam", true);
    controls.steamIdInput.value = ` ${STEAM_ID} `;
    expect(getAvailableModes()).toContain("steam");
  });

  it("refreshes the menu when an OpenRouter key is stored or removed", async () => {
    const { setSecretStored } = await load();
    setSecretStored("openrouter", true);
    expect(tray.reportModes).toHaveBeenLastCalledWith(
      expect.arrayContaining(["openrouter"]),
      expect.anything(),
      expect.anything(),
    );
    setSecretStored("openrouter", false);
    expect(tray.reportModes).toHaveBeenLastCalledWith(
      expect.not.arrayContaining(["openrouter"]),
      expect.anything(),
      expect.anything(),
    );
  });

  it("refreshes the menu when a Pi-hole password is stored or removed", async () => {
    const { setSecretStored } = await load();
    controls.piholeUrlInput.value = "192.168.1.53";
    setSecretStored("pihole", true);
    expect(tray.reportModes).toHaveBeenLastCalledWith(
      expect.arrayContaining(["pihole"]),
      expect.anything(),
      expect.anything(),
    );
    setSecretStored("pihole", false);
    expect(tray.reportModes).toHaveBeenLastCalledWith(
      expect.not.arrayContaining(["pihole"]),
      expect.anything(),
      expect.anything(),
    );
  });
});
