/**
 * What the display on the website shows: one invented card per content source, moving on like real ones. The types are
 * those of the app, so a changed card has to be changed here as well.
 */

import type { AdguardhomeCard } from "../../src/sources/adguardhome/model";
import type { BeszelCard } from "../../src/sources/beszel/model";
import type { CalendarCard, CalendarEvent } from "../../src/sources/calendar/model";
import type { ClockCard } from "../../src/sources/clock/model";
import type { DiscordCard } from "../../src/sources/discord/model";
import { LhmHistoryLog } from "../../src/sources/lhm/host/history";
import type { LhmCard, LhmLayout, LhmStatusCard } from "../../src/sources/lhm/model";
import type { MediaplayerCard } from "../../src/sources/mediaplayer/model";
import type { OpenrouterCard } from "../../src/sources/openrouter/model";
import type { PiholeCard } from "../../src/sources/pihole/model";
import type { RssCard } from "../../src/sources/rss/model";
import type { SteamCard } from "../../src/sources/steam/model";
import type { UnraidCard } from "../../src/sources/unraid/model";
import type { Check, Monitor, UptimekumaCard } from "../../src/sources/uptimekuma/model";
import type { WeatherCard } from "../../src/sources/weather/model";
import type { TemplateMode } from "../../src/sources/names";
import type { CardStyle } from "../../src/shared/appearance/cardStyle";
import { solarCard } from "./solar";
import { avatar, landscape } from "./scenery";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The colours and the theme the visitor picked. */
export type Look = CardStyle;

/** Makes the card of a source for a moment; `step` counts the updates since the page was opened. */
type Maker = (look: Look, now: number, step: number) => unknown;

const opened = Date.now();

/**
 * A value that wanders between two ends, the same for the same step.
 * @param step the step
 * @param low the lower end
 * @param high the upper end
 * @param phase tells two values apart
 * @returns the value
 */
function wander(step: number, low: number, high: number, phase = 0): number {
  const wave =
    0.5 +
    0.28 * Math.sin(step / 5.3 + phase) +
    0.15 * Math.sin(step / 1.9 + phase * 2.7) +
    0.07 * Math.sin(step * 1.7 + phase);
  return low + (high - low) * Math.min(1, Math.max(0, wave));
}

const whole = (value: number): number => Math.round(value);

/**
 * The day of a moment in the time zone of the visitor.
 * @param at the moment
 * @returns for example "2026-06-17"
 */
function localDay(at: number): string {
  const date = new Date(at);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

const clock = (look: Look): ClockCard => ({
  style: { primary: look.hue, secondary: look.hue2 },
  minimal: false,
});

/**
 * The sensors of an invented PC.
 * @param step the step
 * @returns the card without its graphs
 */
function sensors(step: number): LhmStatusCard {
  const cpu = whole(wander(step, 6, 78));
  const gpu = whole(wander(step, 12, 97, 2));
  const ram = wander(step / 6, 17, 23, 1);
  return {
    kind: "status",
    stale: false,
    cpu: {
      cores: 8,
      percent: cpu,
      tempC: whole(42 + cpu * 0.36),
      clockMhz: whole(wander(step, 380, 498)) * 10,
      clockMaxMhz: 5050,
      powerW: whole(28 + cpu * 0.9),
      threads: Array.from({ length: 16 }, (_, i) =>
        whole(Math.min(100, Math.max(1, cpu * (0.45 + 0.9 * wander(step * 1.3, 0, 1, i * 1.9))))),
      ),
    },
    gpu: {
      name: "Example GPU",
      percent: gpu,
      tempC: whole(41 + gpu * 0.3),
      memUsedMb: whole(wander(step / 3, 5_200, 9_800, 4)),
      memTotalMb: 16_384,
      powerW: whole(30 + gpu * 2.1),
      clockMhz: whole(wander(step, 180, 251, 2)) * 10,
      memClockMhz: 2_500,
      hotSpotC: null,
      memTempC: null,
      fps: null,
      others: [],
    },
    ram: {
      percent: whole((ram / 32) * 100),
      usedGb: Math.round(ram * 10) / 10,
      totalGb: 32,
      freeGb: Math.round((32 - ram) * 10) / 10,
      tempC: 41,
      modules: 2,
      virtualPercent: whole(((ram + 5) / 38) * 100),
      virtualUsedGb: Math.round((ram + 5) * 10) / 10,
      virtualTotalGb: 38,
    },
    drives: [],
    network: null,
    history: { cpu: null, gpu: null, ram: null, network: null },
  };
}

const LAYOUT: LhmLayout = ["cpu", "gpu", "ram"];
const log = new LhmHistoryLog();
for (let step = -75; step < 0; step++) log.record(sensors(step));
let logged = -1;

/**
 * The hardware card.
 * @param look the colours
 * @param _now unused
 * @param step the step
 * @returns the card
 */
function lhm(look: Look, _now: number, step: number): LhmCard {
  const status = sensors(step);
  if (step > logged) {
    log.record(status);
    logged = step;
  }
  return { style: look, layout: LAYOUT, body: log.attach(status, LAYOUT) };
}

/**
 * The values of an hour, one per minute.
 * @param low the lower end
 * @param high the upper end
 * @param phase tells two lines apart
 * @returns the values
 */
const minutes = (low: number, high: number, phase: number): number[] =>
  Array.from({ length: 60 }, (_, i) => whole(wander(i, low, high, phase)));

/**
 * An invented server; its values are those of a minute, so they do not move while somebody looks.
 * @param look the colours
 * @returns the card
 */
const beszel = (look: Look): BeszelCard => {
  const none = Array.from({ length: 60 }, () => null);
  const running = { state: "running", status: "Up 12 days" } as const;
  const healthy = { tempC: 38, readBps: 88_000_000, writeBps: 0, failing: false } as const;
  const load = minutes(8, 46, 1);
  const used = minutes(57, 64, 2);
  return {
    style: look,
    layout: ["cpu", "ram", "drives", "containers"],
    body: {
      kind: "status",
      name: "homelab",
      stale: false,
      state: "up",
      cpu: {
        cores: 8,
        percent: load.at(-1) ?? null,
        tempC: 51,
        load1: 2.31,
        load15: 1.42,
        user: 21.4,
        system: 8.2,
        ioWait: 1.3,
        uptimeS: (12 * DAY + 4 * HOUR) / 1000,
        threads: Array.from({ length: 16 }, (_, i) => whole(wander(i * 3, 4, 70, i))),
      },
      ram: {
        percent: used.at(-1) ?? null,
        usedGb: 38.3,
        totalGb: 62.7,
        cacheGb: 17.9,
        arcGb: null,
        swapUsedGb: 1.2,
        swapTotalGb: 8,
      },
      gpus: [],
      network: null,
      drives: [
        { ...healthy, name: "nvme0n1p2", percent: 59, usedGb: 137, totalGb: 234, tempC: 47 },
        { ...healthy, name: "sda1", percent: 91, usedGb: 6781, totalGb: 7452 },
        { ...healthy, name: "sdb1", percent: 33, usedGb: 1230, totalGb: 3726, tempC: 36 },
      ],
      containers: [
        { name: "paperless", state: "crashed", status: "Exited (1) 2 hours ago", cpu: 0, memMb: 0 },
        { ...running, name: "jellyfin", cpu: 14.7, memMb: 967 },
        { ...running, name: "immich", cpu: 8.4, memMb: 1843 },
        { ...running, name: "home-assistant", cpu: 3.4, memMb: 688 },
        { ...running, name: "postgres", cpu: 2.1, memMb: 412 },
      ],
      temperatures: null,
      systems: null,
      history: {
        cpu: { load, temp: minutes(44, 58, 1) },
        ram: { load: used, temp: none },
        gpu: null,
        network: null,
      },
    },
  };
};

const weather = (_look: Look, now: number): WeatherCard => {
  const offset = -new Date(now).getTimezoneOffset() * 60;
  const wall = now + offset * 1000;
  const hour = Math.floor(wall / HOUR) * HOUR;
  const day = Math.floor(wall / DAY) * DAY;
  const isDay = (at: number): boolean => at % DAY >= 6 * HOUR && at % DAY < 20.5 * HOUR;
  const quarter = Math.ceil(wall / (15 * MINUTE)) * 15 * MINUTE;
  return {
    kind: "forecast",
    stale: false,
    label: "London",
    utcOffsetSeconds: offset,
    current: {
      tempC: 19,
      feelsC: 18,
      code: 61,
      isDay: isDay(wall),
      gustKmh: 31,
      sunriseMs: day + 6 * HOUR + 4 * MINUTE,
      sunsetMs: day + 20 * HOUR + 28 * MINUTE,
    },
    hourly: Array.from({ length: 24 }, (_, i) => {
      const at = hour + i * HOUR;
      return {
        wallMs: at,
        tempC: whole(17 + 4 * Math.cos(((at % DAY) / HOUR - 15) * (Math.PI / 12))),
        code: [61, 61, 61, 3, 3, 3, 2, 2, 2, 0][i % 10] ?? 0,
        isDay: isDay(at),
        probPct: [85, 80, 70, 45, 35, 30, 15, 10, 10, 5][i % 10] ?? 0,
      };
    }),
    minutely: Array.from({ length: 12 }, (_, i) => ({
      wallMs: quarter + (i - 1) * 15 * MINUTE,
      mm: [0.2, 0.6, 1.4, 2.1, 1.7, 1.1, 0.5, 0.2, 0.1][i] ?? 0,
    })),
    daily: [61, 2, 0, 3].map((code, i) => ({
      wallMs: day + i * DAY,
      code,
      minC: 12 + (i % 3),
      maxC: [21, 23, 26, 24][i] ?? 22,
      probPct: [85, 20, 5, 30][i] ?? 0,
    })),
  };
};

/** The length of the invented track. */
const TRACK_MS = 231_000;

const mediaplayer = (_look: Look, now: number): MediaplayerCard => ({
  kind: "player",
  status: "playing",
  title: "Midnight Harbor",
  artist: "The Paper Lanterns",
  album: "Neon Tides",
  app: "Media Player",
  cover: landscape("dusk", 480, 480),
  positionMs: (now - opened + 74_000) % TRACK_MS,
  durationMs: TRACK_MS,
  asOfMs: now,
});

/**
 * A monitor that is up.
 * @param name its name
 * @param pingMs its usual response time
 * @param step the step
 * @param rest what differs
 * @returns the monitor
 */
function monitor(name: string, pingMs: number, step: number, rest: Partial<Monitor> = {}): Monitor {
  const checks = Array.from({ length: 50 }, (_, i): Check => {
    const at = i + step;
    return {
      state: "up",
      pingMs: Math.max(1, whole(pingMs * wander(at, 0.6, 1.5, pingMs) * (at % 17 === 9 ? 1.7 : 1))),
    };
  });
  return {
    name,
    state: "up",
    uptime: 100,
    pingMs: checks.at(-1)?.pingMs ?? null,
    sinceMinutes: null,
    sinceAtLeast: false,
    checks,
    ...rest,
  };
}

const uptimekuma = (look: Look, now: number, step: number): UptimekumaCard => {
  const beat = Math.floor(step / 2);
  const down = 14 + Math.floor((now - opened) / MINUTE);
  const monitors = [
    monitor("Photo backup", 40, beat, {
      state: "down",
      uptime: 97.22,
      pingMs: null,
      sinceMinutes: down,
      checks: monitor("", 40, beat).checks.map((check, i) =>
        i < 38 ? check : { state: "down", pingMs: null },
      ),
    }),
    monitor("Website", 23, beat, { uptime: 99.98 }),
    monitor("Home Assistant", 17, beat),
    monitor("Media server", 38, beat, { uptime: 99.86 }),
    monitor("Router", 3, beat),
    monitor("DNS", 5, beat),
  ];
  return {
    style: look,
    body: {
      kind: "status",
      stale: false,
      counts: { up: 5, down: 1, pending: 0, maintenance: 0, unknown: 0 },
      uptime: 99.51,
      lowestUptime: 97.22,
      pingMs: 19,
      slowestPingMs: 41,
      monitors,
    },
  };
};

const TB = 1e12;

const unraid = (_look: Look, _now: number, step: number): UnraidCard => ({
  kind: "status",
  stale: false,
  hostname: "tower",
  version: "7.2.0",
  health: "ok",
  parityProgress: null,
  cpu: { percent: whole(wander(step / 2, 9, 46)), threads: 16, tempC: whole(wander(step / 3, 44, 53)) },
  ram: { percent: 61, usedBytes: 19.5e9, totalBytes: 32e9 },
  array: {
    percent: 73,
    usedBytes: 17.5 * TB,
    totalBytes: 24 * TB,
    disks: 4,
    avgTempC: 34,
    temps: [33, 35, 34, 34],
  },
  cache: { percent: 28, usedBytes: 0.28 * TB, totalBytes: TB, label: "cache" },
  morePools: [],
  docker: { running: 14, total: 17 },
  vms: { running: 1, total: 3 },
  bootTimeMs: opened - 12 * DAY - 5 * HOUR,
});

/**
 * The queries of an invented day.
 * @param count how many points
 * @param size the height of the curve
 * @param phase tells two curves apart
 * @returns the points
 */
const curve = (count: number, size: number, phase = 0): number[] =>
  Array.from({ length: count }, (_, i) => whole(size * wander((i / count) * 46, 0.25, 1.1, phase)));

const TOP_BLOCKED = [
  { label: "ads.example.com", count: 2_310 },
  { label: "tracker.example.net", count: 1_204 },
  { label: "metrics.example.org", count: 640 },
  { label: "telemetry.example.com", count: 412 },
  { label: "pixel.example.net", count: 230 },
];
const TOP_CLIENTS = [
  { label: "laptop.lan", count: 20_111 },
  { label: "phone.lan", count: 12_004 },
  { label: "tv.lan", count: 3_300 },
];

const pihole = (_look: Look, now: number, step: number): PiholeCard => ({
  kind: "status",
  stale: false,
  blocking: "enabled",
  disabledMinutes: null,
  total: 48_213 + step * 3,
  blocked: 9_874 + Math.floor(step * 0.7),
  percentBlocked: 20.5,
  uniqueDomains: 3_120,
  cachedPercent: 41.2,
  queriesPerSecond: 0.6,
  activeClients: 17,
  domainsOnLists: 1_234_567,
  gravityAgeDays: 3,
  upstreamMs: 18,
  graph: { startMs: now - DAY, endMs: now, total: curve(144, 520), blocked: curve(144, 130, 0.6) },
  topBlocked: TOP_BLOCKED.slice(0, 3),
  topPermitted: [
    { label: "example.com", count: 4_120 },
    { label: "cdn.example.net", count: 2_004 },
    { label: "api.example.org", count: 911 },
  ],
  topClients: TOP_CLIENTS,
});

const adguardhome = (_look: Look, now: number, step: number): AdguardhomeCard => ({
  kind: "status",
  stale: false,
  protection: "enabled",
  pausedMinutes: null,
  period: { unit: "hours", count: 24 },
  total: 48_213 + step * 3,
  blocked: { count: 9_874 + Math.floor(step * 0.7), percent: 20.5 },
  threats: { count: 12, percent: 0 },
  adult: { count: 148, percent: 0.3 },
  averageMs: 18,
  graph: { endMs: now - (now % HOUR), total: curve(24, 3_400), blocked: curve(24, 720, 0.6) },
  topBlocked: TOP_BLOCKED,
  topQueried: [
    { label: "example.com", count: 4_120 },
    { label: "cdn.example.net", count: 2_004 },
    { label: "api.example.org", count: 911 },
    { label: "mail.example.com", count: 634 },
    { label: "time.example.net", count: 402 },
  ],
  topClients: TOP_CLIENTS,
  topUpstreams: [{ label: "dns.example.net", averageMs: 21 }],
});

const steam = (): SteamCard => ({
  kind: "profile",
  name: "Example Player",
  state: 1,
  currentGame: "Example Quest",
  avatar: avatar(9),
  level: 42,
  xpInto: 350,
  xpSpan: 500,
  gamesOwned: 312,
  minutesLast2Weeks: 1290,
  favorite: { name: "Example Quest", minutes: 74_000, cover: landscape("aurora", 460, 215) },
  friendsTotal: 87,
  friendsOnline: 6,
  friends: ["Ada", "Grace", "Linus", "Margaret", "Alan", "Hedy"].map((name, i) => ({
    name,
    state: i === 2 ? 3 : 1,
    game: i % 2 === 0 ? "Example Quest" : null,
    avatar: avatar(i + 21),
  })),
});

const discord = (_look: Look, now: number): DiscordCard => ({
  kind: "server",
  name: "Example Server",
  icon: avatar(5),
  online: 12,
  total: 48,
  voice: [
    {
      name: "Lounge",
      count: 3,
      members: [
        { name: "Ada", avatar: avatar(21), muted: true, deafened: false, live: false, video: false },
        { name: "Grace", avatar: avatar(22), muted: false, deafened: false, live: true, video: false },
        { name: "Alan", avatar: avatar(25), muted: false, deafened: false, live: false, video: false },
      ],
    },
  ],
  channel: {
    name: "general",
    message: {
      author: "Linus",
      avatar: avatar(23),
      text: "Anyone up for a round tonight?",
      at: now - 7 * MINUTE,
    },
  },
  people: [
    {
      name: "Ada",
      avatar: avatar(21),
      status: "online",
      voice: true,
      activity: { kind: "playing", name: "Example Quest", detail: null, since: opened - 95 * MINUTE },
    },
    {
      name: "Margaret",
      avatar: avatar(24),
      status: "idle",
      voice: false,
      activity: { kind: "listening", name: "Music", detail: "Midnight Harbor", since: null },
    },
    { name: "Linus", avatar: avatar(23), status: "dnd", voice: false, activity: null },
  ],
  stale: false,
});

const rss = (look: Look, now: number): RssCard => ({
  style: look,
  pageSeconds: 30,
  body: {
    kind: "feed",
    feeds: 2,
    stale: false,
    entries: [
      [
        "Example News",
        "Small displays are having a moment",
        "Why a second screen the size of a playing card is enough.",
      ],
      ["Sample Blog", "What I learned from a year of self-hosting", "Backups first. Then everything else."],
      [
        "Example News",
        "Night trains return to three more cities",
        "The first departures are planned for the spring.",
      ],
      ["Sample Blog", "A quieter PC in one afternoon", "Two fans, one curve and a lot of patience."],
      [
        "Example News",
        "Old lighthouse opens as a library",
        "Reading rooms on every floor, and a view from the top.",
      ],
    ].map(([feed = "", title = "", text = ""], i) => ({
      feed,
      title,
      text,
      published: now - (i * 2.6 + 0.4) * HOUR,
    })),
  },
});

const calendar = (look: Look, now: number): CalendarCard => {
  const event = (title: string, days: number, rest: Partial<CalendarEvent> = {}): CalendarEvent => ({
    title,
    location: "",
    calendar: "Private",
    startDay: localDay(now + days * DAY),
    endDay: localDay(now + days * DAY),
    startTime: null,
    endTime: null,
    running: false,
    ...rest,
  });
  return {
    style: look,
    body: {
      kind: "agenda",
      today: localDay(now),
      calendars: 2,
      stale: false,
      events: [
        event("Paper bin", 1, { calendar: "Waste collection" }),
        event("Dentist", 1, { startTime: "09:30", endTime: "10:15", location: "Example Street 1" }),
        event("Team lunch", 2, { startTime: "12:00", endTime: "13:00", location: "Canteen" }),
        event("Garden waste", 6, { calendar: "Waste collection" }),
        event("Concert", 12, { startTime: "20:00", endTime: "22:30", location: "City hall" }),
        event("Summer holidays", 19, { endDay: localDay(now + 30 * DAY) }),
      ],
    },
  };
};

const openrouter = (_look: Look, now: number): OpenrouterCard => {
  const today = Math.floor(now / DAY) * DAY;
  const date = new Date(now);
  return {
    kind: "usage",
    stale: false,
    monthMs: Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1),
    cost: 23.46,
    today: 1.25,
    budget: 50,
    balance: 76.54,
    requests: 4_321,
    tokensIn: 12_345_678,
    tokensOut: 987_654,
    days: [0.4, 2.1, 0.7, 3.75, 1.6, 0.9, 1.25].map((cost, i) => ({ dayMs: today - (6 - i) * DAY, cost })),
    models: [
      { model: "example/large-model", tokens: 9_000_000, cost: 15.2 },
      { model: "example/small-model", tokens: 3_000_000, cost: 5.1 },
      { model: "sample/fast", tokens: 900_000, cost: 2.4 },
      { model: "sample/tiny", tokens: 400_000, cost: 0.76 },
    ],
  };
};

/** A content source that has a card, by the name of its page. */
export const CARDS = {
  clock,
  lhm,
  weather,
  mediaplayer,
  uptimekuma,
  beszel,
  unraid,
  pihole,
  adguardhome,
  steam,
  discord,
  rss,
  calendar,
  customapi: solarCard,
  openrouter,
} as const satisfies Record<TemplateMode, Maker>;

export type CardName = keyof typeof CARDS;
