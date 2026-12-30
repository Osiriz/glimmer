/**
 * The cards of the picture tests: one made-up example per card page, with every part of the page filled, and a message
 * card. Each is typed by the schema of its source, so a changed card has to be changed here as well.
 */

import * as lhmData from "../../src/sources/lhm/fixtures/lhm-data.json";
import { LhmHistoryLog } from "../../src/sources/lhm/host/history";
import {
  buildLhmStatus,
  LHM_DEFAULT_LAYOUT,
  LHM_DEFAULT_STYLE,
  parseLhmTree,
} from "../../src/sources/lhm/model";
import type { LhmCard, LhmCardId } from "../../src/sources/lhm/model";
import { CLOCK_DEFAULT_STYLE } from "../../src/sources/clock/model";
import type { ClockCard } from "../../src/sources/clock/model";
import type { DiscordCard } from "../../src/sources/discord/model";
import { buildBeszelStatus } from "../../src/sources/beszel/host/status";
import { BESZEL_DEFAULT_LAYOUT, BESZEL_DEFAULT_STYLE } from "../../src/sources/beszel/model";
import type { BeszelCard, BeszelCardId } from "../../src/sources/beszel/model";
import { BESZEL_FULL } from "../../src/sources/beszel/host/testData";
import { CALENDAR_DEFAULT_STYLE } from "../../src/sources/calendar/model";
import type { CalendarCard, CalendarEvent } from "../../src/sources/calendar/model";
import type { OpenrouterCard } from "../../src/sources/openrouter/model";
import type { PiholeCard } from "../../src/sources/pihole/model";
import { buildBody, recordGraphs } from "../../src/sources/customapi/body";
import { CustomapiHistory } from "../../src/sources/customapi/history";
import { CUSTOMAPI_DEFAULT_STYLE } from "../../src/sources/customapi/model";
import type { CustomapiCard, CustomapiSetup, ValueDisplay } from "../../src/sources/customapi/model";
import { entriesDisplay, numberDisplay, pathOf } from "../../src/sources/customapi/testData";
import { RSS_DEFAULT_STYLE } from "../../src/sources/rss/model";
import type { RssCard } from "../../src/sources/rss/model";
import type { AdguardhomeCard } from "../../src/sources/adguardhome/model";
import type { TemplateMode } from "../../src/shared/settings";
import { messageCard } from "../../src/sourcekit/messageCard";
import type { SteamCard } from "../../src/sources/steam/model";
import type { UnraidCard } from "../../src/sources/unraid/model";
import { UPTIMEKUMA_DEFAULT_STYLE, UPTIMEKUMA_MAX_CHECKS } from "../../src/sources/uptimekuma/model";
import type { Check, Monitor, UptimekumaCard } from "../../src/sources/uptimekuma/model";
import type { WeatherCard } from "../../src/sources/weather/model";
import { encodePng } from "../src/render/pngFrame";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The time on every page: 17 June 2026, 12:34:50 UTC (14:34:50 in Berlin). */
export const NOW = Date.UTC(2026, 5, 17, 12, 34, 50);
/** The time zone and the language of the pages. */
export const TIME_ZONE = "Europe/Berlin";
export const LOCALE = "en-US";

/** A picture to compare: the page of a source with a card. */
export interface CardExample {
  /** The name of the reference pictures. */
  readonly name: string;
  readonly mode: TemplateMode;
  readonly card: unknown;
}

/**
 * A picture with a soft gradient, in place of a photo.
 * @param width the width
 * @param height the height
 * @param blue the blue of the picture, to tell two apart
 * @returns the picture as a data URL
 */
function photo(width: number, height: number, blue: number): string {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const x = i % width;
    data.set([(x * 255) / width, (Math.floor(i / width) * 255) / height, blue, 255], i * 4);
  }
  return `data:image/png;base64,${encodePng({ data, width, height }).toString("base64")}`;
}

const clock = (minimal: boolean): ClockCard => ({ style: CLOCK_DEFAULT_STYLE, minimal });

/**
 * The hardware card from the recorded sensors.
 * @param layout the cards on it
 * @param polls how many polls the graph holds
 * @returns the card
 */
function lhm(layout: LhmCardId[], polls: number): LhmCard {
  const tree = parseLhmTree(lhmData);
  if (tree === null) throw new Error("The recorded sensors cannot be read.");
  const status = buildLhmStatus(tree, false, layout);
  const history = new LhmHistoryLog();
  for (let i = 0; i < polls; i++) {
    const wave = Math.round(50 + 35 * Math.sin(i / 7));
    history.record({
      ...status,
      cpu: status.cpu && { ...status.cpu, percent: wave, tempC: 40 + Math.round(wave / 4) },
    });
  }
  return { style: LHM_DEFAULT_STYLE, layout, body: history.attach(status, layout) };
}

/**
 * The card of an invented server.
 * @param layout the cards on it
 * @returns the card
 */
function beszel(layout: BeszelCardId[]): BeszelCard {
  return { style: BESZEL_DEFAULT_STYLE, layout, body: buildBeszelStatus(BESZEL_FULL, false, layout, true) };
}

const steam: SteamCard = {
  kind: "profile",
  name: "Example Player",
  state: 1,
  currentGame: "Example Quest",
  avatar: photo(184, 184, 200),
  level: 42,
  xpInto: 350,
  xpSpan: 500,
  gamesOwned: 1234,
  minutesLast2Weeks: 1290,
  favorite: { name: "Example Quest", minutes: 74_000, cover: photo(300, 450, 90) },
  friendsTotal: 87,
  friendsOnline: 5,
  friends: ["Ada", "Grace", "Linus", "Margaret", "A very long name that has to be cut"].map((name, i) => ({
    name,
    state: i === 2 ? 3 : 1,
    game: i % 2 === 0 ? "Example Quest" : null,
    avatar: photo(64, 64, i * 60),
  })),
};

const TODAY = Math.floor(NOW / DAY) * DAY;

const openrouter: OpenrouterCard = {
  kind: "usage",
  stale: false,
  monthMs: Date.UTC(2026, 5, 1),
  cost: 23.4567,
  today: 1.25,
  budget: 50,
  balance: 76.54,
  requests: 4321,
  tokensIn: 12_345_678,
  tokensOut: 987_654,
  days: [0.4, 2.1, 0, 3.75, 1.6, 0.9, 1.25].map((cost, i) => ({ dayMs: TODAY - (6 - i) * DAY, cost })),
  models: [
    { model: "example/large-model", tokens: 9_000_000, cost: 15.2 },
    { model: "example/small-model", tokens: 3_000_000, cost: 5.1 },
    { model: "sample/a-model-with-a-rather-long-name", tokens: 900_000, cost: 2.4 },
    { model: "sample/tiny", tokens: 400_000, cost: 0.7567 },
  ],
};

const TB = 1e12;

const unraid: UnraidCard = {
  kind: "status",
  stale: false,
  hostname: "tower",
  version: "7.2.0",
  health: "ok",
  parityProgress: null,
  cpu: { percent: 37, threads: 16, tempC: 52 },
  ram: { percent: 61, usedBytes: 19.5e9, totalBytes: 32e9 },
  array: {
    percent: 73,
    usedBytes: 17.5 * TB,
    totalBytes: 24 * TB,
    disks: 4,
    avgTempC: 34,
    temps: [33, 35, null, 34],
  },
  cache: { percent: 28, usedBytes: 0.28 * TB, totalBytes: TB, label: "cache" },
  morePools: [],
  docker: { running: 14, total: 17 },
  vms: { running: 1, total: 3 },
  bootTimeMs: NOW - 12 * DAY - 5 * HOUR,
};

/** The local time of Berlin read as if it were UTC, as the weather card carries its times. */
const WALL = NOW + 2 * HOUR;
const WALL_HOUR = Math.floor(WALL / HOUR) * HOUR;
const WALL_DAY = Math.floor(WALL / DAY) * DAY;

const weather: WeatherCard = {
  kind: "forecast",
  stale: false,
  label: "Berlin",
  utcOffsetSeconds: 7200,
  current: {
    tempC: 21,
    feelsC: 20,
    code: 61,
    isDay: true,
    gustKmh: 38,
    sunriseMs: WALL_DAY + 4 * HOUR + 43 * MINUTE,
    sunsetMs: WALL_DAY + 21 * HOUR + 31 * MINUTE,
  },
  hourly: Array.from({ length: 24 }, (_, i) => ({
    wallMs: WALL_HOUR + i * HOUR,
    tempC: 21 - Math.round(i / 3),
    code: [61, 3, 95, 2, 0][Math.floor(i / 3) % 5]!,
    isDay: i < 7,
    probPct: (i * 13) % 100,
  })),
  minutely: Array.from({ length: 12 }, (_, i) => ({
    wallMs: WALL_HOUR + 45 * MINUTE + i * 15 * MINUTE,
    mm: [0.2, 0.6, 1.4, 2.1, 1.2, 0.5, 0.1, 0][i] ?? 0,
  })),
  daily: [61, 3, 0, 71].map((code, i) => ({
    wallMs: WALL_DAY + i * DAY,
    code,
    minC: 12 + i,
    maxC: 22 + i,
    probPct: 80 - i * 25,
  })),
};

const rss: RssCard = {
  style: RSS_DEFAULT_STYLE,
  pageSeconds: 30,
  body: {
    kind: "feed",
    feeds: 2,
    stale: false,
    entries: Array.from({ length: 5 }, (_, i) => ({
      feed: i % 2 === 0 ? "Example News" : "Sample Blog",
      title: `Headline number ${i + 1} that is long enough to need a second line on the card`,
      text: "A short summary of the entry with umlauts (äöüß) and enough words to be cut off at the end of its box.",
      published: NOW - i * 3 * HOUR,
    })),
  },
};

/**
 * An event of the calendar card: of one whole day, with what the example changes.
 * @param title the title
 * @param startDay the first day
 * @param rest the other fields that differ
 * @returns the event
 */
const event = (title: string, startDay: string, rest: Partial<CalendarEvent> = {}): CalendarEvent => ({
  title,
  location: "",
  calendar: "Private",
  startDay,
  endDay: startDay,
  startTime: null,
  endTime: null,
  running: false,
  ...rest,
});

const calendar: CalendarCard = {
  style: CALENDAR_DEFAULT_STYLE,
  body: {
    kind: "agenda",
    today: "2026-06-17",
    calendars: 2,
    stale: false,
    events: [
      event("Paper bin", "2026-06-18", { calendar: "Waste collection" }),
      event("Dentist", "2026-06-18", { startTime: "09:30", endTime: "10:15", location: "Example Street 1" }),
      event("Team lunch with everybody from the project", "2026-06-19", {
        startTime: "12:00",
        endTime: "13:00",
        location: "Berlin",
      }),
      event("Residual waste", "2026-06-23", { calendar: "Waste collection" }),
      event("Summer holidays", "2026-07-06", { endDay: "2026-07-17" }),
      event("Garden waste", "2026-07-20", { calendar: "Waste collection" }),
      event("Concert", "2026-07-25", { startTime: "20:00", endTime: "22:30", location: "City hall" }),
    ],
  },
};

const discord: DiscordCard = {
  kind: "server",
  name: "Example Server",
  icon: photo(64, 64, 220),
  online: 12,
  total: 48,
  voice: [
    {
      name: "Lounge",
      count: 2,
      members: [
        { name: "Ada", avatar: photo(64, 64, 30), muted: true, deafened: false, live: false, video: false },
        { name: "Grace", avatar: "", muted: false, deafened: false, live: true, video: true },
      ],
    },
  ],
  channel: {
    name: "general",
    message: { author: "Linus", avatar: "", text: "Does the new build work for you?", at: NOW - 7 * MINUTE },
  },
  people: [
    {
      name: "Ada",
      avatar: photo(64, 64, 30),
      status: "online",
      voice: true,
      activity: { kind: "playing", name: "Example Quest", detail: null, since: NOW - 95 * MINUTE },
    },
    {
      name: "Margaret",
      avatar: "",
      status: "idle",
      voice: false,
      activity: { kind: "listening", name: "Spotify", detail: "Example Song", since: null },
    },
    { name: "Linus", avatar: "", status: "dnd", voice: false, activity: null },
  ],
  stale: false,
};

const pihole: PiholeCard = {
  kind: "status",
  stale: false,
  blocking: "enabled",
  disabledMinutes: null,
  total: 48_213,
  blocked: 9_874,
  percentBlocked: 20.5,
  uniqueDomains: 3_120,
  cachedPercent: 41.2,
  queriesPerSecond: 0.6,
  activeClients: 17,
  domainsOnLists: 1_234_567,
  gravityAgeDays: 3,
  upstreamMs: 18,
  graph: {
    startMs: NOW - DAY,
    endMs: NOW,
    total: Array.from({ length: 144 }, (_, i) => Math.round(300 + 220 * Math.sin(i / 14))),
    blocked: Array.from({ length: 144 }, (_, i) => Math.round(70 + 50 * Math.sin(i / 14))),
  },
  topBlocked: [
    { label: "ads.example.com", count: 2_310 },
    { label: "tracker.example.net", count: 1_204 },
    { label: "a-very-long-subdomain.metrics.example.org", count: 640 },
  ],
  topPermitted: [
    { label: "example.com", count: 4_120 },
    { label: "cdn.example.net", count: 2_004 },
    { label: "api.example.org", count: 911 },
  ],
  topClients: [
    { label: "laptop.lan", count: 20_111 },
    { label: "phone.lan", count: 12_004 },
    { label: "192.0.2.17", count: 3_300 },
  ],
};

const adguardhome: AdguardhomeCard = {
  kind: "status",
  stale: false,
  protection: "enabled",
  pausedMinutes: null,
  period: { unit: "hours", count: 24 },
  total: 48_213,
  blocked: { count: 9_874, percent: 20.5 },
  threats: { count: 12, percent: 0 },
  adult: { count: 148, percent: 0.3 },
  averageMs: 18,
  graph: {
    endMs: NOW - (NOW % HOUR),
    total: Array.from({ length: 24 }, (_, i) => Math.round(2_000 + 1_400 * Math.sin(i / 3))),
    blocked: Array.from({ length: 24 }, (_, i) => Math.round(420 + 300 * Math.sin(i / 3))),
  },
  topBlocked: [
    { label: "ads.example.com", count: 2_310 },
    { label: "tracker.example.net", count: 1_204 },
    { label: "a-very-long-subdomain.metrics.example.org", count: 640 },
    { label: "telemetry.example.com", count: 412 },
    { label: "pixel.example.net", count: 230 },
  ],
  topQueried: [
    { label: "example.com", count: 4_120 },
    { label: "cdn.example.net", count: 2_004 },
    { label: "api.example.org", count: 911 },
    { label: "mail.example.com", count: 634 },
    { label: "time.example.net", count: 402 },
  ],
  topClients: [
    { label: "Laptop", count: 20_111 },
    { label: "Phone", count: 12_004 },
    { label: "192.0.2.17", count: 3_300 },
  ],
  topUpstreams: [{ label: "dns.example.net", averageMs: 21 }],
};

/**
 * A monitor that is up, with checks around its response time.
 * @param name the name
 * @param pingMs the response time
 * @param rest the other fields that differ
 * @returns the monitor
 */
const monitor = (name: string, pingMs: number, rest: Partial<Monitor> = {}): Monitor => ({
  name,
  state: "up",
  uptime: 100,
  pingMs,
  sinceMinutes: null,
  sinceAtLeast: false,
  checks: Array.from({ length: UPTIMEKUMA_MAX_CHECKS }, (_, i): Check => {
    const wave = 1 + 0.3 * Math.sin(i / 2 + pingMs) + (i % 17 === 9 ? 0.9 : 0);
    return { state: "up", pingMs: i === UPTIMEKUMA_MAX_CHECKS - 1 ? pingMs : Math.round(pingMs * wave) };
  }),
  ...rest,
});

/**
 * The checks of a monitor whose latest ones did not succeed.
 * @param state the state of the latest checks
 * @param count how many they are
 * @returns the checks
 */
const failing = (state: Check["state"], count: number): Check[] =>
  monitor("", 40).checks.map((check, i, all) => (i < all.length - count ? check : { state, pingMs: null }));

const uptimekuma: UptimekumaCard = {
  style: UPTIMEKUMA_DEFAULT_STYLE,
  body: {
    kind: "status",
    stale: false,
    counts: { up: 9, down: 1, pending: 1, maintenance: 1, unknown: 0 },
    uptime: 99.61,
    lowestUptime: 97.22,
    pingMs: 27,
    slowestPingMs: 120,
    monitors: [
      monitor("Mail", 0, {
        state: "down",
        uptime: 97.22,
        pingMs: null,
        sinceMinutes: 14,
        checks: failing("down", 14),
      }),
      monitor("Backup", 0, {
        state: "pending",
        pingMs: null,
        sinceMinutes: 2,
        checks: failing("pending", 2),
      }),
      monitor("Wiki", 0, {
        state: "maintenance",
        pingMs: null,
        sinceMinutes: 95,
        sinceAtLeast: true,
        checks: failing("maintenance", 30),
      }),
      monitor("Router", 2),
      monitor("Webserver with a name that has to be cut", 23, { uptime: 99.82 }),
      monitor("NAS", 5, { checks: monitor("", 5).checks.slice(-12) }),
      monitor("DNS", 4),
      monitor("Photo library", 61, { uptime: 98.4 }),
      monitor("Home automation", 17),
      monitor("Printer", 120, { uptime: 99.93 }),
      monitor("Database", 9),
      monitor("Proxy", 6),
    ],
  },
};

const percent = { type: "plain", unit: "%", factor: 1, decimals: null } as const;
const customapiSetup: CustomapiSetup = {
  title: "Home",
  intervalS: 30,
  cards: [
    {
      type: "values",
      title: "Solar",
      fields: [
        {
          label: "Power",
          path: pathOf("power"),
          display: numberDisplay("graph", {
            format: { type: "plain", unit: "kW", factor: 0.001, decimals: 2 },
          }),
        },
        {
          label: "Battery",
          path: pathOf("battery"),
          display: numberDisplay("bar", {
            format: percent,
            alert: { when: "below", warn: 30, critical: 10 },
          }),
        },
        { label: "Grid", path: pathOf("grid"), display: { kind: "boolean", meaning: "good" } },
        { label: "Mode", path: pathOf("mode"), display: { kind: "text" } },
      ],
    },
    {
      type: "values",
      title: "Rooms",
      fields: [
        {
          label: "",
          path: pathOf("rooms"),
          display: entriesDisplay({
            columns: [
              {
                label: "",
                path: pathOf("humidity"),
                display: numberDisplay("bar", {
                  format: percent,
                  max: 100,
                  alert: { when: "above", warn: 65, critical: 80 },
                }),
              },
            ],
          }),
        },
      ],
    },
  ],
};

/**
 * An answer of the invented API.
 * @param step its number
 * @returns the answer
 */
const homeAnswer = (step: number) => ({
  power: 1800 + Math.round(900 * Math.sin(step / 9)),
  battery: 24,
  grid: true,
  mode: "eco",
  rooms: [
    { name: "Cellar", humidity: 71 },
    { name: "Bath", humidity: 58 },
    { name: "Study", humidity: 46 },
    { name: "Garden shed with a name that has to be cut", humidity: 83 },
  ],
});

/**
 * The card of an invented API after half an hour of answers.
 * @returns the card
 */
function customapi(): CustomapiCard {
  const history = new CustomapiHistory(customapiSetup.intervalS * 1000);
  for (let step = 0; step <= 60; step += 1)
    recordGraphs(history, customapiSetup, homeAnswer(step), NOW - (60 - step) * 30_000);
  return {
    style: CUSTOMAPI_DEFAULT_STYLE,
    roundSection: 0,
    body: buildBody(customapiSetup, homeAnswer(60), history, NOW, false),
  };
}

const historySetup: CustomapiSetup = {
  title: "Server",
  intervalS: 30,
  cards: [
    {
      type: "values",
      title: "Server",
      fields: [
        {
          label: "Load",
          path: pathOf("load"),
          display: numberDisplay("history", {
            format: percent,
            max: 100,
            alert: { when: "above", warn: 60, critical: 85 },
          }),
        },
        {
          label: "Online",
          path: pathOf("online"),
          display: { kind: "boolean", meaning: "good", history: true },
        },
      ],
    },
  ],
};

/**
 * An answer of the invented server.
 * @param step its number
 * @returns the answer
 */
const serverAnswer = (step: number) => ({
  load: step >= 80 && step < 86 ? null : 45 + Math.round(45 * Math.sin(step / 9)),
  online: step !== 60,
});

/**
 * The card of an invented API with strips: a peak in every colour, one failure, a value that was missing for a while and
 * a time without answers.
 * @returns the card
 */
function customapiHistory(): CustomapiCard {
  const history = new CustomapiHistory(historySetup.intervalS * 1000);
  for (let step = 0; step < 120; step += 1)
    if (step < 20 || step >= 32)
      recordGraphs(history, historySetup, serverAnswer(step), NOW - (119 - step) * 30_000);
  return {
    style: CUSTOMAPI_DEFAULT_STYLE,
    roundSection: 0,
    body: buildBody(historySetup, serverAnswer(119), history, NOW, false),
  };
}

const looksSetup: CustomapiSetup = {
  title: "Looks",
  intervalS: 30,
  cards: [
    {
      type: "values",
      title: "Greenhouse",
      fields: [
        {
          label: "Light",
          path: pathOf("light"),
          display: numberDisplay("area", { format: { type: "plain", unit: "lx", factor: 1, decimals: 0 } }),
        },
        {
          label: "Water",
          path: pathOf("water"),
          display: numberDisplay("segments", {
            format: percent,
            alert: { when: "below", warn: 40, critical: 15 },
          }),
        },
      ],
    },
    {
      type: "values",
      title: "Storage",
      fields: [
        {
          label: "Rain",
          path: pathOf("rain"),
          display: entriesDisplay({
            show: "chart",
            name: { path: pathOf("day"), display: { kind: "text" } },
            columns: [
              {
                label: "",
                path: pathOf("mm"),
                display: numberDisplay("figure", { alert: { when: "above", warn: 10, critical: 20 } }),
              },
            ],
          }),
        },
        { label: "Disk", path: pathOf("disk"), display: numberDisplay("ring", { format: percent }) },
        {
          label: "Tank with a long name",
          path: pathOf("tank"),
          display: numberDisplay("ring", {
            format: { type: "plain", unit: "liters", factor: 1, decimals: 0 },
            max: 2500,
            alert: { when: "above", warn: 1000, critical: 2000 },
          }),
        },
      ],
    },
  ],
};

/**
 * An answer of the invented greenhouse, asked with a pause.
 * @param step its number
 * @returns the answer
 */
const greenhouseAnswer = (step: number) => ({
  light: 700 + Math.round(500 * Math.sin(step / 12)),
  water: 35,
  disk: 62,
  tank: 2140,
  rain: [4, 0, 12.5, 23, 7, 1, 3].map((mm, day) => ({ day: `Jun ${17 + day}`, mm })),
});

/**
 * The card of an invented API with the looks the other examples do not have.
 * @returns the card
 */
function customapiLooks(): CustomapiCard {
  const history = new CustomapiHistory(looksSetup.intervalS * 1000);
  for (let step = 0; step < 120; step += 1)
    if (step < 40 || step >= 55)
      recordGraphs(history, looksSetup, greenhouseAnswer(step), NOW - (119 - step) * 30_000);
  return {
    style: CUSTOMAPI_DEFAULT_STYLE,
    roundSection: 0,
    body: buildBody(looksSetup, greenhouseAnswer(119), history, NOW, false),
  };
}

const level: Extract<ValueDisplay, { kind: "colors" }> = {
  kind: "colors",
  colors: [
    { text: "critical", color: "red" },
    { text: "high", color: "orange" },
    { text: "medium", color: "yellow" },
    { text: "low", color: "green" },
    { text: "info", color: "blue" },
    { text: "test", color: "purple" },
  ],
  other: "gray",
  pattern: "^\\[\\w+\\] \\[(\\w+)\\]",
};
const colorsSetup: CustomapiSetup = {
  title: "Colours",
  intervalS: 30,
  cards: [
    {
      type: "values",
      title: "Reports",
      fields: [
        {
          label: "Newest",
          path: [...pathOf("reports"), { step: "index", index: 0 }, ...pathOf("title")],
          display: { ...level, withText: true, history: true },
        },
        {
          label: "All",
          path: pathOf("reports"),
          display: entriesDisplay({
            name: { path: pathOf("title"), display: { kind: "text", pattern: "\\w+$" } },
            columns: [{ label: "Level", path: pathOf("title"), display: level }],
          }),
        },
      ],
    },
  ],
};

/**
 * An answer of the invented reports.
 * @param step its number
 * @returns the answer
 */
const reportsAnswer = (step: number) => {
  const levels = ["CRITICAL", "High", "medium", "low", "info", "test", "other"];
  const now = step < 60 ? levels.toSpliced(0, 1, levels[Math.floor(step / 10) + 1] as string) : levels;
  const names = ["Alder", "Birch", "Cedar", "Elm", "Fir", "Hazel", "Larch"];
  return { reports: now.map((each, index) => ({ title: `[NEW] [${each}] Report ${names[index]}` })) };
};

/**
 * The card of an invented API with texts as dots in every colour.
 * @returns the card
 */
function customapiColors(): CustomapiCard {
  const history = new CustomapiHistory(colorsSetup.intervalS * 1000);
  for (let step = 0; step < 120; step += 1)
    recordGraphs(history, colorsSetup, reportsAnswer(step), NOW - (119 - step) * 30_000);
  return {
    style: CUSTOMAPI_DEFAULT_STYLE,
    roundSection: 0,
    body: buildBody(colorsSetup, reportsAnswer(119), history, NOW, false),
  };
}

const celsius = { type: "plain", unit: "°C", factor: 1, decimals: null } as const;
const small = { kind: "text" } as const;
const layoutSetup: CustomapiSetup = {
  title: "Layout",
  intervalS: 30,
  columns: 2,
  cards: [
    {
      type: "values",
      title: "Pool",
      wide: true,
      fields: [
        { label: "Water", path: pathOf("water"), display: numberDisplay("figure", { format: celsius }) },
        {
          label: "Air",
          path: pathOf("air"),
          size: "large",
          display: numberDisplay("figure", { format: celsius }),
        },
        { label: "Pump", path: pathOf("pump"), size: "large", display: { kind: "status", good: "Running" } },
        { label: "", path: pathOf("mode"), display: small },
        { label: "Filter", path: pathOf("filter"), display: small },
      ],
    },
    {
      type: "values",
      title: "Pump",
      fields: [
        {
          label: "Speed",
          path: pathOf("speed"),
          size: "small",
          display: numberDisplay("bar", { format: percent }),
        },
        { label: "Power", path: pathOf("power"), size: "large", display: numberDisplay("bar", { max: 800 }) },
      ],
    },
    {
      type: "values",
      title: "Today",
      fields: [
        { label: "", path: pathOf("mode"), size: "small", display: small },
        { label: "", path: pathOf("filter"), display: small },
      ],
    },
  ],
};

/**
 * The card of an invented API with wishes for its layout.
 * @returns the card
 */
function customapiLayout(): CustomapiCard {
  const answer = {
    water: 26.5,
    air: 31,
    pump: "Running",
    mode: "Eco",
    filter: "Clean",
    speed: 45,
    power: 380,
  };
  const history = new CustomapiHistory(layoutSetup.intervalS * 1000);
  return {
    style: CUSTOMAPI_DEFAULT_STYLE,
    roundSection: 0,
    body: buildBody(layoutSetup, answer, history, NOW, false),
  };
}

/** Every picture. */
export const CARD_EXAMPLES: readonly CardExample[] = [
  { name: "clock", mode: "clock", card: clock(false) },
  { name: "clock-minimal", mode: "clock", card: clock(true) },
  { name: "lhm", mode: "lhm", card: lhm([...LHM_DEFAULT_LAYOUT], 0) },
  { name: "lhm-graph", mode: "lhm", card: lhm(["cpu"], 75) },
  { name: "steam", mode: "steam", card: steam },
  { name: "openrouter", mode: "openrouter", card: openrouter },
  { name: "unraid", mode: "unraid", card: unraid },
  {
    name: "unraid-message",
    mode: "unraid",
    card: messageCard("offline", "No connection", "Check the network. Retrying automatically."),
  },
  { name: "weather", mode: "weather", card: weather },
  { name: "rss", mode: "rss", card: rss },
  { name: "calendar", mode: "calendar", card: calendar },
  { name: "discord", mode: "discord", card: discord },
  { name: "pihole", mode: "pihole", card: pihole },
  { name: "adguardhome", mode: "adguardhome", card: adguardhome },
  { name: "uptimekuma", mode: "uptimekuma", card: uptimekuma },
  { name: "beszel", mode: "beszel", card: beszel([...BESZEL_DEFAULT_LAYOUT]) },
  { name: "beszel-three", mode: "beszel", card: beszel(["ram", "containers", "network"]) },
  { name: "beszel-lists", mode: "beszel", card: beszel(["network", "systems"]) },
  { name: "customapi", mode: "customapi", card: customapi() },
  { name: "customapi-history", mode: "customapi", card: customapiHistory() },
  { name: "customapi-looks", mode: "customapi", card: customapiLooks() },
  { name: "customapi-layout", mode: "customapi", card: customapiLayout() },
  { name: "customapi-colors", mode: "customapi", card: customapiColors() },
];
