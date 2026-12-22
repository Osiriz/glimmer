import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseMeminfo } from "./procMeminfo";

/**
 * A fixture in the layout of kernel 6.x for a host with 32 GB and no swap, like a small home server. The numbers
 * are made up; lines the reader does not use are shortened.
 */
const MEMINFO = readFileSync(new URL("./fixtures/proc-meminfo.txt", import.meta.url), "utf8");
const KB_PER_GB = 1024 * 1024;

describe("parseMeminfo", () => {
  it("reads used and available RAM in GB of 1024³ bytes and the load, and no swap on a host without one", () => {
    const { ram, swap } = parseMeminfo(MEMINFO);
    // used = MemTotal − MemAvailable = 32 617 436 − 28 403 512 kB
    expect(ram?.usedGb).toBeCloseTo(4_213_924 / KB_PER_GB, 10);
    expect(ram?.availableGb).toBeCloseTo(28_403_512 / KB_PER_GB, 10);
    expect(ram?.percent).toBeCloseTo((100 * 4_213_924) / 32_617_436, 10);
    expect(swap).toBeNull();
  });

  it("reads the swap of a host that has one", () => {
    const { swap } = parseMeminfo("SwapTotal:       4194304 kB\nSwapFree:        3145728 kB\n");
    expect(swap).toEqual({ usedGb: 1, availableGb: 3, percent: 25 });
  });

  it("has no RAM when MemAvailable or MemTotal is missing (kernels before 3.14)", () => {
    expect(parseMeminfo("MemTotal: 1024 kB\nMemFree: 512 kB").ram).toBeNull();
    expect(parseMeminfo("MemAvailable: 512 kB").ram).toBeNull();
  });

  it("has nothing for a total of 0 and counts more free than total as all free", () => {
    expect(parseMeminfo("MemTotal: 0 kB\nMemAvailable: 0 kB").ram).toBeNull();
    expect(parseMeminfo("SwapTotal: 1024 kB\nSwapFree: 2048 kB").swap).toEqual({
      usedGb: 0,
      availableGb: 1024 / KB_PER_GB,
      percent: 0,
    });
  });

  it("takes the first of a key that appears twice", () => {
    expect(parseMeminfo("SwapTotal: 1024 kB\nSwapTotal: 4096 kB\nSwapFree: 256 kB").swap?.percent).toBe(75);
  });

  it("skips counts without the kB unit, other units, signs, fractions and numbers beyond the safe range", () => {
    for (const text of [
      "MemTotal: 1024\nMemAvailable: 512",
      "MemTotal: 1024 MB\nMemAvailable: 512 MB",
      "MemTotal: -1024 kB\nMemAvailable: 512 kB",
      "MemTotal: 1024.5 kB\nMemAvailable: 512 kB",
      `MemTotal: ${"9".repeat(20)} kB\nMemAvailable: 512 kB`,
    ]) {
      expect(parseMeminfo(text).ram).toBeNull();
    }
  });

  it("skips lines with something before the key or after the unit", () => {
    for (const text of [
      "x MemTotal: 1024 kB\nx MemAvailable: 512 kB",
      "MemTotal: 1024 kB extra\nMemAvailable: 512 kB extra",
    ]) {
      expect(parseMeminfo(text).ram).toBeNull();
    }
  });

  it("finds nothing in an empty or foreign text, and reads Windows line ends", () => {
    expect(parseMeminfo("")).toEqual({ ram: null, swap: null });
    expect(parseMeminfo("<html>MemTotal: 1 kB</html>")).toEqual({ ram: null, swap: null });
    expect(parseMeminfo("MemTotal: 1024 kB\r\nMemAvailable: 768 kB\r\n").ram?.percent).toBe(25);
  });
});

describe("a real kernel (Linux 6.18 in WSL2, names and sizes replaced)", () => {
  const REAL = readFileSync(new URL("./fixtures/real-proc-meminfo.txt", import.meta.url), "utf8");

  it("reads RAM and swap of a 32 GB machine with 8 GB swap", () => {
    const { ram, swap } = parseMeminfo(REAL);
    // MemTotal: 32 000 000 kB
    expect((ram?.usedGb ?? 0) + (ram?.availableGb ?? 0)).toBeCloseTo(32_000_000 / KB_PER_GB, 10);
    expect(ram?.percent).toBeGreaterThan(0);
    expect(ram?.percent).toBeLessThan(100);
    expect(swap).toEqual({ usedGb: 0, availableGb: 8, percent: 0 });
  });
});
