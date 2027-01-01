import { describe, expect, it } from "vitest";
import type { LhmLayout, LhmStatusCard } from "./model";
import { LHM_SPAN, buildLhmRound, buildLhmStatusView, lhmGraphCard, lhmSingleCard } from "./view";
import { LHM_HISTORY_POINTS } from "./intervals";
import { formatGbPair, formatRate, graphView, rateGraphView } from "../../sourcekit/meterView";
import type { MeterView } from "../../sourcekit/meterView";
import { digitGroups } from "../../testUtils";
import { PLACEHOLDER } from "../../sourcekit/format";

const FULL: LhmStatusCard = {
  kind: "status",
  stale: false,
  cpu: {
    cores: 8,
    percent: 42,
    tempC: 62,
    clockMhz: 4850,
    clockMaxMhz: 5120,
    powerW: 68,
    threads: [9, 2, 100],
  },
  gpu: {
    name: "RTX 4080",
    percent: 78,
    tempC: 67,
    memUsedMb: 11674,
    memTotalMb: 16384,
    powerW: 93,
    clockMhz: 2170,
    memClockMhz: 600,
    hotSpotC: null,
    memTempC: null,
    fps: null,
    others: [{ name: "UHD Graphics", percent: 3, tempC: 41 }],
  },
  ram: {
    percent: 29,
    usedGb: 18.5,
    totalGb: 63.1,
    freeGb: 44.6,
    tempC: 46,
    modules: 2,
    virtualPercent: 34,
    virtualUsedGb: 23,
    virtualTotalGb: 67.1,
  },
  drives: [
    { name: "NVMe", percent: 64, usedGb: 640, totalGb: 1000, tempC: 39 },
    { name: "Data", percent: 95, usedGb: 1900, totalGb: 2000, tempC: null },
  ],
  network: {
    name: "Ethernet",
    percent: 12,
    downBps: 12 * 1024 ** 2,
    upBps: 2048,
    downloadedGb: 120.3,
    uploadedGb: 8.3,
    others: [{ name: "Wi-Fi", percent: 3, downBps: 0, upBps: 1024 }],
  },
  history: { cpu: null, gpu: null, ram: null, network: null },
  rings: { cpu: null, gpu: null, ram: null },
};

const ALL: LhmLayout = ["cpu", "gpu", "ram", "drives"];

const EMPTY: LhmStatusCard = {
  kind: "status",
  stale: true,
  cpu: null,
  gpu: null,
  ram: null,
  drives: [],
  network: null,
  history: { cpu: null, gpu: null, ram: null, network: null },
  rings: { cpu: null, gpu: null, ram: null },
};

describe("buildLhmStatusView", () => {
  it("fills every card of a complete answer", () => {
    const view = buildLhmStatusView(FULL, ALL);
    expect(view.badge).toBe("live");
    expect(digitGroups(view.cpu.titleText)).toEqual(["8"]);
    expect(digitGroups(view.cpu.tempText)).toEqual(["62"]);
    expect(digitGroups(view.cpu.percentText)).toEqual(["42"]);
    expect(digitGroups(view.cpu.detailText)).toEqual(["4", "85", "68"]);
    expect(view.cpu.bar).toEqual({ percent: 42, level: "normal" });
    expect(view.gpu.titleText).toContain("RTX 4080");
    expect(digitGroups(view.gpu.detailText)).toEqual(["11", "4", "16"]);
    // Full load is no warning for CPU and GPU.
    expect(buildLhmStatusView({ ...FULL, gpu: { ...FULL.gpu!, percent: 100 } }, ALL).gpu.bar.level).toBe(
      "normal",
    );
    expect(digitGroups(view.ram.detailText)).toEqual(["18", "5", "63"]);
    expect(digitGroups(view.ram.tempText)).toEqual(["46"]);
    expect(digitGroups(view.drives.countText)).toEqual(["2"]);
    expect(view.drives.rows).toHaveLength(2);
    expect(view.drives.rows[0]?.nameText).toBe("NVMe");
    expect(digitGroups(view.drives.rows[0]?.detailText ?? "")).toEqual(["64", "640", "1000"]);
    expect(digitGroups(view.drives.rows[0]?.tempText ?? "")).toEqual(["39"]);
    expect(view.drives.rows[1]?.tempText).toBe("");
    expect(view.drives.rows[1]?.bar).toEqual({ percent: 95, level: "critical" });
    expect(digitGroups(view.drives.rows[1]?.detailText ?? "")).toEqual(["95", "1900", "2000"]);
  });

  it("uses the singular for one core and one drive", () => {
    const view = buildLhmStatusView(
      { ...FULL, cpu: { ...FULL.cpu!, cores: 1 }, drives: [FULL.drives[0]!] },
      ALL,
    );
    expect(view.cpu.titleText).not.toBe(buildLhmStatusView(FULL, ALL).cpu.titleText.replace("8", "1"));
    expect(view.drives.countText).not.toBe(buildLhmStatusView(FULL, ALL).drives.countText.replace("2", "1"));
  });

  it("shows placeholders without data and marks a stale card", () => {
    const view = buildLhmStatusView(EMPTY, ALL);
    expect(view.badge).toBe("stale");
    for (const meter of [view.cpu, view.gpu, view.ram, view.network]) {
      expect(digitGroups(meter.percentText)).toEqual([]);
      expect(digitGroups(meter.detailText)).toEqual([]);
      expect(meter.bar.percent).toBe(0);
    }
    expect(view.ram.tempText).toBe("");
    expect(view.cpu.tempText).not.toBe("");
    expect(view.drives.rows).toEqual([]);
    expect(view.drives.countText).not.toBe("");
  });

  it("leaves out unknown parts of a line", () => {
    const view = buildLhmStatusView(
      {
        kind: "status",
        stale: false,
        cpu: {
          cores: null,
          percent: null,
          tempC: null,
          clockMhz: null,
          clockMaxMhz: null,
          powerW: 35,
          threads: [],
        },
        gpu: {
          name: "GPU",
          percent: 5,
          tempC: null,
          memUsedMb: 100,
          memTotalMb: null,
          powerW: null,
          clockMhz: null,
          memClockMhz: null,
          hotSpotC: null,
          memTempC: null,
          fps: null,
          others: [],
        },
        ram: {
          percent: 50,
          usedGb: null,
          totalGb: 32,
          freeGb: null,
          tempC: null,
          modules: 0,
          virtualPercent: null,
          virtualUsedGb: null,
          virtualTotalGb: null,
        },
        drives: [{ name: "Disk", percent: null, usedGb: null, totalGb: 500, tempC: 30 }],
        network: null,
        history: { cpu: null, gpu: null, ram: null, network: null },
        rings: { cpu: null, gpu: null, ram: null },
      },
      ALL,
    );
    expect(view.cpu.titleText).toBe(buildLhmStatusView(EMPTY, ALL).cpu.titleText);
    expect(digitGroups(view.cpu.detailText)).toEqual(["35"]);
    const clockOnly = buildLhmStatusView({ ...FULL, cpu: { ...FULL.cpu!, powerW: null } }, ALL);
    expect(digitGroups(clockOnly.cpu.detailText)).toEqual(["4", "85"]);
    expect(digitGroups(view.gpu.detailText)).toEqual([]);
    expect(view.ram.tempText).toBe("");
    expect(digitGroups(view.ram.detailText)).toEqual([]);
    expect(digitGroups(view.drives.rows[0]?.detailText ?? "")).toEqual([]);
    expect(digitGroups(view.drives.rows[0]?.tempText ?? "")).toEqual(["30"]);
    expect(view.drives.rows[0]?.bar).toEqual({ percent: 0, level: "normal" });
  });
});

describe("the extras of the cards", () => {
  it("carries the layout through", () => {
    expect(buildLhmStatusView(FULL, ["drives", "cpu"]).layout).toEqual(["drives", "cpu"]);
  });

  it("gives the CPU its thread loads and its clock, peak and power figures", () => {
    const { cpu } = buildLhmStatusView(FULL, ALL);
    expect(cpu.threads).toEqual([9, 2, 100]);
    expect(cpu.sub).toBeNull();
    expect(cpu.others).toEqual([]);
    expect(cpu.stats).toHaveLength(3);
    expect(cpu.stats.map((stat) => digitGroups(stat.valueText))).toEqual([["4", "85"], ["5", "12"], ["68"]]);
  });

  it("gives the GPU a video memory bar, its figures and the other GPUs", () => {
    const { gpu } = buildLhmStatusView(FULL, ALL);
    expect(gpu.sub?.bar).toEqual({ percent: 71, level: "normal" });
    expect(digitGroups(gpu.sub?.valueText ?? "")).toEqual(["11", "4", "16"]);
    // Below 1 GHz the clock is shown in MHz.
    expect(gpu.stats.map((stat) => digitGroups(stat.valueText))).toEqual([["93"], ["2", "17"], ["600"]]);
    expect(gpu.others).toHaveLength(1);
    expect(gpu.others[0]?.nameText).toBe("UHD Graphics");
    expect(digitGroups(gpu.others[0]?.tempText ?? "")).toEqual(["41"]);
    expect(digitGroups(gpu.others[0]?.detailText ?? "")).toEqual(["3"]);
    expect(gpu.others[0]?.bar).toEqual({ percent: 3, level: "normal" });
  });

  it("shows another GPU without load or temperature plainly", () => {
    const { gpu } = buildLhmStatusView(
      { ...FULL, gpu: { ...FULL.gpu!, others: [{ name: "Idle", percent: null, tempC: null }] } },
      ALL,
    );
    expect(gpu.others[0]?.tempText).toBe("");
    expect(digitGroups(gpu.others[0]?.detailText ?? "")).toEqual([]);
    expect(gpu.others[0]?.bar.percent).toBe(0);
  });

  it("gives the RAM a virtual memory bar and its free memory and module count", () => {
    const { ram } = buildLhmStatusView(FULL, ALL);
    expect(ram.sub?.bar).toEqual({ percent: 34, level: "normal" });
    expect(digitGroups(ram.sub?.valueText ?? "")).toEqual(["23", "67"]);
    expect(ram.stats.map((stat) => digitGroups(stat.valueText))).toEqual([["44", "6"], ["2"]]);
  });

  it("gives the network its speeds, traffic and the other adapters", () => {
    const { network } = buildLhmStatusView(FULL, ALL);
    expect(network.titleText).toContain("Ethernet");
    expect(network.tempText).toBe("");
    expect(digitGroups(network.percentText)).toEqual(["12"]);
    expect(network.bar).toEqual({ percent: 12, level: "normal" });
    expect(digitGroups(network.detailText)).toEqual(["12", "2"]);
    expect(network.detailText).toContain("↓");
    expect(network.detailText).toContain("↑");
    expect(network.stats.map((stat) => digitGroups(stat.valueText))).toEqual([["12"], ["2"], ["129"]]);
    expect(network.others).toHaveLength(1);
    expect(network.others[0]?.nameText).toBe("Wi-Fi");
    expect(network.others[0]?.tempText).toBe("");
    expect(digitGroups(network.others[0]?.detailText ?? "")).toEqual(["0", "1"]);
    expect(network.others[0]?.bar).toEqual({ percent: 3, level: "normal" });
  });

  it("leaves out unknown network values", () => {
    const { network } = buildLhmStatusView(
      {
        ...FULL,
        network: {
          name: "Ethernet",
          percent: null,
          downBps: null,
          upBps: 1024,
          downloadedGb: null,
          uploadedGb: 2,
          others: [{ name: "Idle", percent: null, downBps: null, upBps: null }],
        },
      },
      ALL,
    );
    expect(network.detailText).not.toContain("↓");
    expect(network.detailText).toContain("↑");
    expect(network.stats.map((stat) => stat.labelText)).toEqual(["Up", "Traffic"]);
    expect(digitGroups(network.others[0]?.detailText ?? "")).toEqual([]);
    const noTraffic = buildLhmStatusView(
      { ...FULL, network: { ...FULL.network!, downloadedGb: null, uploadedGb: null } },
      ALL,
    );
    expect(noTraffic.network.stats.map((stat) => stat.labelText)).toEqual(["Down", "Up"]);
  });

  it("shows the network traffic in GB or TB and leaves out a missing upload speed", () => {
    const small = buildLhmStatusView(
      { ...FULL, network: { ...FULL.network!, downloadedGb: 1.2, uploadedGb: null, upBps: null } },
      ALL,
    ).network;
    expect(small.stats.map((stat) => stat.labelText)).toEqual(["Down", "Traffic"]);
    expect(small.stats[1]?.valueText).toContain("GB");
    expect(digitGroups(small.stats[1]?.valueText ?? "")).toEqual(["1", "2"]);
    const huge = buildLhmStatusView(
      { ...FULL, network: { ...FULL.network!, downloadedGb: 2000, uploadedGb: 100 } },
      ALL,
    ).network;
    expect(huge.stats[2]?.valueText).toContain("TB");
    expect(digitGroups(huge.stats[2]?.valueText ?? "")).toEqual(["2", "1"]);
  });

  it("calculates a bar from the amounts when the percentage is missing", () => {
    const { ram, gpu } = buildLhmStatusView(
      {
        ...FULL,
        ram: { ...FULL.ram!, virtualPercent: null, virtualUsedGb: 50, virtualTotalGb: 100 },
        gpu: { ...FULL.gpu!, memUsedMb: 0, memTotalMb: 0 },
      },
      ALL,
    );
    expect(ram.sub?.bar.percent).toBe(50);
    expect(ram.sub?.bar.level).toBe("normal");
    // No total: an empty bar instead of a division by zero.
    expect(gpu.sub?.bar.percent).toBe(0);
  });

  it("leaves out extras whose values are unknown, and has none without data", () => {
    const view = buildLhmStatusView(
      {
        ...FULL,
        gpu: { ...FULL.gpu!, memTotalMb: null, powerW: null, clockMhz: null, memClockMhz: null },
        ram: { ...FULL.ram!, virtualUsedGb: null, freeGb: null, modules: 0 },
      },
      ALL,
    );
    expect(view.gpu.sub).toBeNull();
    const noUsed = buildLhmStatusView({ ...FULL, gpu: { ...FULL.gpu!, memUsedMb: null } }, ALL);
    expect(noUsed.gpu.sub).toBeNull();
    expect(view.gpu.stats).toEqual([]);
    expect(view.ram.sub).toBeNull();
    expect(view.ram.stats).toEqual([]);
    const empty = buildLhmStatusView(EMPTY, ALL);
    for (const meter of [empty.cpu, empty.gpu, empty.ram, empty.network]) {
      expect(meter.sub).toBeNull();
      expect(meter.stats).toEqual([]);
      expect(meter.threads).toEqual([]);
      expect(meter.others).toEqual([]);
    }
    const noClocks = buildLhmStatusView(
      { ...FULL, cpu: { ...FULL.cpu!, clockMhz: null, clockMaxMhz: null, powerW: null } },
      ALL,
    );
    expect(noClocks.cpu.stats).toEqual([]);
  });
});

describe("number formats: boundaries", () => {
  it("switches to terabytes at exactly 10 000 GB", () => {
    expect(digitGroups(formatGbPair(5000, 10_000, "/"))).toEqual(["4", "9", "9", "8"]);
    expect(formatGbPair(5000, 10_000, "/")).toContain("TB");
  });

  it("keeps a decimal for a total below 10 and drops it from a used size of 100 on", () => {
    expect(digitGroups(formatGbPair(1, 2.5, "/"))).toEqual(["1", "2", "5"]);
    expect(digitGroups(formatGbPair(640.46, 1000, "/"))).toEqual(["640", "1000"]);
  });

  it("changes the unit of a rate exactly at 1000 of the smaller one", () => {
    expect(digitGroups(formatRate(1000 * 1024))).toEqual(["1"]);
    expect(digitGroups(formatRate(1000 * 1024 ** 2))).toEqual(["1"]);
    expect(digitGroups(formatRate(999 * 1024 ** 2))).toEqual(["999"]);
  });

  it("drops the decimal of a rate from 100 MB/s on", () => {
    expect(digitGroups(formatRate(250.46 * 1024 ** 2))).toEqual(["250"]);
    expect(digitGroups(formatRate(99.46 * 1024 ** 2))).toEqual(["99", "5"]);
  });

  it("shows a clock of exactly 1000 MHz in GHz", () => {
    const { cpu } = buildLhmStatusView(
      { ...FULL, cpu: { ...FULL.cpu!, clockMhz: 1000, clockMaxMhz: 999 } },
      ALL,
    );
    expect(cpu.stats.map((stat) => digitGroups(stat.valueText))).toEqual([["1", "00"], ["999"], ["68"]]);
  });

  it("switches the network traffic to terabytes at exactly 1000 GB", () => {
    const { network } = buildLhmStatusView(
      { ...FULL, network: { ...FULL.network!, downloadedGb: 1000, uploadedGb: null } },
      ALL,
    );
    expect(digitGroups(network.stats[2]?.valueText ?? "")).toEqual(["1"]);
  });
});

/**
 * The CPU card of the full test card with some values replaced.
 * @param patch the CPU values to replace
 * @returns the CPU view
 */
function cpuViewWith(patch: Partial<NonNullable<LhmStatusCard["cpu"]>>): MeterView {
  return buildLhmStatusView({ ...FULL, cpu: { ...FULL.cpu!, ...patch } }, ALL).cpu;
}

/**
 * The GPU card of the full test card with some values replaced.
 * @param patch the GPU values to replace
 * @returns the GPU view
 */
function gpuViewWith(patch: Partial<NonNullable<LhmStatusCard["gpu"]>>): MeterView {
  return buildLhmStatusView({ ...FULL, gpu: { ...FULL.gpu!, ...patch } }, ALL).gpu;
}

/**
 * The network card of the full test card with the given speeds, also for its one other adapter.
 * @param downBps the download speed in bytes per second, null when unknown
 * @param upBps the upload speed in bytes per second, null when unknown
 * @returns the network view
 */
function networkViewWith(downBps: number | null, upBps: number | null): MeterView {
  return buildLhmStatusView(
    {
      ...FULL,
      network: {
        ...FULL.network!,
        downBps,
        upBps,
        others: [{ name: "Other", percent: 1, downBps, upBps }],
      },
    },
    ALL,
  ).network;
}

describe("unknown parts of a line", () => {
  it("shows the known parts of the CPU detail line alone, or the placeholder", () => {
    const powerOnly = cpuViewWith({ percent: null, clockMhz: null, clockMaxMhz: null, powerW: 35 });
    expect(powerOnly.percentText).toBe(PLACEHOLDER);
    expect(powerOnly.stats.length).toBe(1);
    expect(powerOnly.detailText).toBe(powerOnly.stats[0]?.valueText);
    const clockOnly = cpuViewWith({ clockMhz: 4850, clockMaxMhz: null, powerW: null });
    expect(clockOnly.stats.length).toBe(1);
    expect(clockOnly.detailText).toBe(clockOnly.stats[0]?.valueText);
    expect(cpuViewWith({ clockMhz: null, powerW: null }).detailText).toBe(PLACEHOLDER);
  });

  it("shows the placeholder for a GPU without a usable video memory size", () => {
    expect(gpuViewWith({ memTotalMb: null }).detailText).toBe(PLACEHOLDER);
    expect(gpuViewWith({ memUsedMb: null }).detailText).toBe(PLACEHOLDER);
  });

  it("shows the placeholder for a RAM size or a drive size that is only half known", () => {
    const view = buildLhmStatusView(
      {
        ...FULL,
        ram: { ...FULL.ram!, usedGb: 18.5, totalGb: null },
        drives: [{ name: "Disk", percent: null, usedGb: 640, totalGb: null, tempC: null }],
      },
      ALL,
    );
    expect(view.ram.detailText).toBe(PLACEHOLDER);
    expect(view.drives.rows[0]?.detailText).toBe(PLACEHOLDER);
  });

  it("shows the placeholder for every meter without data", () => {
    const view = buildLhmStatusView(EMPTY, ALL);
    for (const meter of [view.cpu, view.gpu, view.ram, view.network]) {
      expect(meter.percentText).toBe(PLACEHOLDER);
      expect(meter.detailText).toBe(PLACEHOLDER);
    }
  });

  it("joins the two directions of a network line with white space and never leaves a gap for an unknown one", () => {
    const both = networkViewWith(2048, 1024);
    expect(both.detailText).toMatch(/\s↑/);
    expect(both.detailText).toContain("↓");
    expect(both.detailText).toContain("↑");
    for (const network of [networkViewWith(2048, null), networkViewWith(null, 1024)]) {
      expect(network.detailText).toBe(network.detailText.trim());
      expect(network.others[0]?.detailText).toBe(network.detailText);
    }
    const none = networkViewWith(null, null);
    expect(none.detailText).toBe(PLACEHOLDER);
    expect(none.others[0]?.detailText).toBe(PLACEHOLDER);
  });
});

describe("usage bars", () => {
  it("never warns for load bars, even at full load", () => {
    const view = buildLhmStatusView(
      {
        ...FULL,
        cpu: { ...FULL.cpu!, percent: 100 },
        gpu: { ...FULL.gpu!, others: [{ name: "Other", percent: 100, tempC: null }] },
        network: {
          ...FULL.network!,
          percent: 100,
          others: [{ name: "Other", percent: 100, downBps: 0, upBps: 0 }],
        },
      },
      ALL,
    );
    expect(view.cpu.bar).toEqual({ percent: 100, level: "normal" });
    expect(view.gpu.others[0]?.bar).toEqual({ percent: 100, level: "normal" });
    expect(view.network.bar).toEqual({ percent: 100, level: "normal" });
    expect(view.network.others[0]?.bar).toEqual({ percent: 100, level: "normal" });
  });

  it("warns on the main bar of the RAM card, and not on an empty one", () => {
    expect(buildLhmStatusView({ ...FULL, ram: { ...FULL.ram!, percent: 95 } }, ALL).ram.bar).toEqual({
      percent: 95,
      level: "critical",
    });
    expect(buildLhmStatusView({ ...FULL, ram: { ...FULL.ram!, percent: null } }, ALL).ram.bar).toEqual({
      percent: 0,
      level: "normal",
    });
  });

  it("warns for the memory bars of RAM and the video memory", () => {
    const view = buildLhmStatusView(
      {
        ...FULL,
        ram: { ...FULL.ram!, virtualPercent: 95 },
        gpu: { ...FULL.gpu!, memUsedMb: 15_000, memTotalMb: 16_384 },
      },
      ALL,
    );
    expect(view.ram.sub?.bar).toEqual({ percent: 95, level: "critical" });
    expect(view.gpu.sub?.bar.level).toBe("critical");
  });
});

describe("the structure of the texts", () => {
  it("gives every card a title and every badge state its own text", () => {
    for (const card of [FULL, EMPTY]) {
      const view = buildLhmStatusView(card, ALL);
      for (const meter of [view.cpu, view.gpu, view.ram, view.network]) expect(meter.titleText).not.toBe("");
    }
    const live = buildLhmStatusView(FULL, ALL).badgeText;
    const stale = buildLhmStatusView({ ...FULL, stale: true }, ALL).badgeText;
    expect(live).not.toBe("");
    expect(stale).not.toBe("");
    expect(live).not.toBe(stale);
  });

  it("captions every figure and sub bar, with a different caption for each", () => {
    const view = buildLhmStatusView(FULL, ALL);
    for (const meter of [view.cpu, view.gpu, view.ram, view.network]) {
      const labels = meter.stats.map((stat) => stat.labelText);
      expect(labels.length).toBeGreaterThan(0);
      for (const label of labels) expect(label).not.toBe("");
      expect(new Set(labels).size).toBe(labels.length);
    }
    expect(view.gpu.sub?.labelText).not.toBe("");
    expect(view.ram.sub?.labelText).not.toBe("");
    expect(view.gpu.sub?.labelText).not.toBe(view.ram.sub?.labelText);
  });

  it("gives only the CPU threads and only the GPU and the network other rows", () => {
    const view = buildLhmStatusView(FULL, ALL);
    expect(view.gpu.threads.length).toBe(0);
    expect(view.ram.threads.length).toBe(0);
    expect(view.ram.others.length).toBe(0);
    expect(view.network.threads.length).toBe(0);
  });

  it("leaves the temperature of the network card empty and shows no count without drives", () => {
    const view = buildLhmStatusView(EMPTY, ALL);
    expect(view.network.tempText).toBe("");
    expect(digitGroups(view.drives.countText)).toEqual([]);
    expect(digitGroups(buildLhmStatusView({ ...EMPTY, drives: FULL.drives }, ALL).drives.countText)).toEqual([
      "2",
    ]);
  });
});

describe("the span of the graphs", () => {
  it("has one point per poll and names two and a half minutes", () => {
    expect(LHM_SPAN.points).toBe(LHM_HISTORY_POINTS);
    expect(digitGroups(LHM_SPAN.text)).toEqual(["2", "5"]);
  });
});

describe("lhmGraphCard", () => {
  it("lets the CPU, GPU, RAM and network card draw a graph in every layout", () => {
    for (const card of ["cpu", "gpu", "ram", "network"] as const) {
      expect(lhmGraphCard([card], card), card).toBe(true);
    }
    expect(lhmGraphCard(["cpu", "gpu", "ram"], "ram")).toBe(true);
    expect(lhmGraphCard(["cpu", "ram", "drives", "network"], "network")).toBe(true);
  });

  it("gives no graph to a card that is not on the screen or to the drives", () => {
    expect(lhmGraphCard(["cpu", "ram"], "gpu")).toBe(false);
    expect(lhmGraphCard([], "cpu")).toBe(false);
    expect(lhmGraphCard(["network", "drives"], "drives")).toBe(false);
    expect(lhmGraphCard(["drives"], "drives")).toBe(false);
  });
});

describe("a card with a graph", () => {
  const cpuHistory = { load: [10, 20], temp: [40, 41] };
  const gpuHistory = { load: [70, 80], temp: [60, 61] };
  const ramHistory = { load: [30, 35], temp: [null, null] };
  const networkHistory = { down: [1024, 2048], up: [0, 512] };
  const history = { cpu: cpuHistory, gpu: gpuHistory, ram: ramHistory, network: networkHistory };

  it("gives the graph to the card that is alone, and to no other", () => {
    const cpuOnly = buildLhmStatusView({ ...FULL, history }, ["cpu"]);
    expect(cpuOnly.cpu.graph?.primaryPath).toBe(graphView(cpuHistory, LHM_SPAN)?.primaryPath);
    expect(cpuOnly.gpu.graph).toBeNull();
    const gpuOnly = buildLhmStatusView({ ...FULL, history }, ["gpu"]);
    expect(gpuOnly.gpu.graph).toEqual(graphView(gpuHistory, LHM_SPAN));
    expect(gpuOnly.cpu.graph).toBeNull();
    const ramOnly = buildLhmStatusView({ ...FULL, history }, ["ram"]);
    expect(ramOnly.ram.graph).toEqual(graphView(ramHistory, LHM_SPAN, "Used"));
    expect([ramOnly.cpu.graph, ramOnly.gpu.graph, ramOnly.network.graph]).toEqual([null, null, null]);
    const networkOnly = buildLhmStatusView({ ...FULL, history }, ["network"]);
    expect(networkOnly.network.graph).toEqual(rateGraphView(networkHistory, LHM_SPAN));
    expect([networkOnly.cpu.graph, networkOnly.gpu.graph, networkOnly.ram.graph]).toEqual([null, null, null]);
    expect(buildLhmStatusView(FULL, ["cpu"]).cpu.graph).toBeNull();
    expect(buildLhmStatusView(EMPTY, ["cpu"]).cpu.graph).toBeNull();
  });

  it("calls the first line of the RAM graph Used, and the lines of the network graph Down and Up", () => {
    const view = buildLhmStatusView({ ...FULL, history }, ["ram", "network"]);
    expect(view.ram.graph).toMatchObject({
      primaryLabel: "Used",
      secondaryLabel: "Temp",
      hasSecondary: false,
    });
    expect(view.network.graph).toMatchObject({
      primaryLabel: "Down",
      secondaryLabel: "Up",
      hasSecondary: true,
    });
  });

  it("gives each of two cards its own graph, and none to the cards without one", () => {
    const both = buildLhmStatusView({ ...FULL, history }, ["cpu", "gpu"]);
    expect(both.cpu.graph).toEqual(graphView(cpuHistory, LHM_SPAN));
    expect(both.gpu.graph).toEqual(graphView(gpuHistory, LHM_SPAN));
    expect(both.ram.graph).toBeNull();
    expect(both.network.graph).toBeNull();
    const withRam = buildLhmStatusView({ ...FULL, history }, ["ram", "gpu"]);
    expect([withRam.cpu.graph, withRam.network.graph]).toEqual([null, null]);
    expect(withRam.ram.graph).toEqual(graphView(ramHistory, LHM_SPAN, "Used"));
    expect(withRam.gpu.graph).toEqual(graphView(gpuHistory, LHM_SPAN));
  });

  it("draws a graph on every card of a full layout, but none for a history the card does not carry", () => {
    const several = buildLhmStatusView({ ...FULL, history }, ALL);
    expect([several.cpu, several.gpu, several.ram].map((card) => card.graph !== null)).toEqual([
      true,
      true,
      true,
    ]);
    // The network card is not on this screen.
    expect(several.network.graph).toBeNull();
    const bare = buildLhmStatusView(FULL, ["ram", "network"]);
    expect([bare.ram.graph, bare.network.graph]).toEqual([null, null]);
  });

  it("adds hot spot, video memory temperature and frame rate to the GPU tiles when known", () => {
    const gpu = buildLhmStatusView({ ...FULL, gpu: { ...FULL.gpu!, hotSpotC: 68, memTempC: 80, fps: 144 } }, [
      "gpu",
    ]).gpu;
    expect(gpu.stats.map((stat) => digitGroups(stat.valueText))).toEqual([
      ["93"],
      ["2", "17"],
      ["600"],
      ["68"],
      ["80"],
      ["144"],
    ]);
    // The second row of tiles is marked: the page shows it only where there is room.
    expect(gpu.stats.map((stat) => stat.extra === true)).toEqual([false, false, false, true, true, true]);
    const labels = gpu.stats.map((stat) => stat.labelText);
    expect(labels.every((label) => label !== "")).toBe(true);
    expect(new Set(labels).size).toBe(6);
    const noFps = buildLhmStatusView({ ...FULL, gpu: { ...FULL.gpu!, hotSpotC: 68, memTempC: 80 } }, [
      "gpu",
    ]).gpu;
    expect(noFps.stats).toHaveLength(5);
  });
});

describe("the round view", () => {
  const RINGS = {
    cpu: { percent: 42, tempC: 51 },
    gpu: { percent: 67, tempC: null },
    ram: { percent: null, tempC: null },
  };

  it("is the only card only when that is the CPU or the GPU", () => {
    expect(lhmSingleCard(["cpu"])).toBe("cpu");
    expect(lhmSingleCard(["gpu"])).toBe("gpu");
    expect(lhmSingleCard(["ram"])).toBeNull();
    expect(lhmSingleCard(["cpu", "gpu"])).toBeNull();
  });

  it("shows a ring per value the PC has, whatever cards are chosen", () => {
    const view = buildLhmRound({ ...FULL, rings: RINGS }, ["drives"]);
    expect(view.kind).toBe("overview");
    if (view.kind !== "overview") return;
    expect(view.rows.map((row) => [row.percent, digitGroups(row.note)])).toEqual([
      [42, ["51"]],
      [67, []],
    ]);
    expect(view.rows.map((row) => [row.name, row.note === ""])).toEqual([
      ["CPU", false],
      ["GPU", true],
    ]);
    expect(view.issuesText).toBe("");
    expect(view.stateText).toBe("");
  });

  it("keeps a ring that only has a temperature", () => {
    const rings = { ...RINGS, ram: { percent: null, tempC: 40 } };
    const view = buildLhmRound({ ...FULL, rings }, ALL);
    expect(view.kind === "overview" && view.rows.map((row) => row.name)).toEqual(["CPU", "GPU", "RAM"]);
  });

  it("has no rows without data and marks stale values", () => {
    const view = buildLhmRound(EMPTY, ["cpu", "gpu", "ram"]);
    expect(view.kind === "overview" && view.rows).toEqual([]);
    expect(view.stateText).not.toBe("");
  });

  it("shows one card with its temperature, clock and graph", () => {
    const history = { ...FULL.history, cpu: { load: [10, 20], temp: [null, 50] } };
    const view = buildLhmRound({ ...FULL, history }, ["cpu"]);
    expect(view.kind).toBe("single");
    if (view.kind !== "single") return;
    expect(view.name).toBe("CPU");
    expect(digitGroups(view.tempText)).toEqual(["62"]);
    expect(view.stateText).toBe("");
    const old = buildLhmRound({ ...FULL, stale: true }, ["cpu"]);
    expect(old.stateText).not.toBe("");
    expect(view.percent).toBe(FULL.cpu?.percent);
    expect(view.tempC).toBe(FULL.cpu?.tempC);
    expect(digitGroups(view.clockText).length).toBeGreaterThan(0);
    expect(view.graph?.load).toMatch(/^M/);
  });

  it("leaves out what one card does not have", () => {
    const view = buildLhmRound(EMPTY, ["gpu"]);
    expect(view).toMatchObject({
      kind: "single",
      percent: null,
      tempC: null,
      tempText: "",
      clockText: "",
      graph: null,
    });
  });
});
