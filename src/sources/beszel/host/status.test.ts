import { describe, expect, it } from "vitest";
import { BESZEL_CARD_IDS, BeszelStatusCardSchema } from "../model";
import type { BeszelCardId, BeszelStatusCard } from "../model";
import { BESZEL_FULL, BESZEL_NEWEST, statsRecord, systemRecord } from "./testData";
import { StatsSchema, SystemRecordSchema } from "./answers";
import type { SystemDetail } from "./answers";
import { buildBeszelStatus, containerState, cpuTemperature, driveOf, gpusOf } from "./status";
import type { BeszelData } from "./status";

const ALL = BESZEL_CARD_IDS;

/**
 * A card of the full server with other answers.
 * @param detail the parts that differ
 * @param layout the cards on the screen
 * @param history whether graphs are drawn
 * @returns the card, checked against its schema
 */
function build(
  detail: Partial<SystemDetail> = {},
  layout: readonly BeszelCardId[] = ALL,
  history = true,
): BeszelStatusCard {
  const data: BeszelData = { ...BESZEL_FULL, detail: { ...BESZEL_FULL.detail, ...detail } };
  return BeszelStatusCardSchema.parse(buildBeszelStatus(data, false, layout, history));
}

const stats = (values: Record<string, unknown>) => ({ stats: StatsSchema.parse(values) });

describe("buildBeszelStatus", () => {
  it("shows a server with everything", () => {
    const card = build();
    expect(card).toMatchObject({ name: "homelab", state: "up", stale: false });
    expect(card.cpu).toMatchObject({
      cores: 8,
      percent: 34,
      tempC: 54,
      load1: 2.31,
      load15: 1.42,
      user: 21.4,
      system: 8.2,
      ioWait: 1.3,
      uptimeS: 1_051_200,
    });
    expect(card.cpu!.threads).toHaveLength(16);
    expect(card.ram).toEqual({
      percent: 61,
      usedGb: 38.3,
      totalGb: 62.7,
      cacheGb: 17.9,
      arcGb: 9.2,
      swapUsedGb: 1.2,
      swapTotalGb: 8,
    });
    expect(card.gpus).toEqual([
      { name: "Example RTX", percent: 47, tempC: 61, memUsedMb: 6349, memTotalMb: 16_384, powerW: 131 },
    ]);
    expect(card.systems!.map(({ name }) => name)).toEqual([
      "garden-pi",
      "backup-nas",
      "homelab",
      "old-laptop",
      "web-vps",
    ]);
  });

  it("has only the cards on the screen, and graphs only when they are wanted", () => {
    const card = build({}, ["ram"], false);
    expect(card.ram).not.toBeNull();
    expect(card).toMatchObject({ cpu: null, gpus: [], network: null, drives: null, containers: null });
    expect(card).toMatchObject({ temperatures: null, systems: null });
    expect(card.history).toEqual({ cpu: null, ram: null, gpu: null, network: null });
    expect(build({}, ["ram"]).history.ram).not.toBeNull();
    expect(build({}, ["ram"]).history.cpu).toBeNull();
  });

  it("has nothing where the hub has no values", () => {
    const card = build({ stats: null, history: null, containers: null, details: null, smart: null });
    expect(card).toMatchObject({ cpu: null, ram: null, network: null, drives: null, containers: null });
    expect(card.history.network).toBeNull();
    expect(card.systems).toHaveLength(5);
  });

  it("copes with values that are all missing", () => {
    const card = build({ ...stats({}), details: null, smart: null, history: [] });
    expect(card.cpu).toMatchObject({ cores: null, percent: null, tempC: null, load1: null, threads: [] });
    expect(card.ram).toMatchObject({ usedGb: null, arcGb: null, swapUsedGb: null, swapTotalGb: null });
    expect(card.network).toEqual({ downBps: 0, upBps: 0, peakBps: 0, trafficGb: null, interfaces: [] });
    expect(card.drives).toMatchObject([{ percent: null, tempC: null, readBps: null, failing: false }]);
    expect(card.temperatures).toEqual([]);
  });

  it("reads the units of an older agent", () => {
    const card = build(stats({ m: 16, mu: 4.04, mb: 2, s: 4, ns: 0.5, nr: 2 }));
    expect(card.ram).toMatchObject({ totalGb: 16, usedGb: 4, cacheGb: 2, swapTotalGb: 4, swapUsedGb: 0 });
    expect(card.network).toMatchObject({ downBps: 2_097_152, upBps: 524_288 });
  });

  it("takes the cores from the summary of an older hub", () => {
    const system = systemRecord("s1", { info: { c: 4 } });
    const card = buildBeszelStatus(
      { ...BESZEL_FULL, system, detail: { ...BESZEL_FULL.detail, details: null } },
      true,
      ALL,
      true,
    );
    expect(card.cpu!.cores).toBe(4);
    expect(card.stale).toBe(true);
    expect(card.drives!.some(({ name }) => name === "Root")).toBe(true);
  });
});

describe("the network", () => {
  it("has the busiest interface first, its traffic and the highest speed of the hour", () => {
    const { network } = build();
    expect(network!.interfaces.map(({ name }) => name)).toEqual(["eth0", "wg0"]);
    expect(network!.trafficGb).toBe(2317);
    expect(network!.peakBps).toBeGreaterThan(network!.downBps);
  });

  it("orders interfaces without traffic by name", () => {
    const { network } = build(stats({ ni: { wg1: [], wg0: [] } }));
    expect(network!.interfaces).toEqual([
      { name: "wg0", downBps: 0, upBps: 0 },
      { name: "wg1", downBps: 0, upBps: 0 },
    ]);
  });
});

describe("the drives", () => {
  it("start with the root file system, then the fullest, with the temperature of the disk", () => {
    expect(build().drives!.map(({ name, percent, tempC }) => [name, percent, tempC])).toEqual([
      ["nvme0n1p2", 59, 47],
      ["sda1", 91, 38],
      ["tank", 60, null],
      ["sdb1", 33, 36],
    ]);
  });

  it("take the share of the root file system from the hub, so that it is the one of the other cards", () => {
    expect(build(stats({ d: 1007, du: 73.4, dp: 7.7 })).drives![0]!.percent).toBe(8);
    expect(build(stats({ d: 1007, du: 73.4 })).drives![0]!.percent).toBe(7);
  });

  it("start with what fails: a disk by its SMART values, a pool by its health", () => {
    const card = build({
      ...stats({
        d: 100,
        du: 50,
        efs: { sda1: { d: 10, du: 1 }, b: { d: 0, du: 0 }, a: {} },
        z: { p: { n: "tank", d: 10, du: 1, h: "DEGRADED" }, twin: { hu: true } },
      }),
      smart: [{ name: "/dev/sda", state: "FAILED", temp: 0 }],
    });
    expect(card.drives!.map(({ name, failing }) => [name, failing])).toEqual([
      ["sda1", true],
      ["tank", true],
      ["nvme0n1p2", false],
      ["a", false],
      ["b", false],
    ]);
    expect(card.drives![0]!.tempC).toBeNull();
  });

  it.each([
    ["nvme0n1p2", "/dev/nvme0"],
    ["nvme10n1", "/dev/nvme10"],
    ["sda", "/dev/sda"],
    ["sdab1", undefined],
    ["tank", undefined],
  ])("%s is on %s", (name, expected) => {
    const smart = ["/dev/nvme1", "/dev/nvme0", "/dev/nvme10", "/dev/sda"].map((device) => ({
      name: device,
      state: "",
      temp: null,
    }));
    expect(driveOf(name, smart)?.name).toBe(expected);
  });
});

const minutesAgo = (minutes: number): number => BESZEL_NEWEST - minutes * 60_000;

describe("the containers", () => {
  it.each([
    ["Up 3 days", 0, "running"],
    ["Up 3 days (healthy)", 2, "running"],
    ["", null, "running"],
    ["Up 2 minutes (health: starting)", 1, "starting"],
    ["Up 9 hours (unhealthy)", 3, "unhealthy"],
    ["Up 9 hours (Paused)", 0, "paused"],
    ["Exited (0) 9 hours ago", 0, "stopped"],
    ["Exited (143) 9 hours ago", 0, "stopped"],
    ["Created", 0, "stopped"],
    ["Exited (137) 1 hour ago", 3, "crashed"],
    ["Restarting (1) 5 seconds ago", 0, "crashed"],
    ["Dead", 0, "crashed"],
  ])("%s with health %s: %s", (status, health, state) => {
    expect(containerState({ name: "x", status, health, cpu: 0, memory: 0, updated: null })).toBe(state);
  });

  it("show what needs attention first, then the busiest, and what is off last", () => {
    expect(build().containers!.map(({ name }) => name)).toEqual([
      "paperless",
      "vaultwarden",
      "jellyfin",
      "immich-server",
      "home-assistant",
      "postgres",
      "grafana",
      "traefik",
      "mosquitto",
      "nightly-backup",
    ]);
    const idle = { status: "Up", health: 0, cpu: null, memory: null, updated: null };
    const card = build({
      containers: [
        { ...idle, name: "b" },
        { ...idle, name: "a" },
        { ...idle, name: "c", memory: 9 },
      ],
    });
    expect(card.containers!.map(({ name }) => name)).toEqual(["c", "a", "b"]);
  });

  const up = { status: "Up 3 days", health: 0, cpu: 5, memory: 100 };

  it("are missing, not running, when the agent no longer reports them", () => {
    const { containers } = build({
      containers: [
        { ...up, name: "web", updated: BESZEL_NEWEST },
        { ...up, name: "late", updated: minutesAgo(1) },
        { ...up, name: "gone", updated: minutesAgo(4) },
      ],
    });
    expect(containers!.map(({ name, state }) => [name, state])).toEqual([
      ["gone", "missing"],
      ["late", "running"],
      ["web", "running"],
    ]);
    expect(containers![0]).toMatchObject({ cpu: 0, memMb: 0 });
    expect(containers![0]!.status).toMatch(/\b4\b/);
  });

  it("are missing too when the agent reports none at all, but not while the server is down", () => {
    const only = [{ ...up, name: "only", updated: minutesAgo(3) }];
    expect(build({ containers: only }).containers![0]!.state).toBe("missing");
    const states = [{ status: "down" }, { updated: "" }].map((patch) => {
      const system = systemRecord("homelab", patch);
      const data = { ...BESZEL_FULL, system, detail: { ...BESZEL_FULL.detail, containers: only } };
      return buildBeszelStatus(data, false, ALL, true).containers![0]!.state;
    });
    expect(states).toEqual(["running", "running"]);
  });

  it("are shown once when one was made again under the same name", () => {
    const { containers } = build({
      containers: [
        { ...up, name: "web", updated: minutesAgo(4) },
        { ...up, name: "web", updated: BESZEL_NEWEST },
      ],
    });
    expect(containers!.map(({ state }) => state)).toEqual(["running"]);
  });
});

describe("the temperatures", () => {
  it("are sorted by heat and know the range of the last hour", () => {
    const [first, second] = build().temperatures!;
    expect(first).toEqual({ name: "Example RTX", tempC: 61, minC: 55, maxC: 67 });
    expect(second).toEqual({ name: "coretemp_package_id_0", tempC: 54, minC: 45, maxC: 63 });
  });

  it("leave out a sensor without a value and stay steady without a history", () => {
    const { temperatures } = build({ ...stats({ t: { b: 30, a: 30, c: "x" } }), history: null });
    expect(temperatures).toEqual([
      { name: "a", tempC: 30, minC: 30, maxC: 30 },
      { name: "b", tempC: 30, minC: 30, maxC: 30 },
    ]);
  });

  it.each([
    [{ acpitz: 20, coretemp_core_0: 50, coretemp_package_id_0: 55 }, 55],
    [{ k10temp_tccd1: 50, k10temp_tctl: 60 }, 60],
    [{ cpu_thermal: 48.6 }, 49],
    [{ coretemp_package_id_0: null, cpu: 40 }, 40],
    [{ nvme: 40 }, null],
  ])("tell the CPU: %j is %s", (sensors, celsius) => {
    expect(cpuTemperature(sensors)).toBe(celsius);
  });
});

describe("the GPUs", () => {
  it("have the one with the most memory first, by their number when they are alike", () => {
    const { g } = StatsSchema.parse({ g: { 2: { n: "Big", mt: 9 }, 1: { u: 5 }, 0: { n: "Small" } } });
    expect(gpusOf(StatsSchema.parse({ g })).map(({ name }) => name)).toEqual(["Big", "Small", "1"]);
  });
});

describe("the graphs", () => {
  it("have one point per minute, the newest last, and leave a gap for a missing minute", () => {
    const { history } = build({ history: [statsRecord(0), statsRecord(2), statsRecord(60)] });
    const { load, temp } = history.cpu!;
    expect(load).toHaveLength(60);
    expect(load.at(-1)).toBe(34);
    expect(load.at(-2)).toBeNull();
    expect(load.at(-3)).not.toBeNull();
    expect(load[0]).toBeNull();
    expect(temp.at(-1)).toBe(54);
    expect(history.ram!.load.at(-1)).toBe(61);
    expect(history.ram!.temp.every((point) => point === null)).toBe(true);
    expect(history.gpu!.load.at(-1)).toBe(47);
    expect(history.gpu!.temp.at(-1)).toBe(61);
    expect(history.network!.down.at(-1)).toBeGreaterThan(history.network!.up.at(-1)!);
  });

  it("have no point for a minute in which the GPU was not there", () => {
    const without = { created: BESZEL_NEWEST, stats: StatsSchema.parse({}) };
    expect(build({ history: [without] }).history.gpu!.load.at(-1)).toBeNull();
  });
});

it("knows a server that was never reached", () => {
  const system = SystemRecordSchema.parse({ id: "s9" });
  expect(buildBeszelStatus({ ...BESZEL_FULL, system }, false, ["systems"], true).state).toBe("pending");
});

/**
 * A container as the hub knows it.
 * @param name its name
 * @param status its status
 * @param health its health
 * @param updated when it was last seen
 * @returns the record
 */
const container = (name: string, status: string, health = 0, updated = BESZEL_NEWEST) => ({
  name,
  status,
  health,
  cpu: 0,
  memory: 0,
  updated,
});

/**
 * Forty-one entries, more than a list shows.
 * @param make builds one entry
 * @returns the entries by name
 */
const many = <T>(make: () => T) =>
  Object.fromEntries(Array.from({ length: 41 }, (_, i) => [`n${i}`, make()]));

describe("long lists", () => {
  it("are cut at forty rows", () => {
    const card = build({
      ...stats({ ni: many(() => []), efs: many(() => ({})), t: many(() => 30), g: many(() => ({})) }),
      smart: [],
    });
    expect(card.network!.interfaces).toHaveLength(40);
    expect(card.drives).toHaveLength(40);
    expect(card.temperatures).toHaveLength(40);
    expect(card.gpus).toHaveLength(40);
  });
});

describe("the order", () => {
  it("of the interfaces is by traffic, whatever order the hub sends", () => {
    const { network } = build(stats({ ni: { idle: [0, 0, 1, 1], busy: [0, 0, 5, 5] } }));
    expect(network!.interfaces.map(({ name }) => name)).toEqual(["busy", "idle"]);
  });

  it.each([
    [{ 0: { n: "Small", mt: 5 }, 1: { n: "Big", mt: 9 } }],
    [{ 0: { n: "Big", mt: 9 }, 1: { n: "Small", mt: 5 } }],
  ])("of the GPUs is by memory: %j", (g) => {
    expect(gpusOf(StatsSchema.parse({ g })).map(({ name }) => name)).toEqual(["Big", "Small"]);
  });

  it.each([[["down", "up"]], [["up", "down"]]])(
    "of the servers puts the one that is down first: %j",
    (states) => {
      const systems = states.map((status) => systemRecord(status === "down" ? "z" : "a", { status }));
      const card = buildBeszelStatus({ ...BESZEL_FULL, systems }, false, ["systems"], true);
      expect(card.systems!.map(({ name }) => name)).toEqual(["z", "a"]);
    },
  );

  it("of the containers goes from what is broken to what is off", () => {
    const { containers } = build({
      containers: [
        container("a", "Exited (0)"),
        container("b", "Up (Paused)"),
        container("c", "Up"),
        container("d", "Up", 1),
        container("e", "Up", 3),
        container("f", "Up", 0, BESZEL_NEWEST - 600_000),
        container("g", "Dead"),
      ],
    });
    expect(containers!.map(({ state }) => state)).toEqual([
      "crashed",
      "missing",
      "unhealthy",
      "starting",
      "running",
      "paused",
      "stopped",
    ]);
  });
});

describe("a drive", () => {
  it.each([
    ["without a used size", { d: 10 }],
    ["of size zero", { d: 0, du: 0 }],
  ])("%s has no share", (_name, fs) => {
    const card = build({ ...stats({ efs: { data: fs } }), smart: [] });
    expect(card.drives!.find(({ name }) => name === "data")!.percent).toBeNull();
  });

  it("has the speeds of its file system or pool", () => {
    const card = build({
      ...stats({ efs: { data: { rb: 11, wb: 12 } }, z: { tank: { rb: 21, wb: 22 } } }),
      smart: [],
    });
    const speeds = new Map(card.drives!.map(({ name, readBps, writeBps }) => [name, [readBps, writeBps]]));
    expect(speeds.get("data")).toEqual([11, 12]);
    expect(speeds.get("tank")).toEqual([21, 22]);
  });
});

describe("a container that was not reported for a while", () => {
  it("is still there after exactly one and a half reports", () => {
    // The server reported a second after the newest values.
    const { containers } = build({ containers: [container("late", "Up", 0, BESZEL_NEWEST + 1000 - 90_000)] });
    expect(containers![0]!.state).toBe("running");
  });

  it("is missing by the time of the others when the server is down", () => {
    const system = systemRecord("s1", { status: "down" });
    const detail = {
      ...BESZEL_FULL.detail,
      containers: [container("new", "Up"), container("old", "Up", 0, BESZEL_NEWEST - 240_000)],
    };
    const card = buildBeszelStatus({ ...BESZEL_FULL, system, detail }, false, ALL, true);
    expect(card.containers!.map(({ name, state }) => [name, state])).toEqual([
      ["old", "missing"],
      ["new", "running"],
    ]);
  });
});

/**
 * The drive that the ring names.
 * @param values the statistics of the server
 * @returns the name
 */
const drive = (values: Record<string, unknown>) => build({ ...stats(values), smart: [] }).rings.drive!.name;

describe("the round view", () => {
  it("has the CPU, the memory, the fullest drive and the containers with a problem", () => {
    expect(build({}, ["systems"]).rings).toEqual({
      cpu: { percent: 34, tempC: 54 },
      ram: { percent: 61, usedGb: 38.3 },
      drive: { name: "sda1", percent: 91, tempC: 38, failing: false },
      issues: 2,
    });
    expect(build({ stats: null, containers: null }).rings).toEqual({
      cpu: null,
      ram: null,
      drive: null,
      issues: 0,
    });
  });

  it("counts what is crashed, unhealthy or missing", () => {
    const containers = [
      container("a", "Dead"),
      container("b", "Up", 3),
      container("c", "Up", 0, BESZEL_NEWEST - 600_000),
      container("d", "Up"),
      container("e", "Exited (0)"),
    ];
    expect(build({ containers }).rings.issues).toBe(3);
  });

  it("shows a failing drive even when another is fuller", () => {
    expect(drive({ d: 10, du: 9, z: { tank: { d: 10, du: 1, h: "FAULTED" } } })).toBe("tank");
  });

  it("keeps the root file system of drives that are as full", () => {
    expect(drive({ d: 10, du: 5, efs: { other: { d: 10, du: 5 } } })).toBe("nvme0n1p2");
  });

  it("takes a drive of unknown size for emptier than an empty one", () => {
    expect(drive({ d: 10, du: 0, efs: { other: {} } })).toBe("nvme0n1p2");
    expect(drive({ efs: { other: { d: 10, du: 0 } } })).toBe("other");
  });
});

it("draws the graph of the main GPU only with its own values", () => {
  const values = { created: BESZEL_NEWEST, stats: StatsSchema.parse({ g: { 0: { n: "Other", u: 5 } } }) };
  expect(build({ history: [values] }).history.gpu!.load.at(-1)).toBeNull();
});
