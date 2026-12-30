import { describe, expect, it } from "vitest";
import { pathOf, valuesSetup } from "../sources/customapi/testData";
import {
  GalleryFolderSchema,
  LogLevelSchema,
  parseIpcArgs,
  tryParseIpcArgs,
  WebsiteCaptureResultSchema,
} from "./ipc";
import { TURING_USB_MODELS } from "./display/usb/turingUsbModels";

describe("parseIpcArgs", () => {
  it("returns the typed tuple for valid arguments", () => {
    expect(parseIpcArgs("website:load", ["https://example.com", 0, 800])).toEqual([
      "https://example.com",
      0,
      800,
    ]);
    expect(parseIpcArgs("gallery:readImage", ["C:/Bilder/a.png"])).toEqual(["C:/Bilder/a.png"]);
    expect(parseIpcArgs("website:capture", [])).toEqual([]);
    expect(parseIpcArgs("website:setup", ["https://example.com", 0, 0])).toEqual([
      "https://example.com",
      0,
      0,
    ]);
  });

  it("rejects wrong types, missing and extra arguments", () => {
    expect(() => parseIpcArgs("website:load", [42, 0, 0])).toThrow('"website:load"');
    expect(() => parseIpcArgs("website:load", ["https://example.com", 0])).toThrow();
    expect(() => parseIpcArgs("website:capture", ["unexpected"])).toThrow();
    expect(() => parseIpcArgs("website:setup", [])).toThrow();
    expect(() => parseIpcArgs("website:setup", ["https://example.com"])).toThrow();
    expect(() => parseIpcArgs("website:setup", ["https://example.com", 0, 0, 0])).toThrow();
  });

  it("enforces bounds (scroll offsets, path and URL length)", () => {
    expect(() => parseIpcArgs("website:load", ["https://example.com", -1, 0])).toThrow();
    expect(() => parseIpcArgs("website:load", ["https://example.com", 0.5, 0])).toThrow();
    expect(() => parseIpcArgs("website:load", ["https://example.com", 0, 1_000_001])).toThrow();
    expect(parseIpcArgs("website:load", ["https://example.com", 0, 1_000_000])).toHaveLength(3);
    expect(() => parseIpcArgs("website:load", ["x".repeat(2049), 0, 0])).toThrow();
    expect(() => parseIpcArgs("website:setup", ["x".repeat(2049), 0, 0])).toThrow();
    expect(() => parseIpcArgs("website:setup", ["https://example.com", 0, Number.NaN])).toThrow();
    expect(() => parseIpcArgs("gallery:useFolder", [""])).toThrow();
    expect(() => parseIpcArgs("gallery:useFolder", ["a".repeat(4097)])).toThrow();
  });
});

describe("tryParseIpcArgs", () => {
  it("returns the tuple for valid fire-and-forget messages", () => {
    expect(tryParseIpcArgs("log:append", ["warn", "hello"])).toEqual(["warn", "hello"]);
    expect(tryParseIpcArgs("view:setLayoutSize", [600, 1024, false])).toEqual([600, 1024, false]);
    for (const { native } of TURING_USB_MODELS.values()) {
      const size = [native.width, native.height, false];
      expect(tryParseIpcArgs("view:setLayoutSize", size)).toEqual(size);
    }
    expect(tryParseIpcArgs("app:settings-ready", [])).toEqual([]);
    const report = [
      ["test", "customapi:main"],
      "customapi:main",
      [{ mode: "customapi:main", name: "Solar" }],
    ];
    expect(tryParseIpcArgs("tray:modes", report)).toEqual(report);
  });

  it("returns null for invalid messages instead of throwing", () => {
    expect(tryParseIpcArgs("log:append", ["fatal", "hello"])).toBeNull();
    expect(tryParseIpcArgs("log:append", ["info", "x".repeat(4097)])).toBeNull();
    expect(tryParseIpcArgs("app:settings-ready", ["yes"])).toBeNull();
    expect(tryParseIpcArgs("tray:modes", [["hologram"], "test", []])).toBeNull();
    expect(tryParseIpcArgs("tray:modes", [["test"], "hologram", []])).toBeNull();
    expect(tryParseIpcArgs("tray:modes", ["test", "test", []])).toBeNull();
    expect(tryParseIpcArgs("tray:modes", [["test"], "test", [{ mode: "test", name: "x" }]])).toBeNull();
  });
});

describe("steam channels", () => {
  const key = "0123456789abcdef0123456789ABCDEF";
  const id = "76561198000000000";

  it("accepts a well-formed API key and SteamID64", () => {
    expect(parseIpcArgs("steam:saveSecret", [key])).toEqual([key]);
    expect(parseIpcArgs("steam:start", [id])).toEqual([id]);
    expect(parseIpcArgs("steam:status", [])).toEqual([]);
    expect(tryParseIpcArgs("template:rendered", [])).toEqual([]);
  });

  it("rejects malformed keys and IDs", () => {
    expect(() => parseIpcArgs("steam:saveSecret", ["short"])).toThrow('"steam:saveSecret"');
    expect(() => parseIpcArgs("steam:saveSecret", [`${key}0`])).toThrow();
    expect(() => parseIpcArgs("steam:start", ["1234"])).toThrow();
    expect(() => parseIpcArgs("steam:start", [`${id}x`])).toThrow();
    expect(tryParseIpcArgs("steam:stop", ["extra"])).toBeNull();
  });
});

describe("unraid channels", () => {
  const key = "0123456789abcdef0123456789ABCDEF";

  it("accepts a well-formed API key and a server URL text", () => {
    expect(parseIpcArgs("unraid:saveSecret", [key])).toEqual([key]);
    expect(parseIpcArgs("unraid:start", ["http://tower.local"])).toEqual(["http://tower.local"]);
    expect(parseIpcArgs("unraid:status", [])).toEqual([]);
    expect(parseIpcArgs("unraid:clearSecret", [])).toEqual([]);
    expect(parseIpcArgs("unraid:capture", [])).toEqual([]);
    expect(tryParseIpcArgs("unraid:stop", [])).toEqual([]);
  });

  it("rejects malformed keys, oversized or non-string URLs and wrong argument counts", () => {
    expect(() => parseIpcArgs("unraid:saveSecret", ["short"])).toThrow('"unraid:saveSecret"');
    expect(() => parseIpcArgs("unraid:saveSecret", ["has space in the key"])).toThrow();
    expect(() => parseIpcArgs("unraid:saveSecret", ["k".repeat(257)])).toThrow();
    expect(() => parseIpcArgs("unraid:start", ["h".repeat(2049)])).toThrow();
    expect(() => parseIpcArgs("unraid:start", [42])).toThrow();
    expect(() => parseIpcArgs("unraid:start", [])).toThrow();
    expect(tryParseIpcArgs("unraid:stop", ["extra"])).toBeNull();
  });
});

describe("lhm channels", () => {
  it("accepts a login, an endpoint with colours and the plain channels", () => {
    expect(parseIpcArgs("lhm:saveSecret", ["admin", "pa ss:wörd"])).toEqual(["admin", "pa ss:wörd"]);
    expect(parseIpcArgs("lhm:start", ["localhost", 8085, 132, 7, "dark", ["cpu", "gpu"], true])).toEqual([
      "localhost",
      8085,
      132,
      7,
      "dark",
      ["cpu", "gpu"],
      true,
    ]);
    expect(parseIpcArgs("lhm:start", ["192.168.1.20", 1, 0, 7, "light", ["drives"], false])).toHaveLength(7);
    expect(
      parseIpcArgs("lhm:start", ["https://lhm.example.lan", 443, 0, 7, "dark", ["ram"], false]),
    ).toHaveLength(7);
    // Duplicate cards from a tampered payload collapse.
    expect(parseIpcArgs("lhm:start", ["localhost", 8085, 0, 7, "dark", ["cpu", "cpu"], false])[5]).toEqual([
      "cpu",
    ]);
    expect(tryParseIpcArgs("lhm:setLayout", [["gpu", "ram", "cpu", "drives"]])).toEqual([
      ["gpu", "ram", "cpu", "drives"],
    ]);
    expect(tryParseIpcArgs("lhm:setHistory", [true])).toEqual([true]);
    expect(tryParseIpcArgs("lhm:setHistory", [false])).toEqual([false]);
    expect(parseIpcArgs("lhm:status", [])).toEqual([]);
    expect(parseIpcArgs("lhm:clearSecret", [])).toEqual([]);
    expect(parseIpcArgs("lhm:capture", [])).toEqual([]);
    expect(tryParseIpcArgs("lhm:setStyle", [255, 3, "light"])).toEqual([255, 3, "light"]);
    expect(tryParseIpcArgs("lhm:stop", [])).toEqual([]);
  });

  it("rejects bad logins, ports, colours and argument counts", () => {
    expect(() => parseIpcArgs("lhm:saveSecret", ["ad:min", "x"])).toThrow('"lhm:saveSecret"');
    expect(() => parseIpcArgs("lhm:saveSecret", ["admin", ""])).toThrow();
    expect(() => parseIpcArgs("lhm:saveSecret", ["", "x"])).toThrow();
    expect(() => parseIpcArgs("lhm:saveSecret", ["admin", "line\nbreak"])).toThrow();
    expect(() => parseIpcArgs("lhm:saveSecret", ["admin", "p".repeat(257)])).toThrow();
    const cards = ["cpu"];
    expect(() => parseIpcArgs("lhm:start", ["h".repeat(263), 8085, 0, 7, "dark", cards, false])).toThrow();
    for (const port of [0, 65536, 80.5, "8085"]) {
      expect(() => parseIpcArgs("lhm:start", ["localhost", port, 0, 7, "dark", cards, false])).toThrow();
    }
    expect(() => parseIpcArgs("lhm:start", ["localhost", 8085, 256, 7, "dark", cards, false])).toThrow();
    expect(() => parseIpcArgs("lhm:start", ["localhost", 8085, 0, 7, "neon", cards, false])).toThrow();
    expect(() => parseIpcArgs("lhm:start", ["localhost", 8085, 0, 7, "dark"])).toThrow();
    expect(() => parseIpcArgs("lhm:start", ["localhost", 8085, 0, 7, "dark", cards])).toThrow();
    expect(() => parseIpcArgs("lhm:start", ["localhost", 8085, 0, 7, "dark", cards, "yes"])).toThrow();
    expect(tryParseIpcArgs("lhm:setHistory", ["yes"])).toBeNull();
    expect(tryParseIpcArgs("lhm:setHistory", [])).toBeNull();
    expect(() => parseIpcArgs("lhm:start", ["localhost", 8085, 0, 7, "dark", [], false])).toThrow();
    expect(() => parseIpcArgs("lhm:start", ["localhost", 8085, 0, 7, "dark", ["storage"], false])).toThrow();
    expect(() => parseIpcArgs("lhm:start", ["localhost", 8085])).toThrow();
    expect(tryParseIpcArgs("lhm:setLayout", [[]])).toBeNull();
    expect(tryParseIpcArgs("lhm:setLayout", [["cpu", "gpu", "ram", "drives", "cpu"]])).toBeNull();
    expect(tryParseIpcArgs("lhm:setLayout", ["cpu"])).toBeNull();
    expect(tryParseIpcArgs("lhm:setStyle", [-1, 3, "dark"])).toBeNull();
    expect(tryParseIpcArgs("lhm:setStyle", [3, 256, "dark"])).toBeNull();
    expect(tryParseIpcArgs("lhm:setStyle", [3, "dark"])).toBeNull();
    expect(tryParseIpcArgs("lhm:stop", ["extra"])).toBeNull();
  });
});

describe("calendar channels", () => {
  const id = "0123456789abcdef0123456789abcdef";
  const entry = { id, kind: "url", name: "Family" };

  it("accepts an address or a file with the listed calendars, and a list to start", () => {
    const add = ["https://a.example/c.ics", [id]];
    expect(parseIpcArgs("calendar:add", add)).toEqual(add);
    expect(parseIpcArgs("calendar:import", ["a.ics", "BEGIN:VCALENDAR", []])).toHaveLength(3);
    expect(parseIpcArgs("calendar:remove", [id])).toEqual([id]);
    expect(parseIpcArgs("calendar:start", [[entry, entry], 1, 2, "dark"])).toEqual([[entry], 1, 2, "dark"]);
    expect(tryParseIpcArgs("calendar:setStyle", [255, 3, "light"])).toEqual([255, 3, "light"]);
  });

  it("refuses an id that could be part of a path, texts that are too long and an empty list", () => {
    for (const bad of ["../secret", id.toUpperCase(), `${id}0`, ""]) {
      expect(() => parseIpcArgs("calendar:remove", [bad])).toThrow('"calendar:remove"');
      expect(() => parseIpcArgs("calendar:add", ["https://a.example/", [bad]])).toThrow();
      expect(() => parseIpcArgs("calendar:start", [[{ ...entry, id: bad }], 1, 2, "dark"])).toThrow();
    }
    expect(() => parseIpcArgs("calendar:add", ["a".repeat(2049), []])).toThrow();
    expect(() => parseIpcArgs("calendar:add", ["a", Array.from({ length: 9 }, () => id)])).toThrow();
    expect(() => parseIpcArgs("calendar:import", ["a".repeat(261), "x", []])).toThrow();
    expect(() => parseIpcArgs("calendar:import", ["a", "x".repeat(2 * 1024 * 1024 + 1), []])).toThrow();
    expect(() => parseIpcArgs("calendar:start", [[], 1, 2, "dark"])).toThrow();
    expect(tryParseIpcArgs("calendar:setStyle", [256, 3, "dark"])).toBeNull();
  });
});

describe("rss channels", () => {
  it("accepts an address to check, the feed list with the colours and the plain channels", () => {
    expect(parseIpcArgs("rss:check", ["https://a.example/feed"])).toEqual(["https://a.example/feed"]);
    expect(parseIpcArgs("rss:start", [["https://a.example/feed"], 21, 7, "dark", 100])).toEqual([
      ["https://a.example/feed"],
      21,
      7,
      "dark",
      100,
    ]);
    expect(tryParseIpcArgs("rss:setPageSeconds", [60])).toEqual([60]);
    expect(tryParseIpcArgs("rss:setStyle", [255, 3, "light"])).toEqual([255, 3, "light"]);
    expect(parseIpcArgs("rss:capture", [])).toEqual([]);
    expect(tryParseIpcArgs("rss:stop", [])).toEqual([]);
  });

  it("refuses malformed arguments", () => {
    expect(() => parseIpcArgs("rss:check", [])).toThrow('"rss:check"');
    expect(() => parseIpcArgs("rss:check", ["a".repeat(2049)])).toThrow();
    expect(() => parseIpcArgs("rss:start", [[], 0, 7, "dark", 30])).toThrow();
    expect(() =>
      parseIpcArgs("rss:start", [Array.from({ length: 9 }, () => "https://a.example/"), 0, 7, "dark", 30]),
    ).toThrow();
    expect(() => parseIpcArgs("rss:start", [["https://a.example/"], 256, 7, "dark", 30])).toThrow();
    expect(() => parseIpcArgs("rss:start", [["https://a.example/"], 0, 7, "neon", 30])).toThrow();
    expect(() => parseIpcArgs("rss:start", [["https://a.example/"], 0, 7, "dark", 45])).toThrow();
    expect(() => parseIpcArgs("rss:start", [["https://a.example/"], 0, 7, "dark"])).toThrow();
    expect(() => parseIpcArgs("rss:start", ["https://a.example/", 0, 7, "dark", 30])).toThrow();
    expect(tryParseIpcArgs("rss:setPageSeconds", [45])).toBeNull();
    expect(tryParseIpcArgs("rss:setStyle", [-1, 3, "dark"])).toBeNull();
    expect(tryParseIpcArgs("rss:setStyle", [3, 256, "dark"])).toBeNull();
    expect(tryParseIpcArgs("rss:setStyle", [3, "dark"])).toBeNull();
    expect(tryParseIpcArgs("rss:stop", ["extra"])).toBeNull();
  });
});

describe("openrouter channels", () => {
  const key = `sk-or-v1-${"a".repeat(64)}`;

  it("accepts a key, a budget or none, and the plain channels", () => {
    expect(parseIpcArgs("openrouter:saveSecret", [key])).toEqual([key]);
    expect(parseIpcArgs("openrouter:start", [25])).toEqual([25]);
    expect(parseIpcArgs("openrouter:start", [24.5])).toEqual([24.5]);
    expect(parseIpcArgs("openrouter:start", [null])).toEqual([null]);
    for (const channel of ["status", "clearSecret", "capture"] as const) {
      expect(parseIpcArgs(`openrouter:${channel}`, [])).toEqual([]);
    }
    expect(tryParseIpcArgs("openrouter:stop", [])).toEqual([]);
  });

  it("refuses malformed keys and budgets", () => {
    expect(() => parseIpcArgs("openrouter:saveSecret", [""])).toThrow();
    expect(() => parseIpcArgs("openrouter:saveSecret", ["sk-ant-0123456789abcdef0123"])).toThrow();
    expect(() => parseIpcArgs("openrouter:saveSecret", [`${key}\nX-Evil: 1`])).toThrow();
    expect(() => parseIpcArgs("openrouter:saveSecret", [`${key} `])).toThrow();
    expect(() => parseIpcArgs("openrouter:start", [0])).toThrow();
    expect(() => parseIpcArgs("openrouter:start", [-5])).toThrow();
    expect(() => parseIpcArgs("openrouter:start", [1_000_001])).toThrow();
    expect(() => parseIpcArgs("openrouter:start", [Number.NaN])).toThrow();
    expect(() => parseIpcArgs("openrouter:start", ["25"])).toThrow();
    expect(() => parseIpcArgs("openrouter:start", [])).toThrow();
    expect(tryParseIpcArgs("openrouter:stop", ["extra"])).toBeNull();
  });
});

describe("pihole channels", () => {
  it("accepts a password, an address and the plain channels", () => {
    expect(parseIpcArgs("pihole:saveSecret", ["pässword with space"])).toEqual(["pässword with space"]);
    expect(parseIpcArgs("pihole:start", ["http://192.168.1.53/admin/"])).toEqual([
      "http://192.168.1.53/admin/",
    ]);
    for (const channel of ["status", "clearSecret", "capture"] as const) {
      expect(parseIpcArgs(`pihole:${channel}`, [])).toEqual([]);
    }
    expect(tryParseIpcArgs("pihole:stop", [])).toEqual([]);
  });

  it("refuses malformed passwords and addresses", () => {
    expect(() => parseIpcArgs("pihole:saveSecret", [""])).toThrow();
    expect(() => parseIpcArgs("pihole:saveSecret", ["line\nbreak"])).toThrow();
    expect(() => parseIpcArgs("pihole:saveSecret", ["x".repeat(257)])).toThrow();
    expect(() => parseIpcArgs("pihole:start", ["h".repeat(2049)])).toThrow();
    expect(() => parseIpcArgs("pihole:start", [])).toThrow();
    expect(tryParseIpcArgs("pihole:stop", ["extra"])).toBeNull();
  });
});

describe("mediaplayer channels", () => {
  it("accepts the plain channels and the view bounds", () => {
    for (const channel of ["start", "capture"] as const) {
      expect(parseIpcArgs(`mediaplayer:${channel}`, [])).toEqual([]);
    }
    expect(tryParseIpcArgs("mediaplayer:stop", [])).toEqual([]);
  });

  it("refuses arguments", () => {
    expect(() => parseIpcArgs("mediaplayer:start", ["extra"])).toThrow();
    expect(tryParseIpcArgs("mediaplayer:stop", ["extra"])).toBeNull();
  });

  it("takes exactly one flag for the playback report", () => {
    expect(tryParseIpcArgs("mediaplayer:watch", [true])).toEqual([true]);
    expect(tryParseIpcArgs("mediaplayer:watch", [false])).toEqual([false]);
    expect(tryParseIpcArgs("mediaplayer:watch", [])).toBeNull();
    expect(tryParseIpcArgs("mediaplayer:watch", ["true"])).toBeNull();
    expect(tryParseIpcArgs("mediaplayer:watch", [true, true])).toBeNull();
  });
});

describe("clock channels", () => {
  it("accepts the two accent positions, the plain channels and the view bounds", () => {
    expect(parseIpcArgs("clock:start", [12, 141, false])).toEqual([12, 141, false]);
    expect(parseIpcArgs("clock:start", [0, 255, true])).toEqual([0, 255, true]);
    expect(tryParseIpcArgs("clock:setStyle", [3, 200, true])).toEqual([3, 200, true]);
    expect(parseIpcArgs("clock:capture", [])).toEqual([]);
    expect(tryParseIpcArgs("clock:stop", [])).toEqual([]);
  });

  it("refuses positions off the slider, missing or extra arguments", () => {
    expect(() => parseIpcArgs("clock:start", [256, 0, false])).toThrow();
    expect(() => parseIpcArgs("clock:start", [0, -1, false])).toThrow();
    expect(() => parseIpcArgs("clock:start", [1.5, 0, false])).toThrow();
    expect(() => parseIpcArgs("clock:start", ["12", 0, false])).toThrow();
    expect(() => parseIpcArgs("clock:start", [12, 141])).toThrow();
    expect(() => parseIpcArgs("clock:start", [12, 141, 1])).toThrow();
    expect(tryParseIpcArgs("clock:setStyle", [12, 141, 7])).toBeNull();
    expect(tryParseIpcArgs("clock:setStyle", [12, 141, false, 7])).toBeNull();
    expect(tryParseIpcArgs("clock:setStyle", [12, null, false])).toBeNull();
    expect(tryParseIpcArgs("clock:stop", ["extra"])).toBeNull();
  });
});

describe("discord channels", () => {
  const GUILD = "123456789012345678";
  const TOKEN = `${"M".repeat(26)}.${"G".repeat(6)}.${"x".repeat(38)}`;

  it("accepts a token, IDs and the plain channels", () => {
    expect(parseIpcArgs("discord:saveSecret", [TOKEN])).toEqual([TOKEN]);
    expect(parseIpcArgs("discord:channels", [GUILD])).toEqual([GUILD]);
    expect(parseIpcArgs("discord:start", [GUILD, ""])).toEqual([GUILD, ""]);
    expect(parseIpcArgs("discord:start", [GUILD, "223456789012345678"])).toEqual([
      GUILD,
      "223456789012345678",
    ]);
    for (const channel of ["status", "clearSecret", "guilds", "capture"] as const) {
      expect(parseIpcArgs(`discord:${channel}`, [])).toEqual([]);
    }
    expect(tryParseIpcArgs("discord:stop", [])).toEqual([]);
  });

  it("refuses malformed tokens and IDs", () => {
    expect(() => parseIpcArgs("discord:saveSecret", ["not a token"])).toThrow();
    expect(() => parseIpcArgs("discord:saveSecret", [`${TOKEN}.${"x".repeat(300)}`])).toThrow();
    expect(() => parseIpcArgs("discord:channels", ["../guilds"])).toThrow();
    expect(() => parseIpcArgs("discord:start", [GUILD])).toThrow();
    expect(() => parseIpcArgs("discord:start", ["", ""])).toThrow();
    expect(() => parseIpcArgs("discord:start", [GUILD, "general"])).toThrow();
    expect(tryParseIpcArgs("discord:stop", ["extra"])).toBeNull();
  });
});

describe("weather channels", () => {
  it("accepts a search term, a place and the plain channels", () => {
    expect(parseIpcArgs("weather:search", ["Berlin"])).toEqual(["Berlin"]);
    expect(parseIpcArgs("weather:search", ["  Ab  "])).toEqual(["Ab"]);
    expect(parseIpcArgs("weather:start", [52.52, 13.41, "Europe/Berlin", "Berlin"])).toEqual([
      52.52,
      13.41,
      "Europe/Berlin",
      "Berlin",
    ]);
    expect(parseIpcArgs("weather:start", [-90, 180, "UTC", "n".repeat(40)])).toHaveLength(4);
    expect(parseIpcArgs("weather:capture", [])).toEqual([]);
    expect(tryParseIpcArgs("weather:stop", [])).toEqual([]);
  });

  it("rejects bad search terms and wrong argument shapes of the search", () => {
    for (const args of [[], [""], ["a"], ["   "], ["a".repeat(81)], [5], ["Ab", "extra"]]) {
      expect(tryParseIpcArgs("weather:search", args)).toBeNull();
    }
    expect(() => parseIpcArgs("weather:search", ["x"])).toThrow('"weather:search"');
  });

  it("rejects out-of-range coordinates, unknown or hostile zones, bad names and wrong argument shapes", () => {
    const zone = "Europe/Berlin";
    expect(() => parseIpcArgs("weather:start", [90.1, 0, zone, "A"])).toThrow('"weather:start"');
    expect(() => parseIpcArgs("weather:start", [-90.1, 0, zone, "A"])).toThrow();
    expect(() => parseIpcArgs("weather:start", [0, 180.1, zone, "A"])).toThrow();
    expect(() => parseIpcArgs("weather:start", [0, -180.1, zone, "A"])).toThrow();
    expect(() => parseIpcArgs("weather:start", [Number.NaN, 0, zone, "A"])).toThrow();
    expect(() => parseIpcArgs("weather:start", ["52.5", 13, zone, "A"])).toThrow();
    expect(() => parseIpcArgs("weather:start", [52, 13, "auto", "A"])).toThrow();
    expect(() => parseIpcArgs("weather:start", [52, 13, "Mars/Olympus", "A"])).toThrow();
    expect(() => parseIpcArgs("weather:start", [52, 13, "UTC&latitude=1", "A"])).toThrow();
    expect(() => parseIpcArgs("weather:start", [52, 13, 5, "A"])).toThrow();
    expect(() => parseIpcArgs("weather:start", [52, 13, zone, ""])).toThrow();
    expect(() => parseIpcArgs("weather:start", [52, 13, zone, "   "])).toThrow();
    expect(() => parseIpcArgs("weather:start", [52, 13, zone, "n".repeat(41)])).toThrow();
    expect(() => parseIpcArgs("weather:start", [52, 13, zone, 5])).toThrow();
    expect(() => parseIpcArgs("weather:start", [52, 13, zone])).toThrow();
    expect(tryParseIpcArgs("weather:stop", ["extra"])).toBeNull();
  });
});

describe("LogLevelSchema", () => {
  it("accepts exactly the logger levels", () => {
    for (const level of ["debug", "info", "notice", "warn", "error"]) {
      expect(LogLevelSchema.safeParse(level).success).toBe(true);
    }
    expect(LogLevelSchema.safeParse("trace").success).toBe(false);
  });
});

describe("WebsiteCaptureResultSchema", () => {
  it("accepts an unchanged frame", () => {
    expect(WebsiteCaptureResultSchema.parse({ changed: false })).toEqual({ changed: false });
  });

  it("accepts a changed frame with bitmap data (also a Node Buffer)", () => {
    const data = new Uint8Array(4 * 2 * 2);
    const result = WebsiteCaptureResultSchema.parse({ changed: true, width: 2, height: 2, data });
    expect(result.changed && result.data).toBe(data);
    expect(
      WebsiteCaptureResultSchema.safeParse({ changed: true, width: 2, height: 2, data: Buffer.alloc(16) })
        .success,
    ).toBe(true);
  });

  it("rejects a changed frame without data or with invalid size", () => {
    expect(WebsiteCaptureResultSchema.safeParse({ changed: true, width: 2, height: 2 }).success).toBe(false);
    expect(
      WebsiteCaptureResultSchema.safeParse({ changed: true, width: 0, height: 2, data: new Uint8Array(0) })
        .success,
    ).toBe(false);
    expect(
      WebsiteCaptureResultSchema.safeParse({ changed: true, width: 2, height: 2, data: [0, 0, 0, 0] })
        .success,
    ).toBe(false);
  });

  it("rejects payloads without the discriminator", () => {
    expect(WebsiteCaptureResultSchema.safeParse({ width: 2 }).success).toBe(false);
    expect(WebsiteCaptureResultSchema.safeParse(null).success).toBe(false);
  });
});

describe("GalleryFolderSchema", () => {
  it("accepts a folder with image paths and rejects malformed entries", () => {
    expect(GalleryFolderSchema.safeParse({ folder: "C:/Bilder", files: ["C:/Bilder/a.png"] }).success).toBe(
      true,
    );
    expect(GalleryFolderSchema.safeParse({ folder: "C:/Bilder", files: [42] }).success).toBe(false);
  });
});

describe("customapi channels", () => {
  const setup = valuesSetup([{ label: "Power", path: pathOf("power"), display: { kind: "text" } }]);
  const text = JSON.stringify({ address: "http://api.example/", login: { type: "none" } });

  it("accept a setup, a stored connection and a typed one", () => {
    const start = ["main", setup, 0, 255, "dark", 0];
    expect(parseIpcArgs("customapi:start", start)).toEqual(start);
    expect(parseIpcArgs("customapi:sample", ["main", null, []])).toEqual(["main", null, []]);
    expect(parseIpcArgs("customapi:sample", ["main", text, ["a+"]])).toEqual(["main", text, ["a+"]]);
    const changes = [
      { action: "save", id: "main", isNew: true, setup, connection: text },
      { action: "save", id: "main", isNew: false, setup, connection: null },
      { action: "look", id: "main", hue: 0, hue2: 255, theme: "dark", useAppColors: true, roundSection: 2 },
      { action: "remove", id: "main" },
    ];
    for (const change of changes) expect(parseIpcArgs("customapi:change", [change])).toEqual([change]);
    expect(tryParseIpcArgs("customapi:setStyle", [255, 3, "light", 1])).toEqual([255, 3, "light", 1]);
  });

  it("refuse anything else", () => {
    expect(() =>
      parseIpcArgs("customapi:start", ["main", { ...setup, cards: [] }, 1, 2, "dark", 0]),
    ).toThrow();
    expect(() => parseIpcArgs("customapi:start", ["main", setup, 256, 2, "dark", 0])).toThrow();
    expect(() => parseIpcArgs("customapi:start", ["main", setup, 1, 2, "dark"])).toThrow();
    expect(() => parseIpcArgs("customapi:start", ["main", setup, 1, 2, "dark", 4])).toThrow();
    for (const id of ["../x", "MAIN", "0000000g", ""]) {
      expect(() => parseIpcArgs("customapi:start", [id, setup, 1, 2, "dark", 0])).toThrow();
      expect(() => parseIpcArgs("customapi:change", [{ action: "remove", id }])).toThrow();
    }
    expect(() => parseIpcArgs("customapi:sample", ["main", "http://api.example/", []])).toThrow();
    expect(() => parseIpcArgs("customapi:sample", ["main", null])).toThrow();
    expect(() => parseIpcArgs("customapi:sample", ["main", null, ["a".repeat(201)]])).toThrow();
    const save = { action: "save", id: "main", isNew: true, setup, connection: "" };
    expect(() => parseIpcArgs("customapi:change", [save])).toThrow();
    expect(() => parseIpcArgs("customapi:change", [{ action: "remove", id: "main", more: 1 }])).toThrow();
    expect(tryParseIpcArgs("customapi:setStyle", [1, -1, "dark", 0])).toBeNull();
  });
});

describe("uptimekuma channels", () => {
  it("accepts an address with the colours and the plain channels", () => {
    const start = ["http://192.168.1.10:3001/status/home", 0, 255, "dark"];
    expect(parseIpcArgs("uptimekuma:start", start)).toEqual(start);
    expect(tryParseIpcArgs("uptimekuma:setStyle", [255, 3, "light"])).toEqual([255, 3, "light"]);
    expect(parseIpcArgs("uptimekuma:capture", [])).toEqual([]);
    expect(tryParseIpcArgs("uptimekuma:stop", [])).toEqual([]);
  });

  it("refuses an address that is too long, colours out of range and extra arguments", () => {
    expect(() => parseIpcArgs("uptimekuma:start", ["h".repeat(2049), 1, 2, "dark"])).toThrow();
    expect(() => parseIpcArgs("uptimekuma:start", ["h", 256, 2, "dark"])).toThrow();
    expect(() => parseIpcArgs("uptimekuma:start", ["h", 1, 2, "neon"])).toThrow();
    expect(() => parseIpcArgs("uptimekuma:start", ["h"])).toThrow();
    expect(tryParseIpcArgs("uptimekuma:setStyle", [1, -1, "dark"])).toBeNull();
    expect(tryParseIpcArgs("uptimekuma:stop", ["extra"])).toBeNull();
  });
});

describe("adguardhome channels", () => {
  it("accepts a login, an address and the plain channels", () => {
    expect(parseIpcArgs("adguardhome:saveSecret", ["admin", "p:ä w"])).toEqual(["admin", "p:ä w"]);
    expect(parseIpcArgs("adguardhome:start", ["192.168.1.2:3000"])).toEqual(["192.168.1.2:3000"]);
    for (const channel of ["status", "clearSecret", "capture"] as const) {
      expect(parseIpcArgs(`adguardhome:${channel}`, [])).toEqual([]);
    }
    expect(tryParseIpcArgs("adguardhome:stop", [])).toEqual([]);
  });

  it("refuses malformed logins and addresses", () => {
    expect(() => parseIpcArgs("adguardhome:saveSecret", ["admin"])).toThrow();
    expect(() => parseIpcArgs("adguardhome:saveSecret", ["a:b", "pw"])).toThrow();
    expect(() => parseIpcArgs("adguardhome:saveSecret", ["admin", "line\nbreak"])).toThrow();
    expect(() => parseIpcArgs("adguardhome:start", ["h".repeat(2049)])).toThrow();
    expect(() => parseIpcArgs("adguardhome:start", [])).toThrow();
    expect(tryParseIpcArgs("adguardhome:stop", ["extra"])).toBeNull();
  });
});

describe("beszel channels", () => {
  const start: unknown[] = [
    "http://192.168.1.10:8090",
    "abc123def456ghi",
    0,
    255,
    "dark",
    ["cpu", "systems"],
    true,
  ];

  it("accept a hub with a server and the look, the login and the question for the servers", () => {
    expect(parseIpcArgs("beszel:start", start)).toEqual(start);
    expect(parseIpcArgs("beszel:systems", ["http://hub"])).toEqual(["http://hub"]);
    expect(parseIpcArgs("beszel:saveSecret", ["me@example.test", "a:b"])).toEqual(["me@example.test", "a:b"]);
    expect(tryParseIpcArgs("beszel:setLayout", [["cpu", "cpu", "ram"]])).toEqual([["cpu", "ram"]]);
    expect(tryParseIpcArgs("beszel:setHistory", [false])).toEqual([false]);
  });

  it("refuse a server ID that is none, too many cards and colours out of range", () => {
    for (const args of [
      start.with(0, "h".repeat(2049)),
      start.with(1, 'x"||1=1'),
      start.with(2, 256),
      start.with(4, "neon"),
      start.with(5, []),
      start.with(5, ["cpu", "ram", "gpu", "drives", "network"]),
      start.with(6, "yes"),
    ]) {
      expect(() => parseIpcArgs("beszel:start", args)).toThrow();
    }
    expect(tryParseIpcArgs("beszel:setLayout", [["storage"]])).toBeNull();
  });
});
