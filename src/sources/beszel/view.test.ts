import { describe, expect, it } from "vitest";
import { digitGroups } from "../../testUtils";
import { StatsSchema } from "./host/answers";
import { buildBeszelStatus } from "./host/status";
import { BESZEL_CARD_IDS } from "./model";
import type { BeszelStatusCard } from "./model";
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
