import { describe, expect, it } from "vitest";
import { digitGroups } from "../testUtils";
import { formatGbPair, formatRate, graphFrame, graphView, rateGraphView } from "./meterView";

const SPAN = { points: 75, text: "2.5 min" };

describe("formatGbPair", () => {
  it("shows whole totals from 10 GB, one decimal below, and TB from 10 000 GB", () => {
    expect(digitGroups(formatGbPair(18.5, 63.1, " / "))).toEqual(["18", "5", "63"]);
    expect(digitGroups(formatGbPair(640, 1000, "/"))).toEqual(["640", "1000"]);
    expect(digitGroups(formatGbPair(1.84, 2, "/"))).toEqual(["1", "8", "2"]);
    expect(digitGroups(formatGbPair(9216, 12288, "/"))).toEqual(["9", "12"]);
    expect(formatGbPair(640, 1000, "/")).toContain("GB");
    expect(formatGbPair(9216, 12288, "/")).toContain("TB");
  });
});

describe("formatRate", () => {
  it("picks KB/s, MB/s or GB/s with at most one decimal", () => {
    expect(formatRate(0)).toBe("0 KB/s");
    expect(formatRate(1536)).toBe("2 KB/s");
    expect(formatRate(12.7 * 1024 ** 2)).toBe("12.7 MB/s");
    expect(formatRate(250 * 1024 ** 2)).toBe("250 MB/s");
    expect(formatRate(1.5 * 1024 ** 3)).toBe("1.5 GB/s");
    // A value just below 1000 KB/s stays in KB/s, not "1000 KB/s" in MB.
    expect(formatRate(999 * 1024)).toBe("999 KB/s");
  });
});

describe("graphView", () => {
  const right = SPAN.points - 1;

  it("has no graph without a history and draws nothing for an empty one", () => {
    expect(graphView(null, SPAN)).toBeNull();
    expect(graphView({ load: [], temp: [] }, SPAN)).toMatchObject({
      primaryPath: "",
      secondaryPath: "",
      hasSecondary: false,
    });
  });

  it("labels the lines and has the same axis of 100, 50 and 0 on both sides", () => {
    expect(graphView({ load: [], temp: [] }, SPAN)).toMatchObject({
      primaryLabel: "Load",
      secondaryLabel: "Temp",
      primaryAxis: ["100", "50", "0"],
      secondaryAxis: ["100", "50", "0"],
    });
    expect(graphView({ load: [], temp: [] }, SPAN, "Used")?.primaryLabel).toBe("Used");
  });

  it("puts the newest point at the right edge, 100 % at the top, and clamps", () => {
    const graph = graphView({ load: [0, 40, 120], temp: [50, -5, 60] }, SPAN);
    expect(graph?.primaryPath).toBe(`M${right - 2} 100L${right - 1} 60L${right} 0`);
    expect(graph?.secondaryPath).toBe(`M${right - 2} 50L${right - 1} 100L${right} 40`);
    expect(graph?.hasSecondary).toBe(true);
    expect(digitGroups(graph?.spanText ?? "")).toEqual(["2", "5"]);
  });

  it("breaks the lines where a value is unknown", () => {
    const graph = graphView({ load: [10, null, 20, 30], temp: [null, null, null, null] }, SPAN);
    const x = right - 3;
    expect(graph?.primaryPath).toBe(`M${x} 90M${x + 2} 80L${x + 3} 70`);
    expect(graph?.secondaryPath).toBe("");
    expect(graph?.hasSecondary).toBe(false);
  });

  it("breaks the temperature line where a value is unknown, like the load line", () => {
    const graph = graphView({ load: [], temp: [10, null, 20, 30] }, SPAN);
    const x = right - 3;
    expect(graph?.secondaryPath).toBe(`M${x} 90M${x + 2} 80L${x + 3} 70`);
    expect(graph?.hasSecondary).toBe(true);
  });

  it("fills the whole width with a full history and draws its grid in the same box", () => {
    const load = Array.from({ length: SPAN.points }, () => 50);
    expect(graphView({ load, temp: [] }, SPAN)?.primaryPath.startsWith("M0 50L1 50")).toBe(true);
    expect(graphFrame(SPAN.points).viewBox.split(" ").map(Number)).toEqual([0, -3, right, 106]);
    expect(graphFrame(SPAN.points).grid).toBe(`M0 25H${right}M0 75H${right}`);
    expect(graphFrame(SPAN.points).midline).toBe(`M0 50H${right}`);
  });
});

describe("rateGraphView", () => {
  const right = SPAN.points - 1;
  const KB = 1024;
  const MB = 1024 ** 2;

  it("has no graph without a history and draws nothing for an empty one", () => {
    expect(rateGraphView(null, SPAN)).toBeNull();
    expect(rateGraphView({ down: [], up: [] }, SPAN)).toEqual({
      primaryPath: "",
      secondaryPath: "",
      hasSecondary: false,
      primaryLabel: "Down",
      secondaryLabel: "Up",
      primaryAxis: ["100K", "50K", "0"],
      secondaryAxis: ["100K", "50K", "0"],
      spanText: graphView({ load: [], temp: [] }, SPAN)?.spanText,
    });
  });

  it("scales each line to the smallest axis that holds its highest speed, with the newest point at the right", () => {
    const graph = rateGraphView({ down: [0, 50 * KB, 100 * KB], up: [MB, 3 * MB, 0] }, SPAN);
    // 100 KB/s is exactly the top of the first axis.
    expect(graph?.primaryAxis).toEqual(["100K", "50K", "0"]);
    expect(graph?.primaryPath).toBe(`M${right - 2} 100L${right - 1} 50L${right} 0`);
    // 3 MB/s needs the 4 MB/s axis.
    expect(graph?.secondaryAxis).toEqual(["4M", "2M", "0"]);
    expect(graph?.secondaryPath).toBe(`M${right - 2} 75L${right - 1} 25L${right} 100`);
    expect(graph?.hasSecondary).toBe(true);
  });

  it("keeps an idle line near the bottom, and moves up one step when a speed passes an axis", () => {
    expect(rateGraphView({ down: [0, 0], up: [] }, SPAN)?.primaryAxis).toEqual(["100K", "50K", "0"]);
    expect(rateGraphView({ down: [100 * KB + 1], up: [] }, SPAN)?.primaryAxis).toEqual(["200K", "100K", "0"]);
    expect(rateGraphView({ down: [], up: [800 * KB] }, SPAN)?.secondaryAxis).toEqual(["800K", "400K", "0"]);
    expect(rateGraphView({ down: [800 * KB + 1], up: [] }, SPAN)?.primaryAxis).toEqual(["2M", "1M", "0"]);
    expect(rateGraphView({ down: [11 * MB], up: [] }, SPAN)?.primaryAxis).toEqual(["20M", "10M", "0"]);
    expect(rateGraphView({ down: [800 * MB], up: [] }, SPAN)?.primaryAxis).toEqual(["800M", "400M", "0"]);
  });

  it("has an axis for every step between 100 KB/s and 800 MB/s, and goes up only past the top", () => {
    const tops: [number, string, string][] = [
      [100 * KB, "100K", "50K"],
      [200 * KB, "200K", "100K"],
      [400 * KB, "400K", "200K"],
      [800 * KB, "800K", "400K"],
      [2 * MB, "2M", "1M"],
      [4 * MB, "4M", "2M"],
      [10 * MB, "10M", "5M"],
      [20 * MB, "20M", "10M"],
      [40 * MB, "40M", "20M"],
      [100 * MB, "100M", "50M"],
      [200 * MB, "200M", "100M"],
      [400 * MB, "400M", "200M"],
      [800 * MB, "800M", "400M"],
    ];
    for (const [speed, top, middle] of tops) {
      expect(rateGraphView({ down: [speed], up: [] }, SPAN)?.primaryAxis, top).toEqual([top, middle, "0"]);
      expect(rateGraphView({ down: [], up: [speed] }, SPAN)?.secondaryAxis, top).toEqual([top, middle, "0"]);
      // One byte more needs the next axis (the last one, 800M, needs the 2G axis).
      const next = tops[tops.findIndex(([, name]) => name === top) + 1]?.[1] ?? "2G";
      expect(rateGraphView({ down: [speed + 1], up: [] }, SPAN)?.primaryAxis[0], top).toBe(next);
    }
  });

  it("cuts a speed beyond the largest axis at the top", () => {
    const graph = rateGraphView({ down: [900 * MB], up: [] }, SPAN);
    expect(graph?.primaryAxis).toEqual(["2G", "1G", "0"]);
    // 900 MB/s of 2 GB/s is 43.9 %, rounded to a tenth.
    expect(graph?.primaryPath).toBe(`M${right} 56.1`);
  });

  it("breaks the lines where a speed is unknown, and hides the upload while it is unknown", () => {
    const graph = rateGraphView({ down: [50 * KB, null, 100 * KB, 0], up: [null, null, null, null] }, SPAN);
    const x = right - 3;
    expect(graph?.primaryPath).toBe(`M${x} 50M${x + 2} 0L${x + 3} 100`);
    expect(graph?.secondaryPath).toBe("");
    expect(graph?.hasSecondary).toBe(false);
  });

  it("rounds the line to a tenth of a percent", () => {
    expect(rateGraphView({ down: [70_000], up: [] }, SPAN)?.primaryPath).toBe(`M${right} 31.6`);
  });
});
