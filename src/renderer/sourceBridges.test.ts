import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type IpcChannel, IpcArgsSchemas } from "../shared/ipc";
import { TEMPLATE_MODES } from "../sources/names";
import { adguardhome } from "../sources/adguardhome/options/bridge";
import { beszel } from "../sources/beszel/options/bridge";
import { calendar } from "../sources/calendar/options/bridge";
import { clock } from "../sources/clock/options/bridge";
import { customapi } from "../sources/customapi/options/bridge";
import { discord } from "../sources/discord/options/bridge";
import { lhm } from "../sources/lhm/options/bridge";
import { mediaplayer } from "../sources/mediaplayer/options/bridge";
import { openrouter } from "../sources/openrouter/options/bridge";
import { pihole } from "../sources/pihole/options/bridge";
import { askSource, storeSecret } from "../sourcekit/options/cardBridge";
import { rss } from "../sources/rss/options/bridge";
import { steam } from "../sources/steam/options/bridge";
import { unraid } from "../sources/unraid/options/bridge";
import { uptimekuma } from "../sources/uptimekuma/options/bridge";
import { weather } from "../sources/weather/options/bridge";

type Bridge = Readonly<Record<string, (...args: never[]) => unknown>>;

/** The calls of every source to the main process. */
const BRIDGES: Readonly<Record<string, Bridge>> = {
  clock,
  steam,
  openrouter,
  unraid,
  weather,
  lhm,
  rss,
  calendar,
  discord,
  pihole,
  adguardhome,
  uptimekuma,
  beszel,
  customapi,
  mediaplayer,
};

const listeners = new Map<string, (...args: unknown[]) => void>();
const cardSources = {
  invoke: vi.fn(() => Promise.resolve("reply")),
  send: vi.fn(),
  on: vi.fn(
    (channel: string, callback: (...args: unknown[]) => void) => void listeners.set(channel, callback),
  ),
};
/** The channels the bridges use, for the channel contract. */
const channelsUsed = new Set<string>();

/**
 * Call a method of a bridge.
 * @param name the source
 * @param method the method
 * @param args its arguments
 * @returns what it returns
 */
function call(name: string, method: string, args: readonly unknown[]): unknown {
  return BRIDGES[name]![method]!(...(args as never[]));
}

beforeAll(() => vi.stubGlobal("window", { cardSources }));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => vi.clearAllMocks());

describe("request/response calls", () => {
  const cases: Array<[string, string, unknown[], string, unknown[]]> = [
    ["steam", "status", [], "steam:status", []],
    ["steam", "saveSecret", ["k"], "steam:saveSecret", ["k"]],
    ["steam", "clearSecret", [], "steam:clearSecret", []],
    ["steam", "start", ["id"], "steam:start", ["id"]],
    ["steam", "capture", [], "steam:capture", []],
    ["unraid", "status", [], "unraid:status", []],
    ["unraid", "saveSecret", ["k"], "unraid:saveSecret", ["k"]],
    ["unraid", "clearSecret", [], "unraid:clearSecret", []],
    ["unraid", "start", ["http://x"], "unraid:start", ["http://x"]],
    ["unraid", "capture", [], "unraid:capture", []],
    ["adguardhome", "status", [], "adguardhome:status", []],
    ["adguardhome", "saveSecret", ["u", "p"], "adguardhome:saveSecret", ["u", "p"]],
    ["adguardhome", "clearSecret", [], "adguardhome:clearSecret", []],
    ["adguardhome", "start", ["http://x"], "adguardhome:start", ["http://x"]],
    ["adguardhome", "capture", [], "adguardhome:capture", []],
    [
      "uptimekuma",
      "start",
      ["http://kuma.example/status/home", 78, 140, "dark"],
      "uptimekuma:start",
      ["http://kuma.example/status/home", 78, 140, "dark"],
    ],
    ["uptimekuma", "capture", [], "uptimekuma:capture", []],
    ["beszel", "status", [], "beszel:status", []],
    ["beszel", "saveSecret", ["u", "p"], "beszel:saveSecret", ["u", "p"]],
    ["beszel", "clearSecret", [], "beszel:clearSecret", []],
    [
      "beszel",
      "start",
      ["http://hub.example:8090", "abc123", 132, 5, "dark", ["cpu", "systems"], true],
      "beszel:start",
      ["http://hub.example:8090", "abc123", 132, 5, "dark", ["cpu", "systems"], true],
    ],
    ["beszel", "capture", [], "beszel:capture", []],
    ["customapi", "status", [], "customapi:status", []],
    [
      "customapi",
      "change",
      [{ action: "remove", id: "main" }],
      "customapi:change",
      [{ action: "remove", id: "main" }],
    ],
    ["customapi", "sample", ["main", null], "customapi:sample", ["main", null]],
    ["customapi", "start", ["main", {}, 78, 140, "dark"], "customapi:start", ["main", {}, 78, 140, "dark"]],
    ["customapi", "capture", [], "customapi:capture", []],
    [
      "weather",
      "start",
      [1, 2, "Europe/Berlin", "Berlin"],
      "weather:start",
      [1, 2, "Europe/Berlin", "Berlin"],
    ],
    ["weather", "capture", [], "weather:capture", []],
    ["lhm", "status", [], "lhm:status", []],
    ["lhm", "saveSecret", ["u", "p"], "lhm:saveSecret", ["u", "p"]],
    ["lhm", "clearSecret", [], "lhm:clearSecret", []],
    [
      "lhm",
      "start",
      ["localhost", 8085, 132, 5, "dark", ["cpu", "ram"], true],
      "lhm:start",
      ["localhost", 8085, 132, 5, "dark", ["cpu", "ram"], true],
    ],
    ["lhm", "capture", [], "lhm:capture", []],
    [
      "rss",
      "start",
      [["https://a.example/feed"], 21, 150, "dark", 60],
      "rss:start",
      [["https://a.example/feed"], 21, 150, "dark", 60],
    ],
    ["rss", "capture", [], "rss:capture", []],
    ["calendar", "start", [[], 107, 236, "dark"], "calendar:start", [[], 107, 236, "dark"]],
    ["calendar", "capture", [], "calendar:capture", []],
    ["discord", "status", [], "discord:status", []],
    ["discord", "saveSecret", ["a.b.c"], "discord:saveSecret", ["a.b.c"]],
    ["discord", "clearSecret", [], "discord:clearSecret", []],
    ["discord", "start", ["123456789012345678", ""], "discord:start", ["123456789012345678", ""]],
    ["discord", "capture", [], "discord:capture", []],
    ["openrouter", "status", [], "openrouter:status", []],
    ["openrouter", "saveSecret", ["sk-or-v1-secret"], "openrouter:saveSecret", ["sk-or-v1-secret"]],
    ["openrouter", "clearSecret", [], "openrouter:clearSecret", []],
    ["openrouter", "start", [25], "openrouter:start", [25]],
    ["openrouter", "start", [null], "openrouter:start", [null]],
    ["openrouter", "capture", [], "openrouter:capture", []],
    ["pihole", "status", [], "pihole:status", []],
    ["pihole", "saveSecret", ["secret"], "pihole:saveSecret", ["secret"]],
    ["pihole", "clearSecret", [], "pihole:clearSecret", []],
    ["pihole", "start", ["http://pi.hole"], "pihole:start", ["http://pi.hole"]],
    ["pihole", "capture", [], "pihole:capture", []],
    ["mediaplayer", "start", [], "mediaplayer:start", []],
    ["mediaplayer", "capture", [], "mediaplayer:capture", []],
    ["clock", "start", [12, 141, true], "clock:start", [12, 141, true]],
    ["clock", "capture", [], "clock:capture", []],
  ];

  it.each(cases)("%s.%s invokes %s", async (name, method, args, channel, sent) => {
    await expect(call(name, method, args)).resolves.toBe("reply");
    expect(cardSources.invoke).toHaveBeenCalledWith(channel, ...sent);
    channelsUsed.add(channel);
  });
});

describe("one-way messages", () => {
  const cases: Array<[string, string, unknown[], string, unknown[]]> = [
    ["steam", "stop", [], "steam:stop", []],
    ["unraid", "stop", [], "unraid:stop", []],
    ["weather", "stop", [], "weather:stop", []],
    ["lhm", "stop", [], "lhm:stop", []],
    ["lhm", "setStyle", [10, 20, "light"], "lhm:setStyle", [10, 20, "light"]],
    ["lhm", "setLayout", [["gpu", "cpu"]], "lhm:setLayout", [["gpu", "cpu"]]],
    ["lhm", "setHistory", [true], "lhm:setHistory", [true]],
    ["rss", "stop", [], "rss:stop", []],
    ["rss", "setStyle", [10, 20, "light"], "rss:setStyle", [10, 20, "light"]],
    ["rss", "setPageSeconds", [100], "rss:setPageSeconds", [100]],
    ["calendar", "stop", [], "calendar:stop", []],
    ["calendar", "setStyle", [10, 20, "light"], "calendar:setStyle", [10, 20, "light"]],
    ["discord", "stop", [], "discord:stop", []],
    ["openrouter", "stop", [], "openrouter:stop", []],
    ["pihole", "stop", [], "pihole:stop", []],
    ["adguardhome", "stop", [], "adguardhome:stop", []],
    ["uptimekuma", "stop", [], "uptimekuma:stop", []],
    ["uptimekuma", "setStyle", [10, 20, "light"], "uptimekuma:setStyle", [10, 20, "light"]],
    ["beszel", "stop", [], "beszel:stop", []],
    ["beszel", "setStyle", [10, 20, "light"], "beszel:setStyle", [10, 20, "light"]],
    ["beszel", "setLayout", [["gpu", "cpu"]], "beszel:setLayout", [["gpu", "cpu"]]],
    ["beszel", "setHistory", [true], "beszel:setHistory", [true]],
    ["customapi", "stop", [], "customapi:stop", []],
    ["customapi", "setStyle", [10, 20, "light"], "customapi:setStyle", [10, 20, "light"]],
    ["mediaplayer", "stop", [], "mediaplayer:stop", []],
    ["mediaplayer", "watch", [true], "mediaplayer:watch", [true]],
    ["clock", "stop", [], "clock:stop", []],
    ["clock", "setStyle", [12, 141, true], "clock:setStyle", [12, 141, true]],
  ];

  it.each(cases)("%s.%s sends %s", (name, method, args, channel, sent) => {
    call(name, method, args);
    expect(cardSources.send).toHaveBeenCalledWith(channel, ...sent);
    channelsUsed.add(channel);
  });
});

describe("events from the main process", () => {
  it.each(TEMPLATE_MODES)("%s forwards its painted signal", (name) => {
    const callback = vi.fn();
    call(name, "onRendered", [callback]);
    listeners.get(`${name}:rendered`)!("ignored");
    expect(callback).toHaveBeenCalledWith();
  });

  it.each(TEMPLATE_MODES)("%s forwards its connection flag as a boolean", (name) => {
    const callback = vi.fn();
    call(name, "onConnected", [callback]);
    listeners.get(`${name}:connected`)!(true);
    listeners.get(`${name}:connected`)!("yes");
    expect(callback.mock.calls).toEqual([[true], [false]]);
  });

  it("forwards the playback flag of the media player as a boolean", () => {
    const callback = vi.fn();
    mediaplayer.onPlaying(callback);
    listeners.get("mediaplayer:playing")!(true);
    listeners.get("mediaplayer:playing")!("yes");
    expect(callback.mock.calls).toEqual([[true], [false]]);
  });
});

describe("a question of a form", () => {
  it.each<[IpcChannel, readonly unknown[]]>([
    ["rss:check", ["https://a.example/feed"]],
    ["weather:search", ["Berlin"]],
    ["calendar:add", ["https://a.example/c.ics", []]],
    ["calendar:import", ["a.ics", "x", []]],
    ["calendar:remove", ["a".repeat(32)]],
    ["beszel:systems", ["http://hub.example:8090"]],
    ["discord:guilds", []],
    ["discord:channels", ["123456789012345678"]],
  ])("goes to %s and returns the answer", async (channel, args) => {
    expect(await askSource(channel, args)).toBe("reply");
    expect(cardSources.invoke).toHaveBeenLastCalledWith(channel, ...args);
    channelsUsed.add(channel);
  });
});

describe("the channel contract", () => {
  it("uses every channel of the card sources and no other", () => {
    const declared = Object.keys(IpcArgsSchemas).filter((channel) =>
      TEMPLATE_MODES.some((name) => channel.startsWith(`${name}:`)),
    );
    expect([...channelsUsed].toSorted()).toEqual(declared.toSorted());
  });
});

it("stores a secret on the channel the check of the form named", async () => {
  await storeSecret({ channel: "pihole:saveSecret", args: ["secret"] });
  expect(cardSources.invoke).toHaveBeenLastCalledWith("pihole:saveSecret", "secret");
});
