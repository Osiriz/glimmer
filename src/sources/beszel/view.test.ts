import { describe, expect, it } from "vitest";
import { PLACEHOLDER } from "../../sourcekit/format";
import { digitGroups } from "../../testUtils";
import { StatsSchema } from "./host/answers";
import { buildBeszelStatus } from "./host/status";
import { BESZEL_CARD_IDS } from "./model";
import type { BeszelContainer, BeszelStatusCard, BeszelSystemRow } from "./model";
import { BESZEL_FULL } from "./host/testData";
import { beszelGraphCard, buildBeszelRound, buildBeszelStatusView, uptimeText } from "./view";

const FULL = buildBeszelStatus(BESZEL_FULL, false, BESZEL_CARD_IDS, true);
const EMPTY = buildBeszelStatus(
  {
    ...BESZEL_FULL,
    detail: { stats: null, history: null, details: null, containers: null, smart: null },
  },
  false,
  ["cpu"],
  true,
);
const view = (patch: Partial<BeszelStatusCard> = {}, card = FULL) =>
  buildBeszelStatusView({ ...card, ...patch });
/** A server that sent an answer without any value in it. */
const BLANK = buildBeszelStatus(
  {
    ...BESZEL_FULL,
    system: { ...BESZEL_FULL.system, info: { ...BESZEL_FULL.system.info, u: null } },
    detail: {
      stats: StatsSchema.parse({ g: { 0: {} } }),
      history: [],
      details: null,
      containers: [],
      smart: null,
    },
  },
  false,
  BESZEL_CARD_IDS,
  true,
);

describe("the header", () => {
  it("has the name of the server, or that of the program without one", () => {
    expect(view().title).toBe("homelab");
    expect(view({ name: "" }).title).not.toBe("");
  });

  it.each([
    [false, "up", "live"],
    [false, "down", "down"],
    [false, "paused", "paused"],
    [false, "pending", "paused"],
    [true, "up", "stale"],
    [true, "down", "stale"],
  ] as const)("stale %s and %s: %s", (stale, state, badge) => {
    expect(view({ stale, state }).badge).toBe(badge);
  });
});

describe("the cards with a head", () => {
  it("show the numbers of the server", () => {
    const { cpu, ram, gpu, network } = view().meters;
    expect(cpu.titleText).toContain("8");
    expect(cpu.tempText).toContain("54");
    expect(cpu.percentText).toBe("34%");
    expect(cpu.bar.percent).toBe(34);
    expect(cpu.threads).toHaveLength(16);
    expect(cpu.stats).toHaveLength(6);
    expect(digitGroups(ram.detailText)).toEqual(["38", "3", "63"]);
    expect(ram.sub).not.toBeNull();
    expect(ram.stats).toHaveLength(3);
    expect(gpu.titleText).toContain("Example RTX");
    expect(gpu.stats).toHaveLength(3);
    expect(network.percentText).toBe("14.2");
    expect(network.unitText).toContain("MB/s");
    expect(network.others.map(({ nameText }) => nameText)).toEqual(["eth0", "wg0"]);
    for (const meter of [cpu, ram, gpu, network]) expect(meter.graph).not.toBeNull();
  });

  it("have a placeholder without any values", () => {
    const { meters } = view({}, EMPTY);
    for (const meter of Object.values(meters)) {
      expect(meter.graph).toBeNull();
      expect(meter.percentText).toBe(meter.detailText);
    }
  });

  it("leave out what the server does not tell", () => {
    const { cpu, ram, gpu, network } = view({}, BLANK).meters;
    expect(cpu).toMatchObject({ tempText: "", stats: [] });
    expect(ram).toMatchObject({ stats: [], sub: null });
    expect(gpu).toMatchObject({ stats: [], sub: null });
    expect(network.stats).toHaveLength(2);
  });

  it("name the only interface in the title instead of a row", () => {
    const [eth0] = FULL.network!.interfaces;
    const { network } = view({ network: { ...FULL.network!, interfaces: [eth0!] } }).meters;
    expect(network.titleText).toContain("eth0");
    expect(network.others).toEqual([]);
  });

  it("do not call a quiet line busy", () => {
    const quiet = { ...FULL.network!, downBps: 1024, upBps: 0, peakBps: 1024 };
    expect(view({ network: quiet }).meters.network.bar.percent).toBeLessThan(1);
  });

  it("show the power of a GPU without known memory, and further GPUs as rows", () => {
    const bare = { ...FULL.gpus[0]!, memUsedMb: null, memTotalMb: null };
    const idle = { ...bare, name: "Second", percent: null, tempC: null };
    const { gpu } = view({ gpus: [bare, { ...bare, name: "First" }, idle] }).meters;
    expect(digitGroups(gpu.detailText)).toEqual(["131"]);
    expect(gpu.others.map(({ nameText }) => nameText)).toEqual(["First", "Second"]);
    expect(gpu.others[1]).toMatchObject({ tempText: "", bar: { percent: 0 } });
  });
});

describe("the lists", () => {
  it("have a row each", () => {
    const { drives, containers, temperatures, systems } = view().lists;
    expect([drives, containers, temperatures, systems].map(({ rows }) => rows.length)).toEqual([4, 10, 6, 5]);
    expect(digitGroups(drives.countText)).toEqual(["4"]);
    expect(digitGroups(containers.countText)).toEqual(["8", "2"]);
    expect(digitGroups(systems.countText)).toEqual(["3", "1"]);
  });

  it("are empty when the hub did not tell", () => {
    for (const { rows } of Object.values(view({}, EMPTY).lists)) expect(rows).toEqual([]);
    const { containers, temperatures, drives } = view({}, BLANK).lists;
    expect(containers.rows).toEqual([]);
    expect(temperatures.rows).toEqual([]);
    expect(drives.rows[0]!.moreText).toBeUndefined();
  });

  it("mark a drive that fails, with its temperature when it has one", () => {
    const [drive] = FULL.drives!;
    const { rows, countText } = view({
      drives: [{ ...drive!, failing: true }, { ...drive!, failing: true, tempC: null }, drive!],
    }).lists.drives;
    expect(rows.map(({ alert }) => alert)).toEqual([true, true, false]);
    expect(digitGroups(rows[0]!.tempText)).toEqual(["47"]);
    expect(digitGroups(rows[1]!.tempText)).toEqual([]);
    expect(digitGroups(countText)).toEqual(["3", "2"]);
  });

  it("show the state of a container instead of its load when it does not simply run", () => {
    const row = Object.fromEntries(view().lists.containers.rows.map((each) => [each.nameText, each]));
    expect(row["paperless"]).toMatchObject({ alert: true, detailText: "Exited (1) 2 hours ago" });
    expect(row["paperless"]!.moreText).toBeUndefined();
    expect(row["vaultwarden"]).toMatchObject({ alert: true, moreText: "Up 9 hours" });
    expect(row["nightly-backup"]!.alert).toBe(false);
    expect(row["jellyfin"]).toMatchObject({ tempText: "14.7%", bar: { percent: 100 } });
    expect(row["immich-server"]).toMatchObject({ detailText: "1.8 GB", moreText: "Up 3 days" });
  });

  it("warn about a container that is no longer reported and count it as an issue", () => {
    const running = FULL.containers![2]!;
    const missing = { ...running, name: "gone", state: "missing", status: "Last seen 4 min ago" } as const;
    const { countText, rows } = view({ containers: [missing, running] }).lists.containers;
    expect(digitGroups(countText)).toEqual(["1", "1"]);
    expect(rows[0]).toMatchObject({ alert: true, detailText: missing.status, bar: { percent: 0 } });
  });

  it("count the running containers when nothing is wrong, and need no status", () => {
    const running = { ...FULL.containers![2]!, status: "" };
    const { countText, rows } = view({ containers: [running] }).lists.containers;
    expect(digitGroups(countText)).toEqual(["1"]);
    expect(rows[0]!.moreText).toBeUndefined();
  });

  it("show the range of a temperature that moved, and none for a steady one", () => {
    const { rows } = view().lists.temperatures;
    expect(digitGroups(rows[0]!.detailText).slice(0, 2)).toEqual(["55", "67"]);
    expect(rows.find(({ nameText }) => nameText === "nvme composite")!.detailText).not.toContain("47");
  });

  it("show the numbers of the servers that are up only", () => {
    const { rows } = view().lists.systems;
    expect(rows[0]).toMatchObject({
      nameText: "garden-pi",
      alert: true,
      detailText: "",
      bar: { percent: 0 },
    });
    expect(digitGroups(rows[1]!.detailText)).toEqual(["27", "81"]);
    expect(rows[1]!.moreText).toContain("87d");
    const bare = { name: "x", state: "up", uptimeS: null, cpu: null, ram: null, disk: null } as const;
    const list = view({ systems: [bare] }).lists.systems;
    expect(list.rows[0]).toMatchObject({ tempText: "" });
    expect(list.rows[0]!.moreText).toBeUndefined();
    expect(digitGroups(list.countText)).toEqual(["1"]);
  });
});

it.each([
  [null, null],
  [59, "0m"],
  [3 * 3600 + 120, "3h 2m"],
  [90_000, "1d 1h"],
  [100 * 86_400, "100d"],
])("writes an uptime of %s seconds as %s", (seconds, text) => {
  expect(uptimeText(seconds)).toBe(text);
});

it("knows the cards with a graph", () => {
  expect(BESZEL_CARD_IDS.filter((id) => beszelGraphCard(id))).toEqual(["cpu", "ram", "network", "gpu"]);
});

describe("the round view", () => {
  const rings: BeszelStatusCard["rings"] = {
    cpu: { percent: 34, tempC: 54 },
    ram: { percent: 61, usedGb: 38.3 },
    drive: { name: "sda1", percent: 91, tempC: 38, failing: false },
    issues: 0,
  };

  it("shows CPU, RAM and the drive, and no line while the containers are fine", () => {
    const round = buildBeszelRound({ ...FULL, rings });
    expect(round.rows.map((row) => [row.percent, digitGroups(row.note)])).toEqual([
      [34, ["54"]],
      [61, ["38", "3"]],
      [91, ["38"]],
    ]);
    expect(round.issuesText).toBe("");
    expect(round.stateText).toBe("");
  });

  it("names container problems and a failing drive, and marks old values", () => {
    const drive = { name: "sda", percent: null, tempC: null, failing: true };
    const round = buildBeszelRound({ ...FULL, stale: true, rings: { ...rings, drive, issues: 2 } });
    expect(digitGroups(round.issuesText)).toEqual(["2"]);
    expect(round.rows[2]?.alert).toBe(true);
    expect(round.stateText).not.toBe("");
  });

  it("leaves out what is unknown", () => {
    const empty = { cpu: { percent: null, tempC: null }, ram: null, drive: null, issues: 0 };
    expect(buildBeszelRound({ ...FULL, rings: empty }).rows).toEqual([]);
  });

  it("gets its values whatever cards are chosen, with the fullest drive", () => {
    const some = buildBeszelStatus(BESZEL_FULL, false, ["systems"], false);
    expect(some.cpu).toBeNull();
    expect(some.rings).toEqual(FULL.rings);
    const percents = (FULL.drives ?? []).map((drive) => drive.percent ?? -1);
    expect(FULL.rings.drive?.percent).toBe(Math.max(...percents));
  });
});

/**
 * The round view rows of a server with RAM values only.
 * @param percent the load
 * @param usedGb the memory in use
 * @returns the rows
 */
const ramRows = (percent: number | null, usedGb: number | null) =>
  buildBeszelRound({ ...FULL, rings: { cpu: null, ram: { percent, usedGb }, drive: null, issues: 0 } }).rows;

describe("the round view with half known values", () => {
  it("keeps a RAM row that has only one of its two numbers", () => {
    expect(ramRows(null, 1)[0]?.percent).toBeNull();
    expect(ramRows(50, null)[0]?.note).toBe("");
  });

  it("picks a drive of known size over drives without one", () => {
    const stats = StatsSchema.parse({ efs: { a: {}, b: { d: 10, du: 5 }, c: {} } });
    const data = { ...BESZEL_FULL, detail: { ...BESZEL_FULL.detail, stats } };
    expect(buildBeszelStatus(data, false, [], false).rings.drive?.name).toBe("b");
  });
});

const DRIVE = { ...FULL.drives![0]!, failing: false };
const GPU = FULL.gpus[0]!;
const CONTAINER: BeszelContainer = { name: "a", state: "running", status: "", cpu: 50, memMb: 100 };
const SERVER: BeszelSystemRow = { name: "a", state: "up", uptimeS: 90_000, cpu: 95, ram: 20, disk: 30 };
const containerList = (...containers: readonly BeszelContainer[]) =>
  view({ containers: [...containers] }).lists.containers;
const systemRows = (...systems: readonly BeszelSystemRow[]) =>
  view({ systems: [...systems] }).lists.systems.rows;

describe("the captions", () => {
  it("name every figure, bar and graph line of the cards", () => {
    const { meters } = view({ ram: { ...FULL.ram!, arcGb: 4 } });
    for (const { titleText, stats, sub, graph } of Object.values(meters)) {
      const captions = stats.map(({ labelText }) => labelText);
      expect(new Set(captions).size).toBe(captions.length);
      expect([titleText, ...captions, sub?.labelText ?? "-"]).not.toContain("");
      expect([graph?.primaryLabel, graph?.spanText]).not.toContain("");
    }
    for (const { titleText } of Object.values(view({}, EMPTY).meters)) expect(titleText).not.toBe("");
    const { network } = view({
      network: { ...FULL.network!, interfaces: [FULL.network!.interfaces[0]!] },
    }).meters;
    expect(network.titleText).toMatch(/^\S+ · eth0$/);
  });

  it("count with a word", () => {
    expect(view({ cpu: { ...FULL.cpu!, cores: 1 } }).meters.cpu.titleText).toMatch(/ · 1 \S+$/);
    expect(view().meters.cpu.titleText).toMatch(/ · 8 \S+$/);
    expect(view({ cpu: { ...FULL.cpu!, cores: null } }).meters.cpu.titleText).toMatch(/^[^\s·]+$/);
    expect(view({ drives: [DRIVE] }).lists.drives.countText).toMatch(/^1 \S+$/);
    expect(view({ drives: [DRIVE, DRIVE] }).lists.drives.countText).toMatch(/^2 \S+$/);
    const crashed = { ...CONTAINER, state: "crashed" } as const;
    expect(containerList(crashed).countText).toMatch(/ · 1 \S+$/);
    expect(containerList(crashed, crashed).countText).toMatch(/ · 2 \S+$/);
    const sensor = FULL.temperatures![0]!;
    const count = (length: number) =>
      view({ temperatures: Array.from({ length }, () => sensor) }).lists.temperatures.countText;
    expect(count(1)).toMatch(/^1 \S+$/);
    expect(count(2)).toMatch(/^2 \S+$/);
    expect(count(0)).not.toBe("");
    expect(containerList().countText).not.toBe("");
  });

  it("tell the badges apart", () => {
    const texts = (["up", "down", "paused", "pending"] as const).map(
      (state) => view({ stale: false, state }).badgeText,
    );
    expect(texts).not.toContain("");
    expect(new Set(texts).size).toBe(4);
  });
});

describe("the figures of the cards", () => {
  it("writes the load, the shares and the memory", () => {
    const cpu = { ...FULL.cpu!, load1: 2.5, load15: 1.25, ioWait: 1.26, user: 21.4, system: 8, tempC: null };
    const shown = view({ cpu }).meters.cpu;
    expect(shown.stats.map(({ valueText }) => valueText).filter((text) => !/[dhm]$/.test(text))).toEqual([
      "2.50",
      "1.3%",
      "21.4%",
      "8%",
      "1.25",
    ]);
    expect(digitGroups(shown.detailText)).toEqual(["2", "50"]);
    expect(view({ cpu: { ...cpu, load1: null } }).meters.cpu.detailText).toBe(PLACEHOLDER);

    const ram = { ...FULL.ram!, usedGb: 10, totalGb: 32, cacheGb: 5, arcGb: null };
    expect(view({ ram }).meters.ram.stats.map(({ valueText }) => digitGroups(valueText))).toEqual([
      ["22"],
      ["5"],
    ]);
    expect(view().meters.ram).toMatchObject({ tempText: "", threads: [], others: [] });
    expect(view().meters.cpu.others).toEqual([]);
    expect(view().meters.gpu.threads).toEqual([]);
    expect(view().meters.network.threads).toEqual([]);
    expect(view().meters.network.tempText).toBe("");
    expect(view({}, EMPTY).meters.cpu.tempText).toBe("");
  });

  it.each([
    [10, null],
    [null, 32],
  ])("needs both sizes of the RAM (%s of %s)", (usedGb, totalGb) => {
    const { ram } = view({ ram: { ...FULL.ram!, usedGb, totalGb, cacheGb: null, arcGb: null } }).meters;
    expect(ram).toMatchObject({ detailText: PLACEHOLDER, stats: [] });
  });

  it("writes the video memory in GB", () => {
    const { gpu } = view({ gpus: [{ ...GPU, memUsedMb: 4096, memTotalMb: 16_384 }] }).meters;
    expect(digitGroups(gpu.detailText)).toEqual(["4", "16"]);
    expect(gpu.sub?.bar.percent).toBe(25);
    expect(gpu.stats.map(({ valueText }) => digitGroups(valueText))).toEqual([["131"], ["4"], ["12"]]);
  });

  it.each([
    [4096, null, 2],
    [null, 16_384, 1],
  ])(
    "shows the power when the video memory is only half known (%s of %s)",
    (memUsedMb, memTotalMb, count) => {
      const { gpu } = view({ gpus: [{ ...GPU, memUsedMb, memTotalMb }] }).meters;
      expect(digitGroups(gpu.detailText)).toEqual(["131"]);
      expect(gpu.sub).toBeNull();
      expect(gpu.stats).toHaveLength(count);
    },
  );

  it("writes the load of a further GPU", () => {
    const rows = view({ gpus: [GPU, { ...GPU, percent: 33 }, { ...GPU, percent: null }] }).meters.gpu.others;
    expect(rows.map(({ detailText }) => detailText)).toEqual(["33%", PLACEHOLDER]);
  });

  it("draws the speeds against the peak of the last hour", () => {
    const mb = 1024 ** 2;
    const eth = { name: "eth0", downBps: 20 * mb, upBps: 50 * mb };
    const wg = { name: "wg0", downBps: 100 * mb, upBps: 0 };
    const network = {
      downBps: 25 * mb,
      upBps: 7 * mb,
      peakBps: 100 * mb,
      trafficGb: 3,
      interfaces: [eth, wg],
    };
    const shown = view({ network }).meters.network;
    expect(shown.bar.percent).toBe(25);
    expect(digitGroups(shown.detailText)).toEqual(["7"]);
    expect(shown.stats.map(({ valueText }) => digitGroups(valueText))).toEqual([["25"], ["7"], ["3"]]);
    expect(shown.others.map(({ bar }) => [bar.percent, bar.level])).toEqual([
      [50, "normal"],
      [100, "normal"],
    ]);
    expect(shown.others[0]).toMatchObject({ tempText: "" });
    expect(digitGroups(shown.others[0]!.detailText)).toEqual(["20", "50"]);
    expect(view({ network: { ...network, trafficGb: null } }).meters.network.stats).toHaveLength(2);
    expect(view({ network: { ...network, downBps: 100 * mb } }).meters.network.bar.level).toBe("normal");
  });

  it("warns about full memory but not about full load", () => {
    const { cpu, ram, gpu } = view({
      cpu: { ...FULL.cpu!, percent: 99 },
      ram: { ...FULL.ram!, percent: 99 },
      gpus: [
        { ...GPU, percent: 99 },
        { ...GPU, percent: 99 },
      ],
    }).meters;
    expect([cpu.bar.level, gpu.bar.level, gpu.others[0]?.bar.level]).toEqual(["normal", "normal", "normal"]);
    expect(ram.bar.level).not.toBe("normal");
  });

  it("spreads a graph over the full hour", () => {
    const { graph } = view().meters.cpu;
    expect(graph?.primaryPath).toMatch(/^M\d/);
    expect(graph?.primaryPath).not.toMatch(/NaN|undefined/);
  });
});

describe("the rows of the lists", () => {
  it("writes the sizes and the speeds of a drive only when both numbers are known", () => {
    const full = { ...DRIVE, percent: 95, usedGb: 50, totalGb: 400, readBps: 2048, writeBps: 4096 };
    const rows = view({
      drives: [
        full,
        { ...full, percent: null, totalGb: null, readBps: null },
        { ...full, percent: null, usedGb: null, writeBps: null },
      ],
    }).lists.drives.rows;
    expect(digitGroups(rows[0]!.detailText)).toEqual(["95", "50", "400"]);
    expect(digitGroups(rows[0]!.moreText!)).toEqual(["2", "4"]);
    expect(rows[0]!.bar.level).not.toBe("normal");
    for (const row of rows.slice(1)) {
      expect(row.detailText).toBe(PLACEHOLDER);
      expect(row.moreText).toBeUndefined();
    }
  });

  it("names the failure of a drive without a temperature", () => {
    const [row] = view({ drives: [{ ...DRIVE, failing: true, tempC: null }] }).lists.drives.rows;
    expect(row!.tempText).toMatch(/^\S+$/);
    expect(row!.tempText).not.toContain(PLACEHOLDER);
  });

  it("tells every state of a container that does not simply run", () => {
    const states = ["starting", "unhealthy", "paused", "stopped", "crashed", "missing"] as const;
    const { rows } = containerList(...states.map((state) => ({ ...CONTAINER, state, status: "since" })));
    const texts = rows.map(({ tempText }) => tempText);
    expect(texts).not.toContain("");
    expect(new Set(texts).size).toBe(states.length);
    const [starting, unhealthy, paused] = rows;
    expect(digitGroups(starting!.detailText)).toEqual(["50", "100"]);
    expect(digitGroups(unhealthy!.detailText)).toEqual(["50", "100"]);
    expect(paused).toMatchObject({ detailText: "since", bar: { percent: 0 } });
    expect(paused!.moreText).toBeUndefined();
  });

  it("writes the memory of a container in GB from 1000 MB on", () => {
    const { rows } = containerList({ ...CONTAINER, memMb: 999 }, { ...CONTAINER, memMb: 1000 });
    expect(rows.map(({ detailText }) => detailText)).toEqual(["999 MB", "1 GB"]);
  });

  it("draws the containers against the busiest one", () => {
    const { rows } = containerList(CONTAINER, { ...CONTAINER, cpu: 100 });
    expect(rows.map(({ bar }) => [bar.percent, bar.level])).toEqual([
      [50, "normal"],
      [100, "normal"],
    ]);
  });

  it("warns about a hot sensor and says something about a steady one", () => {
    const [row] = view({ temperatures: [{ name: "a", tempC: 97, minC: 97, maxC: 97 }] }).lists.temperatures
      .rows;
    expect(row!.bar.level).not.toBe("normal");
    expect(row!.detailText).not.toBe("");
  });

  it("shows load and uptime of a server only while it is up", () => {
    const [up, down, paused] = systemRows(
      SERVER,
      { ...SERVER, state: "down" },
      { ...SERVER, state: "paused" },
    );
    expect(up).toMatchObject({ alert: false, bar: { percent: 95 } });
    expect(up!.bar.level).not.toBe("normal");
    expect(up!.tempText).toMatch(/^\S+ 95%$/);
    expect(up!.detailText).toMatch(/^\S+ 20% · \S+ 30%$/);
    expect(up!.moreText).toContain("1d 1h");
    for (const row of [down!, paused!]) {
      expect(row).toMatchObject({ detailText: "", bar: { percent: 0 } });
      expect(row.tempText).not.toBe("");
      expect(row.moreText).toBeUndefined();
    }
    expect(down!.tempText).not.toBe(paused!.tempText);
  });
});

const roundOf = (rings: Partial<BeszelStatusCard["rings"]>) =>
  buildBeszelRound({ ...FULL, rings: { cpu: null, ram: null, drive: null, issues: 0, ...rings } });

describe("the rows of the round view", () => {
  it("keeps a CPU row that has only one of its two numbers", () => {
    expect(roundOf({ cpu: { percent: 50, tempC: null } }).rows).toHaveLength(1);
    expect(roundOf({ cpu: { percent: null, tempC: 50 } }).rows).toHaveLength(1);
  });

  it("drops a RAM row without any number", () => {
    expect(roundOf({ ram: { percent: null, usedGb: null } }).rows).toEqual([]);
  });

  it("is an overview that names its rows, a failing drive and the number of problems", () => {
    const round = roundOf({
      cpu: { percent: 1, tempC: null },
      ram: { percent: 2, usedGb: null },
      drive: { name: "sda", percent: 3, tempC: null, failing: true },
      issues: 1,
    });
    expect(round.kind).toBe("overview");
    for (const { name } of round.rows) expect(name).not.toBe("");
    expect(round.rows[2]!.note).not.toBe("");
    expect(round.issuesText).toMatch(/^1 \S+$/);
    expect(roundOf({ issues: 2 }).issuesText).toMatch(/^2 \S+$/);
  });
});
