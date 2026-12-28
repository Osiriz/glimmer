import { beforeEach, describe, expect, it, vi } from "vitest";

const { controls, saved, tray } = vi.hoisted(() => ({
  controls: {
    websiteUrlInput: { value: "" },
    ...Object.fromEntries(
      [
        "mediaplayerForm",
        "customapiForm",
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
  saved: {
    steamId: "",
    openrouterBudget: "",
    unraidUrl: "",
    piholeUrl: "",
    adguardhomeUrl: "",
    uptimekumaUrl: "",
    beszel: { beszelUrl: "", beszelSystem: "" },
    lhm: { lhmHost: "localhost", lhmPort: 8085, lhmConfigured: false },
    rssFeeds: [] as string[],
    weatherPlace: null as WeatherPlace | null,
    calendarList: [] as CalendarEntry[],
    discordGuildId: "",
  },
  tray: { reportModes: vi.fn(), onSelectMode: vi.fn() },
}));

vi.mock("./elements", () => ({ ...controls, trayBridge: tray }));
vi.mock("./appThemeForm", () => ({ readAppStyle: vi.fn() }));
vi.mock("../sources/clock/options/form", () => ({ clockCardForm: { read: () => ({}) } }));
vi.mock("../sources/lhm/options/form", () => ({
  lhmCardForm: { read: () => saved.lhm },
  isLhmOffered: () => saved.lhm.lhmConfigured,
}));
vi.mock("../sources/mediaplayer/options/elements", () => ({ ...controls }));
vi.mock("../sources/openrouter/options/form", () => ({
  openrouterCardForm: { read: () => ({ openrouterBudget: saved.openrouterBudget }) },
}));
vi.mock("../sources/pihole/options/form", () => ({
  piholeCardForm: { read: () => ({ piholeUrl: saved.piholeUrl }) },
}));
vi.mock("../sources/adguardhome/options/form", () => ({
  adguardhomeCardForm: { read: () => ({ adguardhomeUrl: saved.adguardhomeUrl }) },
}));
vi.mock("../sources/rss/options/form", () => ({
  rssCardForm: { read: () => ({ rssFeeds: saved.rssFeeds }) },
}));
vi.mock("../sources/uptimekuma/options/form", () => ({
  uptimekumaCardForm: { read: () => ({ uptimekumaUrl: saved.uptimekumaUrl }) },
}));
vi.mock("../sources/beszel/options/form", () => ({ beszelCardForm: { read: () => saved.beszel } }));
vi.mock("../sources/customapi/options/elements", () => ({ ...controls }));
vi.mock("../sources/weather/options/form", () => ({
  weatherCardForm: { read: () => ({ weatherPlace: saved.weatherPlace }) },
}));
vi.mock("../sources/calendar/options/form", () => ({
  calendarCardForm: { read: () => ({ calendarList: saved.calendarList }) },
}));
vi.mock("../sources/discord/options/form", () => ({
  discordCardForm: { read: () => ({ discordGuildId: saved.discordGuildId, discordChannelId: "" }) },
}));
vi.mock("../sources/steam/options/form", () => ({
  steamCardForm: { read: () => ({ steamId: saved.steamId }) },
}));
vi.mock("../sources/unraid/options/form", () => ({
  unraidCardForm: { read: () => ({ unraidUrl: saved.unraidUrl }) },
}));

import { ownCard } from "../sources/customapi/testData";
import type { CalendarEntry } from "../sources/calendar/model";
import type { WeatherPlace } from "../sources/weather/model";

/**
 * A fresh copy of the module: its "stored" flags and last report are module state.
 * @returns the module's exports and its state
 */
async function load() {
  vi.resetModules();
  // The module's own copies of the shared state, not the ones of an earlier import.
  const { state } = await import("./state");
  const { customapiState } = await import("../sources/customapi/options/state");
  return {
    ...(await import("./trayModes")),
    state,
    customapiState,
  };
}

const STEAM_ID = "76561198000000000";

beforeEach(() => {
  vi.clearAllMocks();
  controls.websiteUrlInput.value = "";
  saved.steamId = "";
  saved.unraidUrl = "";
  saved.piholeUrl = "";
  saved.adguardhomeUrl = "";
  saved.uptimekumaUrl = "";
  saved.beszel = { beszelUrl: "", beszelSystem: "" };
  saved.lhm = { lhmHost: "localhost", lhmPort: 8085, lhmConfigured: false };
  saved.rssFeeds = [];
  saved.weatherPlace = null;
  saved.calendarList = [];
  saved.discordGuildId = "";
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

  it("offers LibreHardwareMonitor once it was loaded and while its address is usable", async () => {
    const { getAvailableModes } = await load();
    expect(getAvailableModes()).not.toContain("lhm");
    saved.lhm.lhmConfigured = true;
    expect(getAvailableModes()).toContain("lhm");
    saved.lhm.lhmHost = "a b";
    expect(getAvailableModes()).not.toContain("lhm");
  });

  it("offers RSS once a feed is saved", async () => {
    const { getAvailableModes } = await load();
    expect(getAvailableModes()).not.toContain("rss");
    saved.rssFeeds = ["https://a.example/feed"];
    expect(getAvailableModes()).toContain("rss");
  });

  it("offers the calendar once one is in the list", async () => {
    const { getAvailableModes } = await load();
    expect(getAvailableModes()).not.toContain("calendar");
    saved.calendarList = [{ id: "a".repeat(32), kind: "file", name: "Waste" }];
    expect(getAvailableModes()).toContain("calendar");
  });

  it("offers Discord only with a stored token and a picked server", async () => {
    const { getAvailableModes, setSecretStored } = await load();
    setSecretStored("discord", true);
    expect(getAvailableModes()).not.toContain("discord");
    saved.discordGuildId = "123456789012345678";
    expect(getAvailableModes()).toContain("discord");
    expect(tray.reportModes).toHaveBeenCalledTimes(1);
    setSecretStored("discord", false);
    expect(getAvailableModes()).not.toContain("discord");
    expect(tray.reportModes).toHaveBeenCalledTimes(1);
  });

  it("offers a saved weather place", async () => {
    const { getAvailableModes } = await load();
    saved.weatherPlace = { name: "Berlin" } as WeatherPlace;
    expect(getAvailableModes()).toContain("weather");
  });

  it("offers Steam only with a stored key and a valid SteamID", async () => {
    const { getAvailableModes, setSecretStored } = await load();
    saved.steamId = STEAM_ID;
    expect(getAvailableModes()).not.toContain("steam");
    setSecretStored("steam", true);
    expect(getAvailableModes()).toContain("steam");
    saved.steamId = "123";
    expect(getAvailableModes()).not.toContain("steam");
  });

  it("offers Unraid only with a stored key and a usable server URL", async () => {
    const { getAvailableModes, setSecretStored } = await load();
    setSecretStored("unraid", true);
    expect(getAvailableModes()).not.toContain("unraid");
    saved.unraidUrl = "192.168.1.10";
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
    saved.piholeUrl = "http://192.168.1.53/admin/";
    expect(getAvailableModes()).toContain("pihole");
    setSecretStored("pihole", false);
    expect(getAvailableModes()).not.toContain("pihole");
  });
});

describe("getAvailableModes (AdGuard Home)", () => {
  it("offers AdGuard Home with a usable address, also without a login", async () => {
    const { getAvailableModes } = await load();
    expect(getAvailableModes()).not.toContain("adguardhome");
    saved.adguardhomeUrl = "http://192.168.1.2:3000/login.html";
    expect(getAvailableModes()).toContain("adguardhome");
    saved.adguardhomeUrl = "ftp://x";
    expect(getAvailableModes()).not.toContain("adguardhome");
  });
});

describe("getAvailableModes (Uptime Kuma)", () => {
  it("offers Uptime Kuma with the address of a status page", async () => {
    const { getAvailableModes } = await load();
    expect(getAvailableModes()).not.toContain("uptimekuma");
    saved.uptimekumaUrl = "http://kuma.example/status/home";
    expect(getAvailableModes()).toContain("uptimekuma");
    saved.uptimekumaUrl = "http://kuma.example/dashboard";
    expect(getAvailableModes()).not.toContain("uptimekuma");
  });
});

describe("getAvailableModes (Beszel)", () => {
  it("offers Beszel only with a stored login, a usable address and a server", async () => {
    const { getAvailableModes, setSecretStored } = await load();
    saved.beszel = { beszelUrl: "http://192.168.1.10:8090", beszelSystem: "abc123" };
    expect(getAvailableModes()).not.toContain("beszel");
    setSecretStored("beszel", true);
    expect(getAvailableModes()).toContain("beszel");
    saved.beszel = { beszelUrl: "http://192.168.1.10:8090", beszelSystem: "" };
    expect(getAvailableModes()).not.toContain("beszel");
    saved.beszel = { beszelUrl: "ftp://x", beszelSystem: "abc123" };
    expect(getAvailableModes()).not.toContain("beszel");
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
    saved.steamId = STEAM_ID;
    saved.unraidUrl = "nas.local";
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
    const { getAvailableModes } = await load();
    saved.steamId = STEAM_ID;
    saved.unraidUrl = "192.168.1.10";
    saved.piholeUrl = "192.168.1.53";
    saved.discordGuildId = "123456789012345678";
    const modes = getAvailableModes();
    for (const mode of ["steam", "openrouter", "unraid", "discord", "pihole"] as const) {
      expect(modes).not.toContain(mode);
    }
  });

  it("accepts a SteamID with spaces around it", async () => {
    const { getAvailableModes, setSecretStored } = await load();
    setSecretStored("steam", true);
    saved.steamId = ` ${STEAM_ID} `;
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
    saved.piholeUrl = "192.168.1.53";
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
