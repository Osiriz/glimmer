import { expect, it } from "vitest";
import { IpcArgsSchemas } from "../shared/ipc";
import { DEFAULT_SETTINGS } from "../shared/settings";
import type { AppSettings } from "../shared/settings";
import { beszelStart, beszelStyle } from "./beszel/start";
import { calendarStart, calendarStyle } from "./calendar/start";
import { clockStyle } from "./clock/start";
import { lhmStart, lhmStyle } from "./lhm/start";
import { openrouterStart } from "./openrouter/start";
import { rssStart, rssStyle } from "./rss/start";
import { uptimekumaStart, uptimekumaStyle } from "./uptimekuma/start";
import { weatherStart } from "./weather/start";

const COLORS = { primary: 11, secondary: 22 };
const CALENDARS: AppSettings["calendarList"] = [
  { id: "0123456789abcdef0123456789abcdef", kind: "url", name: "Family" },
];
const PLACE = {
  name: "Berlin",
  detail: "Germany",
  latitude: 52.52,
  longitude: 13.41,
  timeZone: "Europe/Berlin",
};
const SAVED: AppSettings = {
  ...DEFAULT_SETTINGS,
  clockMinimal: true,
  openrouterBudget: "24,50",
  weatherPlace: PLACE,
  lhmHost: "192.168.1.20",
  lhmPort: 9000,
  lhmTheme: "light",
  lhmLayout: ["ram", "cpu"],
  lhmHistory: true,
  rssFeeds: ["https://feed.example.test/rss.xml"],
  rssTheme: "light",
  rssPageSeconds: 30,
  calendarList: CALENDARS,
  calendarTheme: "light",
  uptimekumaUrl: "http://192.168.1.10:3001/status/home",
  uptimekumaTheme: "light",
  beszelUrl: "http://192.168.1.10:8090",
  beszelSystem: "abc123def456ghi",
  beszelTheme: "light",
  beszelLayout: ["systems", "cpu"],
  beszelHistory: false,
};

// The order matters: two hues in the wrong places have the same type.
it.each([
  ["clock:start", clockStyle(SAVED, COLORS), [11, 22, true]],
  ["clock:setStyle", clockStyle(SAVED, COLORS), [11, 22, true]],
  ["openrouter:start", openrouterStart(SAVED), [24.5]],
  ["weather:start", weatherStart(SAVED), [52.52, 13.41, "Europe/Berlin", "Berlin"]],
  ["lhm:start", lhmStart(SAVED, COLORS), ["192.168.1.20", 9000, 11, 22, "light", ["ram", "cpu"], true]],
  ["lhm:setStyle", lhmStyle(SAVED, COLORS), [11, 22, "light"]],
  ["rss:start", rssStart(SAVED, COLORS), [["https://feed.example.test/rss.xml"], 11, 22, "light", 30]],
  ["rss:setStyle", rssStyle(SAVED, COLORS), [11, 22, "light"]],
  ["calendar:start", calendarStart(SAVED, COLORS), [CALENDARS, 11, 22, "light"]],
  ["calendar:setStyle", calendarStyle(SAVED, COLORS), [11, 22, "light"]],
  [
    "uptimekuma:start",
    uptimekumaStart(SAVED, COLORS),
    ["http://192.168.1.10:3001/status/home", 11, 22, "light"],
  ],
  ["uptimekuma:setStyle", uptimekumaStyle(SAVED, COLORS), [11, 22, "light"]],
  [
    "beszel:start",
    beszelStart(SAVED, COLORS),
    ["http://192.168.1.10:8090", "abc123def456ghi", 11, 22, "light", ["systems", "cpu"], false],
  ],
  ["beszel:setStyle", beszelStyle(SAVED, COLORS), [11, 22, "light"]],
] as const)("%s gets the saved settings in the order its channel accepts", (channel, args, expected) => {
  expect(args).toEqual(expected);
  expect(IpcArgsSchemas[channel].safeParse(args).success).toBe(true);
});

it("has no start for the weather without a place", () => {
  expect(weatherStart({ weatherPlace: null })).toBeNull();
});

it("starts OpenRouter without a budget when none or no amount is saved", () => {
  expect(openrouterStart({ openrouterBudget: "" })).toEqual([null]);
  expect(openrouterStart({ openrouterBudget: "abc" })).toEqual([null]);
});
