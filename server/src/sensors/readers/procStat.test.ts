import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cpuLoad, createCpuLoadReader, loadBetween, parseProcStat } from "./procStat";

/**
 * A fixture: two samples one second apart (100 ticks per CPU) in the layout of kernel 6.x on a four-core CPU without
 * SMT, like a small Intel CPU. The numbers are made up so that every thread has a known load: 25, 2, 100, 0 %.
 * @param name the file name in fixtures/
 * @returns the text
 */
function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
}

const A = fixture("proc-stat-a.txt");
const B = fixture("proc-stat-b.txt");

describe("parseProcStat", () => {
  it("reads the line of all CPUs and every thread line, skipping the other lines", () => {
    const sample = parseProcStat(A);
    // total = user + nice + system + idle + iowait + irq + softirq + steal; idle = idle + iowait
    expect(sample.all).toEqual({ total: 41_358_000, idle: 40_050_000 });
    expect([...sample.threads.keys()]).toEqual([0, 1, 2, 3]);
    expect(sample.threads.get(0)).toEqual({ total: 10_339_500, idle: 10_012_500 });
  });

  it("leaves guest and guest_nice out of the total (they are already in user and nice)", () => {
    expect(parseProcStat("cpu 10 0 0 90 0 0 0 0 7 3").all).toEqual({ total: 100, idle: 90 });
  });

  it("accepts the four columns of old kernels and counts no iowait then", () => {
    expect(parseProcStat("cpu  10 0 5 85\ncpu0 10 0 5 85").all).toEqual({ total: 100, idle: 85 });
  });

  it("takes the first of a line that appears twice", () => {
    const sample = parseProcStat("cpu 1 0 0 9\ncpu 5 0 0 5\ncpu0 1 0 0 9\ncpu0 5 0 0 5");
    expect(sample.all).toEqual({ total: 10, idle: 9 });
    expect(sample.threads.get(0)).toEqual({ total: 10, idle: 9 });
  });

  it("keeps a broken first `cpu` line as missing instead of taking a later one", () => {
    expect(parseProcStat("cpu x\ncpu 1 0 0 9").all).toBeNull();
  });

  it("finds no CPU in an empty or foreign text", () => {
    for (const text of ["", "intr 1 2 3\nctxt 4", "<html>cpu</html>", "cpus 1 2 3 4", " cpu 1 2 3 4"]) {
      const sample = parseProcStat(text);
      expect(sample.all).toBeNull();
      expect(sample.threads.size).toBe(0);
    }
  });

  it("drops lines with too few columns, signs, fractions, words or numbers beyond the safe range", () => {
    const sample = parseProcStat(
      [
        "cpu 1 2 3",
        "cpu0 1 2 -3 4",
        "cpu1 1 2 3.5 4",
        "cpu2 1 2 three 4",
        `cpu3 ${"9".repeat(20)} 0 0 0`,
        "cpu4 1 2 3 4",
        "cpu5 1e1 2 3 4",
        "cpu6 0x10 2 3 4",
      ].join("\n"),
    );
    expect(sample.all).toBeNull();
    expect([...sample.threads.keys()]).toEqual([4]);
  });

  it("tolerates blanks between and after the counters", () => {
    const sample = parseProcStat("cpu  10  0 0   90 \ncpu0 10 0 0 90  ");
    expect(sample.all).toEqual({ total: 100, idle: 90 });
    expect(sample.threads.get(0)).toEqual({ total: 100, idle: 90 });
  });

  it("ignores thread indexes no kernel can have", () => {
    expect([...parseProcStat("cpu8191 1 0 0 9\ncpu8192 1 0 0 9").threads.keys()]).toEqual([8191]);
  });

  it("reads Windows line ends", () => {
    expect(parseProcStat("cpu  10 0 0 90\r\ncpu0 10 0 0 90\r\n").threads.get(0)).toEqual({
      total: 100,
      idle: 90,
    });
  });
});

describe("loadBetween", () => {
  it("is the share of the time that was not idle", () => {
    expect(loadBetween({ total: 100, idle: 80 }, { total: 200, idle: 155 })).toBe(25);
  });

  it("has no load when no time passed or the counters went back", () => {
    expect(loadBetween({ total: 100, idle: 80 }, { total: 100, idle: 80 })).toBeNull();
    expect(loadBetween({ total: 100, idle: 80 }, { total: 50, idle: 40 })).toBeNull();
  });

  it("clamps to 0–100 when iowait ran backwards", () => {
    expect(loadBetween({ total: 100, idle: 80 }, { total: 200, idle: 190 })).toBe(0);
    expect(loadBetween({ total: 100, idle: 80 }, { total: 200, idle: 70 })).toBe(100);
  });
});

describe("cpuLoad", () => {
  it("gives the total and per-thread load between the two fixture samples", () => {
    const load = cpuLoad(parseProcStat(A), parseProcStat(B));
    // 400 ticks, 273 of them idle
    expect(load.totalPercent).toBeCloseTo(31.75, 10);
    expect(load.threads).toEqual([
      { index: 0, percent: 25 },
      { index: 1, percent: 2 },
      { index: 2, percent: 100 },
      { index: 3, percent: 0 },
    ]);
  });

  it("keeps only threads in both samples (a CPU went offline or came online), sorted by index", () => {
    const before = parseProcStat("cpu 0 0 0 0\ncpu2 0 0 0 100\ncpu1 0 0 0 100\ncpu5 0 0 0 100");
    const after = parseProcStat("cpu 0 0 0 0\ncpu2 50 0 0 150\ncpu1 0 0 0 200\ncpu7 0 0 0 100");
    expect(cpuLoad(before, after).threads).toEqual([
      { index: 1, percent: 0 },
      { index: 2, percent: 50 },
    ]);
  });

  it("has no total when a sample lacks the `cpu` line, and drops threads whose counters did not move", () => {
    const load = cpuLoad(parseProcStat("cpu0 0 0 0 100"), parseProcStat("cpu 1 0 0 9\ncpu0 0 0 0 100"));
    expect(load.totalPercent).toBeNull();
    expect(load.threads).toEqual([]);
    expect(cpuLoad(parseProcStat("cpu 1 0 0 9"), parseProcStat("cpu0 1 0 0 9")).totalPercent).toBeNull();
  });
});

describe("createCpuLoadReader", () => {
  it("has no load on the first sample and the load since the previous one afterwards", () => {
    const read = createCpuLoadReader();
    expect(read(A)).toBeNull();
    expect(read(B)?.totalPercent).toBeCloseTo(31.75, 10);
  });

  it("keeps the previous sample over an unreadable or empty text, so the next load spans the gap", () => {
    const read = createCpuLoadReader();
    read(A);
    expect(read(null)).toBeNull();
    expect(read("")).toBeNull();
    expect(read("garbage")).toBeNull();
    expect(read(B)?.threads.map((thread) => thread.percent)).toEqual([25, 2, 100, 0]);
  });

  it("measures each step against the sample just before it", () => {
    const read = createCpuLoadReader();
    read("cpu 0 0 0 100");
    expect(read("cpu 50 0 0 150")?.totalPercent).toBe(50);
    expect(read("cpu 50 0 0 250")?.totalPercent).toBe(0);
  });

  it("starts with a sample that has only thread lines", () => {
    const read = createCpuLoadReader();
    expect(read("cpu0 0 0 0 100")).toBeNull();
    expect(read("cpu0 10 0 0 190")?.threads).toEqual([{ index: 0, percent: 10 }]);
  });
});

describe("a real kernel (Linux 6.18 in WSL2, 16 threads)", () => {
  const REAL_A = fixture("real-proc-stat-a.txt");
  const REAL_B = fixture("real-proc-stat-b.txt");

  it("parses the ten-column cpu lines of a modern kernel next to its intr, ctxt and softirq lines", () => {
    const sample = parseProcStat(REAL_A);
    expect(sample.all).not.toBeNull();
    expect([...sample.threads.keys()]).toEqual(Array.from({ length: 16 }, (_, index) => index));
  });

  it("gives a load between 0 and 100 for every thread, and shows the one busy thread", () => {
    const load = cpuLoad(parseProcStat(REAL_A), parseProcStat(REAL_B));
    expect(load.threads).toHaveLength(16);
    for (const thread of load.threads) expect(thread.percent).toBeGreaterThanOrEqual(0);
    expect(load.totalPercent).toBeGreaterThan(0);
    expect(load.totalPercent).toBeLessThan(100);
    expect(Math.max(...load.threads.map((thread) => thread.percent))).toBeGreaterThan(90);
  });
});
