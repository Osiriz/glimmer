import { describe, expect, it } from "vitest";
import {
  MAX_DISK_TEMPS,
  MAX_MORE_POOLS,
  buildStatusCard,
  StatusCardSchema,
  UNRAID_KEY_PATTERN,
  UnraidCardSchema,
  UnraidResponseSchema,
  UnraidStatusSchema,
} from "./model";
import { messageCard } from "../../sourcekit/messageCard";
import type { StatusCard } from "./model";

const NOW = Date.parse("2026-12-05T12:00:00.000Z");

/** The answer shape of the dashboard query. */
const REAL = {
  info: {
    os: { hostname: "tower", uptime: "2026-12-01T08:00:00.000Z" },
    cpu: { threads: 16 },
    versions: { core: { unraid: "7.2.0" } },
  },
  metrics: {
    cpu: { percentTotal: 12.4 },
    memory: { total: 34_359_738_368, used: 17_179_869_184, percentTotal: 50.2 },
  },
  array: {
    state: "STARTED",
    capacity: { kilobytes: { free: "1000", used: "3000", total: "4000" } },
    parityCheckStatus: { status: "COMPLETED", progress: 100, running: false },
    disks: [{ temp: 30 }, { temp: null }, { temp: 35 }],
    caches: [
      {
        name: "cache",
        type: "CACHE",
        fsSize: 999_715_459,
        fsFree: 835_561_333,
        fsUsed: 164_154_126,
        temp: 44,
      },
    ],
  },
  docker: { containers: [{ state: "RUNNING" }, { state: "EXITED" }, { state: "running" }] },
  vms: { domains: [{ state: "RUNNING" }, { state: "SHUTOFF" }] },
  // The sensor list of a real board (trimmed): CPU sensors, an NVMe drive and fans/voltages that are
  // wrongly labelled CELSIUS.
  cpuSensors: {
    temperature: {
      sensors: [
        { name: "coretemp-isa-0000 CPU Temp", type: "CPU_CORE", current: { value: 46, unit: "CELSIUS" } },
        { name: "coretemp-isa-0000 Core 0", type: "CPU_CORE", current: { value: 44, unit: "CELSIUS" } },
        { name: "nvme-pci-0100 Composite", type: "NVME", current: { value: 43.85, unit: "CELSIUS" } },
        { name: "it8613-isa-0a30 fan2", type: "CUSTOM", current: { value: 1066, unit: "CELSIUS" } },
      ],
    },
  },
};

const parse = (value: unknown) => UnraidResponseSchema.parse(value);
const build = (value: unknown, stale = false, now = NOW): StatusCard =>
  buildStatusCard(parse(value), stale, now);
// A copy of REAL with some top-level sections replaced.
const withData = (patch: Record<string, unknown>) => ({ ...REAL, ...patch });
const array = (state: unknown, parity?: unknown) =>
  withData({ array: { state, parityCheckStatus: parity, capacity: REAL.array.capacity, disks: [] } });
const progress = (value: unknown) =>
  build(array("STARTED", { status: null, progress: value, running: true })).parityProgress;
const metrics = (percent: unknown) => withData({ metrics: { cpu: { percentTotal: percent } } });
const temps = (disks: unknown) => build(withData({ array: { ...REAL.array, disks } })).array;
const boot = (uptime: unknown) => build(withData({ info: { os: { uptime } } })).bootTimeMs;

describe("UNRAID_KEY_PATTERN and UnraidStatusSchema", () => {
  it("accepts printable keys of a sane length only", () => {
    expect(UNRAID_KEY_PATTERN.test("a1B2c3D4e5F6")).toBe(true);
    expect(UNRAID_KEY_PATTERN.test("short")).toBe(false);
    expect(UNRAID_KEY_PATTERN.test("has space in it")).toBe(false);
    expect(UNRAID_KEY_PATTERN.test("line\nbreak-key-1234")).toBe(false);
    expect(UNRAID_KEY_PATTERN.test("a".repeat(257))).toBe(false);
  });

  it("validates the status shape", () => {
    expect(UnraidStatusSchema.safeParse({ hasKey: true, encryptionAvailable: false }).success).toBe(true);
    expect(UnraidStatusSchema.safeParse({ hasKey: "yes", encryptionAvailable: false }).success).toBe(false);
  });
});

describe("UnraidResponseSchema", () => {
  it("normalizes the real shape", () => {
    expect(parse(REAL)).toEqual({
      info: { hostname: "tower", uptime: "2026-12-01T08:00:00.000Z", threads: 16, version: "7.2.0" },
      metrics: {
        cpuPercent: 12.4,
        memory: { total: 34_359_738_368, used: 17_179_869_184, percentTotal: 50.2 },
      },
      array: {
        state: "STARTED",
        capacity: { free: 1000, used: 3000, total: 4000 },
        parity: { status: "COMPLETED", progress: 100, running: false },
        diskTemps: [30, null, 35],
        caches: [{ name: "cache", size: 999_715_459, used: 164_154_126 }],
      },
      docker: ["RUNNING", "EXITED", "running"],
      vms: ["RUNNING", "SHUTOFF"],
      cpuSensors: [
        { type: "CPU_CORE", value: 46, unit: "CELSIUS" },
        { type: "CPU_CORE", value: 44, unit: "CELSIUS" },
        { type: "NVME", value: 43.85, unit: "CELSIUS" },
        { type: "CUSTOM", value: 1066, unit: "CELSIUS" },
      ],
    });
  });

  it("turns missing and null sections into null without touching the others", () => {
    const parsed = parse({ info: null, metrics: undefined, array: REAL.array });
    expect(parsed.info).toBeNull();
    expect(parsed.metrics).toBeNull();
    expect(parsed.docker).toBeNull();
    expect(parsed.vms).toBeNull();
    expect(parsed.array?.state).toBe("STARTED");
  });

  it("isolates a broken section (wrong type) from the rest", () => {
    const broken: Record<string, unknown> = {
      info: "oops",
      metrics: [1, 2],
      array: 7,
      docker: { containers: "nope" },
      vms: true,
    };
    for (const [name, value] of Object.entries(broken)) {
      const parsed = parse(withData({ [name]: value }));
      expect(parsed[name as keyof typeof parsed]).toBeNull();
      const others = Object.entries(parsed).filter(([key]) => key !== name);
      expect(others.every(([, part]) => part !== null)).toBe(true);
    }
  });

  it("is rejected when no section is usable or data is not an object", () => {
    expect(UnraidResponseSchema.safeParse({}).success).toBe(false);
    expect(UnraidResponseSchema.safeParse({ info: null, array: null }).success).toBe(false);
    expect(UnraidResponseSchema.safeParse({ info: 5 }).success).toBe(false);
    for (const hostile of [null, undefined, 5, "text", true, []]) {
      expect(UnraidResponseSchema.safeParse(hostile).success).toBe(false);
    }
  });

  it("nulls individual fields of the wrong type and keeps the section", () => {
    const parsed = parse({
      info: { os: { hostname: 5, uptime: { a: 1 } }, cpu: { threads: "many" }, versions: { core: null } },
      metrics: { cpu: { percentTotal: "NaN" }, memory: { total: [], used: null, percentTotal: Infinity } },
      array: {
        state: 3,
        capacity: { kilobytes: { free: "", used: " ", total: "abc" } },
        parityCheckStatus: { status: null, progress: {}, running: "true" },
        disks: [{ temp: "NaN" }],
      },
    });
    expect(parsed.info).toEqual({ hostname: null, uptime: null, threads: null, version: null });
    expect(parsed.metrics).toEqual({
      cpuPercent: null,
      memory: { total: null, used: null, percentTotal: null },
    });
    expect(parsed.array).toEqual({
      state: null,
      capacity: { free: null, used: null, total: null },
      parity: { status: null, progress: null, running: null },
      diskTemps: [null],
      caches: null,
    });
  });

  it("accepts numbers and numeric strings alike for sizes and tolerates a numeric uptime", () => {
    const parsed = parse({
      info: { os: { uptime: 3600 } },
      array: { capacity: { kilobytes: { free: 1, used: "2", total: "  3  " } } },
    });
    expect(parsed.info?.uptime).toBe(3600);
    expect(parsed.array?.capacity).toEqual({ free: 1, used: 2, total: 3 });
  });

  it("handles empty lists and hostile list entries", () => {
    const parsed = parse({
      array: { disks: [] },
      docker: { containers: [] },
      vms: { domains: [null, 5, "x", { state: 3 }, { state: "RUNNING" }, {}] },
    });
    expect(parsed.array?.diskTemps).toEqual([]);
    expect(parsed.docker).toEqual([]);
    expect(parsed.vms).toEqual(["", "", "", "", "RUNNING", ""]);
  });

  it("nulls a malformed disk list and a null disk list", () => {
    expect(parse({ array: { disks: "none" } }).array?.diskTemps).toBeNull();
    expect(parse({ array: { disks: null } }).array?.diskTemps).toBeNull();
    expect(parse({ array: { disks: [7, null, { temp: 40 }] } }).array?.diskTemps).toEqual([null, null, 40]);
  });

  it("keeps an empty section object (all fields unknown)", () => {
    const parsed = parse({ array: {}, info: {}, metrics: {} });
    expect(parsed.array).toEqual({
      state: null,
      capacity: null,
      parity: null,
      diskTemps: null,
      caches: null,
    });
    expect(parsed.info).toEqual({ hostname: null, uptime: null, threads: null, version: null });
    expect(parsed.metrics).toEqual({ cpuPercent: null, memory: null });
  });
});

describe("UnraidResponseSchema: cache devices and CPU sensors", () => {
  it("normalizes cache devices (numeric strings, derived used, hostile entries)", () => {
    const parsed = parse({
      array: {
        caches: [
          { name: "cache", fsSize: "1000", fsFree: "400", fsUsed: "600" },
          { name: "pool", fsSize: 1000, fsFree: 250 },
          { name: 5, fsSize: 1000, fsFree: null },
          { fsSize: "x", fsFree: 1 },
          null,
          7,
          "disk",
        ],
      },
    });
    expect(parsed.array?.caches).toEqual([
      { name: "cache", size: 1000, used: 600 },
      { name: "pool", size: 1000, used: 750 },
      { name: null, size: 1000, used: null },
      { name: null, size: null, used: null },
      null,
      null,
      null,
    ]);
  });

  it("nulls a missing, null or malformed cache list", () => {
    expect(parse({ array: { state: "STARTED" } }).array?.caches).toBeNull();
    expect(parse({ array: { caches: null } }).array?.caches).toBeNull();
    expect(parse({ array: { caches: "cache" } }).array?.caches).toBeNull();
    expect(parse({ array: { caches: {} } }).array?.caches).toBeNull();
    expect(parse({ array: { caches: [] } }).array?.caches).toEqual([]);
  });

  it("normalizes sensors and ignores garbage entries", () => {
    const parsed = parse({
      info: {},
      cpuSensors: {
        temperature: {
          sensors: [
            { type: "CPU_CORE", current: { value: "47.5", unit: "CELSIUS" } },
            { type: 3, current: { value: "NaN", unit: 1 } },
            { type: "CPU", current: null },
            { type: "CPU" },
            null,
            "sensor",
            [],
          ],
        },
      },
    });
    expect(parsed.cpuSensors).toEqual([
      { type: "CPU_CORE", value: 47.5, unit: "CELSIUS" },
      { type: null, value: null, unit: null },
      { type: "CPU", value: null, unit: null },
      { type: "CPU", value: null, unit: null },
      null,
      null,
      null,
    ]);
  });

  it("nulls a missing or broken sensor section without touching the others", () => {
    for (const cpuSensors of [
      undefined,
      null,
      "x",
      [],
      {},
      { temperature: null },
      { temperature: "hot" },
      { temperature: {} },
      { temperature: { sensors: null } },
      { temperature: { sensors: "list" } },
    ]) {
      const parsed = parse({ ...REAL, cpuSensors });
      expect(parsed.cpuSensors).toBeNull();
      expect(parsed.info?.hostname).toBe("tower");
    }
    expect(parse({ ...REAL, cpuSensors: { temperature: { sensors: [] } } }).cpuSensors).toEqual([]);
  });

  it("does not make an otherwise empty response valid", () => {
    expect(UnraidResponseSchema.safeParse({ cpuSensors: REAL.cpuSensors }).success).toBe(false);
    expect(UnraidResponseSchema.safeParse({ info: null, cpuSensors: REAL.cpuSensors }).success).toBe(false);
    expect(
      UnraidResponseSchema.safeParse({ docker: { containers: [] }, cpuSensors: REAL.cpuSensors }).success,
    ).toBe(true);
  });
});

const cacheOf = (caches: unknown) => build(withData({ array: { ...REAL.array, caches } })).cache;
const poolsOf = (count: number) =>
  build(
    withData({
      array: {
        ...REAL.array,
        caches: Array.from({ length: count }, (_, i) => ({ name: `pool${i}`, fsSize: 100, fsUsed: 10 })),
      },
    }),
  );
const sensor = (type: unknown, value: unknown, unit: unknown = "CELSIUS") => ({
  type,
  current: { value, unit },
});
const tempOf = (sensors: unknown) => build(withData({ cpuSensors: { temperature: { sensors } } })).cpu?.tempC;

describe("buildStatusCard", () => {
  it("maps the real shape to a valid card", () => {
    const card = build(REAL);
    expect(StatusCardSchema.safeParse(card).success).toBe(true);
    expect(UnraidCardSchema.safeParse(card).success).toBe(true);
    expect(card).toEqual({
      kind: "status",
      stale: false,
      hostname: "tower",
      version: "7.2.0",
      health: "ok",
      parityProgress: null,
      cpu: { percent: 12, threads: 16, tempC: 46 },
      ram: { percent: 50, usedBytes: 17_179_869_184, totalBytes: 34_359_738_368 },
      array: {
        percent: 75,
        usedBytes: 3_072_000,
        totalBytes: 4_096_000,
        disks: 3,
        avgTempC: 33,
        temps: [30, null, 35],
      },
      cache: {
        label: "cache",
        percent: 16,
        usedBytes: 164_154_126 * 1024,
        totalBytes: 999_715_459 * 1024,
      },
      morePools: [],
      docker: { running: 2, total: 3 },
      vms: { running: 1, total: 2 },
      bootTimeMs: Date.parse("2026-12-01T08:00:00.000Z"),
    });
  });

  it("puts the first pool in cache and the others, up to a limit, in morePools", () => {
    const card = poolsOf(MAX_MORE_POOLS + 3);
    expect(card.cache?.label).toBe("pool0");
    expect(card.morePools.map((pool) => pool.label)).toEqual(
      Array.from({ length: MAX_MORE_POOLS }, (_, i) => `pool${i + 1}`),
    );
    expect(StatusCardSchema.safeParse(card).success).toBe(true);
    expect(poolsOf(0)).toMatchObject({ cache: null, morePools: [] });
  });

  it("passes the stale flag through", () => {
    expect(build(REAL, true).stale).toBe(true);
  });

  it("falls back for everything missing", () => {
    const card = build({ docker: { containers: [] } });
    expect(card).toMatchObject({
      hostname: "Unraid",
      version: null,
      health: "attention",
      cpu: null,
      ram: null,
      array: null,
      cache: null,
      docker: { running: 0, total: 0 },
      vms: null,
      bootTimeMs: null,
    });
  });

  it("trims and truncates hostname and version, and falls back when they are blank", () => {
    const long = build(withData({ info: { os: { hostname: `  ${"h".repeat(100)}  ` } } }));
    expect(long.hostname).toBe("h".repeat(64));
    expect(build(withData({ info: { os: { hostname: " tower " } } })).hostname).toBe("tower");
    // A cut that ends in a blank is trimmed again.
    expect(build(withData({ info: { os: { hostname: `${"a".repeat(63)} b` } } })).hostname).toBe(
      "a".repeat(63),
    );
    expect(build(withData({ info: { os: { hostname: "   " } } })).hostname).toBe("Unraid");
    const version = build(withData({ info: { versions: { core: { unraid: ` ${"9".repeat(50)} ` } } } }));
    expect(version.version).toBe("9".repeat(32));
    expect(build(withData({ info: { versions: { core: { unraid: " " } } } })).version).toBeNull();
    expect(StatusCardSchema.safeParse(long).success).toBe(true);
  });

  describe("health", () => {
    it("maps the array state", () => {
      expect(build(array("STARTED")).health).toBe("ok");
      expect(build(array("started")).health).toBe("ok");
      expect(build(array("STOPPED")).health).toBe("stopped");
      expect(build(array("NEW_ARRAY")).health).toBe("attention");
      expect(build(array(null)).health).toBe("attention");
    });

    it("shows a running parity check with its rounded progress", () => {
      const card = build(array("STARTED", { status: "NEVER_RUN", progress: 42.6, running: true }));
      expect(card.health).toBe("checking");
      expect(card.parityProgress).toBe(43);
    });

    it("clamps the parity progress and tolerates a missing one", () => {
      expect(progress(250)).toBe(100);
      expect(progress(-5)).toBe(0);
      expect(progress(null)).toBeNull();
    });

    it("does not report a check while the array is stopped", () => {
      const card = build(array("STOPPED", { status: "X", progress: 10, running: true }));
      expect(card.health).toBe("stopped");
      expect(card.parityProgress).toBeNull();
    });

    it("flags a failed parity check", () => {
      expect(build(array("STARTED", { status: "FAILED", progress: 0, running: false })).health).toBe(
        "attention",
      );
      expect(build(array("STARTED", { status: "failed", running: false })).health).toBe("attention");
      expect(build(array("STARTED", { status: "COMPLETED", running: false })).health).toBe("ok");
      expect(build(array("STARTED", { status: null, running: null })).health).toBe("ok");
    });
  });

  describe("numbers", () => {
    it("rounds percentages and clamps them to 0-100", () => {
      expect(build(metrics(49.5)).cpu?.percent).toBe(50);
      expect(build(metrics(-3)).cpu?.percent).toBe(0);
      expect(build(metrics(1e300)).cpu?.percent).toBe(100);
      expect(build(metrics(0)).cpu?.percent).toBe(0);
    });

    it("uses used/total for memory when the server reports no percentage", () => {
      const memory = build(
        withData({ metrics: { memory: { total: 200, used: 50, percentTotal: null } } }),
      ).ram;
      expect(memory).toEqual({ percent: 25, usedBytes: 50, totalBytes: 200 });
    });

    it("drops a capacity that cannot be computed (zero, negative or missing total)", () => {
      const ram = (memory: unknown) => build(withData({ metrics: { memory } })).ram;
      expect(ram({ total: 0, used: 0 })).toBeNull();
      expect(ram({ total: -1, used: 1 })).toBeNull();
      expect(ram({ total: null, used: 1 })).toBeNull();
      expect(ram({ total: 10, used: null })).toBeNull();
      const arrayCard = (kilobytes: unknown) => build(withData({ array: { capacity: { kilobytes } } })).array;
      expect(arrayCard({ used: 0, total: 0 })).toBeNull();
      expect(arrayCard({ used: 1 })).toBeNull();
      expect(build(withData({ array: { capacity: null } })).array).toBeNull();
      expect(build(withData({ array: { state: "STARTED" } })).array).toBeNull();
    });

    it("converts kilobytes to bytes", () => {
      const card = build(withData({ array: { capacity: { kilobytes: { used: 1, total: 2 } } } }));
      expect(card.array).toMatchObject({ usedBytes: 1024, totalBytes: 2048, percent: 50 });
    });

    it("stays valid for tiny and huge values", () => {
      const huge = build(
        withData({
          metrics: {
            cpu: { percentTotal: 1e308 },
            memory: { total: 1e308, used: 1e308, percentTotal: null },
          },
          array: { capacity: { kilobytes: { used: 1e308, total: 1e308 } }, disks: [{ temp: 1e308 }] },
          info: { cpu: { threads: 1e308 }, os: { uptime: 1e308 } },
        }),
      );
      expect(StatusCardSchema.safeParse(huge).success).toBe(true);
      expect(huge.array?.avgTempC).toBe(1000);
      expect(huge.bootTimeMs).toBeNull();
      const tiny = build(
        withData({
          metrics: { memory: { total: 1e-300, used: 1e-300, percentTotal: null } },
          array: { capacity: { kilobytes: { used: 5e-324, total: 1e-300 } }, disks: [{ temp: -1e308 }] },
        }),
      );
      expect(StatusCardSchema.safeParse(tiny).success).toBe(true);
      expect(tiny.array?.avgTempC).toBe(-273);
    });

    it("clamps used above total and negative amounts", () => {
      const over = build(withData({ array: { capacity: { kilobytes: { used: 10, total: 5 } } } }));
      expect(over.array?.percent).toBe(100);
      const negative = build(withData({ array: { capacity: { kilobytes: { used: -10, total: 5 } } } }));
      expect(negative.array).toMatchObject({ percent: 0, usedBytes: 0 });
    });

    it("clamps and rounds the thread count", () => {
      expect(build(withData({ info: { cpu: { threads: 7.6 } } })).cpu?.threads).toBe(8);
      expect(build(withData({ info: { cpu: { threads: -4 } } })).cpu?.threads).toBe(0);
      expect(build(withData({ info: { cpu: { threads: null } } })).cpu?.threads).toBeNull();
    });
  });

  describe("disk temperatures", () => {
    it("averages the readable disks only", () => {
      expect(temps([{ temp: 30 }, { temp: null }, { temp: "NaN" }, { temp: "40" }, {}])).toMatchObject({
        disks: 5,
        avgTempC: 35,
      });
    });

    it("is null when no disk reports a temperature or there are no disks", () => {
      expect(temps([{ temp: null }, { temp: null }])).toMatchObject({ disks: 2, avgTempC: null });
      expect(temps([])).toMatchObject({ disks: 0, avgTempC: null });
      expect(temps(null)).toMatchObject({ disks: 0, avgTempC: null });
    });

    it("lists every disk's temperature in order, up to the limit of the card", () => {
      expect(temps([{ temp: 30.4 }, { temp: null }, { temp: "40" }])?.temps).toEqual([30, null, 40]);
      const many = Array.from({ length: MAX_DISK_TEMPS + 3 }, () => ({ temp: 30 }));
      expect(temps(many)).toMatchObject({ disks: MAX_DISK_TEMPS + 3 });
      expect(temps(many)?.temps).toHaveLength(MAX_DISK_TEMPS);
    });

    it("rounds the average", () => {
      expect(temps([{ temp: 30 }, { temp: 31 }])?.avgTempC).toBe(31);
    });
  });

  describe("cache pool", () => {
    it("maps label, KiB to bytes and percent", () => {
      expect(cacheOf([{ name: "cache2", fsSize: 2000, fsFree: 500, fsUsed: 1500 }])).toEqual({
        label: "cache2",
        percent: 75,
        usedBytes: 1500 * 1024,
        totalBytes: 2000 * 1024,
      });
    });

    it("derives used from size and free when fsUsed is absent", () => {
      expect(cacheOf([{ name: "cache", fsSize: 1000, fsFree: 250 }])).toMatchObject({
        percent: 75,
        usedBytes: 750 * 1024,
      });
      // Used wins over size - free when both are given.
      expect(cacheOf([{ name: "cache", fsSize: 1000, fsFree: 250, fsUsed: 100 }])).toMatchObject({
        percent: 10,
      });
    });

    it("is null without a usable cache pool", () => {
      expect(cacheOf(null)).toBeNull();
      expect(cacheOf([])).toBeNull();
      expect(cacheOf("cache")).toBeNull();
      expect(build(withData({ array: { state: "STARTED" } })).cache).toBeNull();
      expect(build(withData({ array: null })).cache).toBeNull();
    });

    it("skips unusable devices and takes the first usable one", () => {
      const card = cacheOf([
        null,
        7,
        { name: "empty", fsSize: 0, fsFree: 0, fsUsed: 0 },
        { name: "unknown" },
        { name: "no-used", fsSize: 1000 },
        { name: "second", fsSize: 100, fsFree: 50 },
        { name: "third", fsSize: 100, fsFree: 0 },
      ]);
      expect(card).toMatchObject({ label: "second", percent: 50 });
      expect(cacheOf([null, { fsSize: -5, fsUsed: 1 }, { name: "x", fsSize: 0, fsUsed: 0 }])).toBeNull();
    });

    it("falls back to a generic label for a missing or blank name and truncates a long one", () => {
      expect(cacheOf([{ fsSize: 10, fsFree: 5 }])?.label).toBe("Cache");
      expect(cacheOf([{ name: "   ", fsSize: 10, fsFree: 5 }])?.label).toBe("Cache");
      expect(cacheOf([{ name: `  ${"n".repeat(50)} `, fsSize: 10, fsFree: 5 }])?.label).toBe("n".repeat(32));
    });

    it("accepts numeric strings", () => {
      expect(cacheOf([{ name: "cache", fsSize: "2000", fsFree: "1000", fsUsed: "1000" }])).toMatchObject({
        percent: 50,
        totalBytes: 2000 * 1024,
      });
    });

    it("stays valid for hostile values", () => {
      for (const disk of [
        { name: "a", fsSize: 1e308, fsFree: 0, fsUsed: 1e308 },
        { name: "a", fsSize: 1e-300, fsFree: 0 },
        { name: "a", fsSize: 100, fsFree: 500 },
        { name: "a", fsSize: 100, fsUsed: -50 },
        { name: "a", fsSize: "NaN", fsFree: "Infinity" },
        { name: { x: 1 }, fsSize: 100, fsFree: 50 },
      ]) {
        const card = build(withData({ array: { ...REAL.array, caches: [disk] } }));
        expect(StatusCardSchema.safeParse(card).success).toBe(true);
      }
      expect(cacheOf([{ name: "a", fsSize: 100, fsFree: 500 }])).toMatchObject({ percent: 0, usedBytes: 0 });
      expect(cacheOf([{ name: "a", fsSize: 1e308, fsUsed: 1e308 }])).toMatchObject({ percent: 100 });
    });

    it("is shown even when the array capacity is unknown", () => {
      const card = build(withData({ array: { caches: REAL.array.caches } }));
      expect(card.array).toBeNull();
      expect(card.cache).not.toBeNull();
    });
  });

  describe("CPU temperature", () => {
    it("takes the hottest CPU sensor, rounded", () => {
      expect(build(REAL).cpu?.tempC).toBe(46);
      expect(tempOf([sensor("CPU_CORE", 44.4), sensor("CPU_CORE", 51.6), sensor("CPU_CORE", 40)])).toBe(52);
      expect(tempOf([sensor("CPU_CORE", 46.4)])).toBe(46);
    });

    it("matches the type and the unit case-insensitively", () => {
      expect(tempOf([sensor("cpu_package", 50, "celsius")])).toBe(50);
      expect(tempOf([sensor("CPU", 51)])).toBe(51);
    });

    it("ignores fans, voltages and other devices that claim to be CELSIUS", () => {
      expect(
        tempOf([
          sensor("CUSTOM", 1066),
          sensor("CUSTOM", 45),
          sensor("NVME", 43.85),
          sensor("DISK", 38),
          sensor("MOTHERBOARD", 35),
          sensor("XCPU", 60),
        ]),
      ).toBeNull();
      expect(tempOf([sensor("CUSTOM", 1066), sensor("CPU_CORE", 40)])).toBe(40);
    });

    it("ignores another unit", () => {
      expect(tempOf([sensor("CPU_CORE", 50, "FAHRENHEIT"), sensor("CPU_CORE", 60, "RPM")])).toBeNull();
      expect(tempOf([sensor("CPU_CORE", 50, null), sensor("CPU_CORE", 55, 3)])).toBeNull();
      expect(tempOf([sensor("CPU_CORE", 50, "FAHRENHEIT"), sensor("CPU_CORE", 41)])).toBe(41);
    });

    it("ignores readings outside 0-120 and accepts the boundaries", () => {
      expect(
        tempOf([sensor("CPU_CORE", -0.5), sensor("CPU_CORE", 120.5), sensor("CPU_CORE", 1e300)]),
      ).toBeNull();
      expect(tempOf([sensor("CPU_CORE", -1e300), sensor("CPU_CORE", -40)])).toBeNull();
      expect(tempOf([sensor("CPU_CORE", 0)])).toBe(0);
      expect(tempOf([sensor("CPU_CORE", 120)])).toBe(120);
      expect(tempOf([sensor("CPU_CORE", 119.4), sensor("CPU_CORE", 121)])).toBe(119);
    });

    it("handles numeric strings, NaN and garbage readings", () => {
      expect(tempOf([sensor("CPU_CORE", "47")])).toBe(47);
      expect(
        tempOf([sensor("CPU_CORE", "NaN"), sensor("CPU_CORE", ""), sensor("CPU_CORE", null)]),
      ).toBeNull();
      expect(
        tempOf([sensor("CPU_CORE", {}), sensor("CPU_CORE", [45]), sensor(7, 45), sensor(null, 45)]),
      ).toBeNull();
      expect(
        tempOf([null, 5, "x", { type: "CPU_CORE" }, { current: { value: 40, unit: "CELSIUS" } }]),
      ).toBeNull();
    });

    it("is null without sensors, with an empty list or a missing section", () => {
      expect(tempOf([])).toBeNull();
      expect(tempOf(null)).toBeNull();
      expect(build(withData({ cpuSensors: undefined })).cpu?.tempC).toBeNull();
      expect(build(withData({ cpuSensors: "hot" })).cpu?.tempC).toBeNull();
    });

    it("needs the CPU load for the cpu section, temperature or not", () => {
      expect(build(withData({ metrics: null })).cpu).toBeNull();
    });

    it("keeps the rest of the card when the sensors fail", () => {
      const card = build(withData({ cpuSensors: null }));
      expect(card.cpu).toMatchObject({ percent: 12, tempC: null });
      expect(card.ram).not.toBeNull();
    });
  });

  describe("docker and VMs", () => {
    it("counts running entries case-insensitively and treats unknown states as not running", () => {
      const card = build(
        withData({
          docker: { containers: [{ state: "Running" }, { state: "PAUSED" }, { state: null }, 5] },
          vms: { domains: [] },
        }),
      );
      expect(card.docker).toEqual({ running: 1, total: 4 });
      expect(card.vms).toEqual({ running: 0, total: 0 });
    });
  });

  describe("boot time", () => {
    it("parses an ISO timestamp", () => {
      expect(boot("2026-12-05T10:30:15.000Z")).toBe(Date.parse("2026-12-05T10:30:15.000Z"));
    });

    it("is null for an unparsable timestamp", () => {
      expect(boot("yesterday")).toBeNull();
      expect(boot("")).toBeNull();
      expect(boot(null)).toBeNull();
      expect(boot({})).toBeNull();
    });

    it("derives it from an uptime in seconds, rounded to whole minutes", () => {
      const expected = Math.round((NOW - 7200_000) / 60_000) * 60_000;
      expect(boot(7200)).toBe(expected);
      // One second of jitter does not change the card.
      expect(boot(7201)).toBe(expected);
      expect(boot(0)).toBe(Math.round(NOW / 60_000) * 60_000);
    });

    it("is null for a negative uptime", () => {
      expect(boot(-1)).toBeNull();
    });
  });

  it("is deterministic and free of secrets-looking extras (no unknown keys)", () => {
    expect(JSON.stringify(build(REAL))).toBe(JSON.stringify(build(REAL)));
    expect(Object.keys(build(REAL)).toSorted()).toEqual(Object.keys(StatusCardSchema.shape).toSorted());
  });
});

describe("messageCard", () => {
  it("builds a message card", () => {
    expect(messageCard("offline", "t", "d")).toEqual({
      kind: "message",
      reason: "offline",
      title: "t",
      detail: "d",
    });
    expect(UnraidCardSchema.safeParse(messageCard("unauthorized", "t", "d")).success).toBe(true);
  });
});

describe("UNRAID_KEY_PATTERN: anchors, class and length", () => {
  it("must match the whole text, not a part of it", () => {
    expect(UNRAID_KEY_PATTERN.test(" abcdefgh1234")).toBe(false);
    expect(UNRAID_KEY_PATTERN.test("abcdefgh1234 ")).toBe(false);
    expect(UNRAID_KEY_PATTERN.test("abcd efgh1234")).toBe(false);
    expect(UNRAID_KEY_PATTERN.test("abcdefgh1234\n")).toBe(false);
  });

  it("accepts the printable ASCII range at both ends and rejects everything else", () => {
    expect(UNRAID_KEY_PATTERN.test("!".repeat(8))).toBe(true);
    expect(UNRAID_KEY_PATTERN.test("~".repeat(8))).toBe(true);
    expect(UNRAID_KEY_PATTERN.test(" ".repeat(8))).toBe(false);
    expect(UNRAID_KEY_PATTERN.test("\u007f".repeat(8))).toBe(false);
    expect(UNRAID_KEY_PATTERN.test("\u00e9".repeat(8))).toBe(false);
  });

  it("accepts 8 to 256 characters", () => {
    expect(UNRAID_KEY_PATTERN.test("a".repeat(7))).toBe(false);
    expect(UNRAID_KEY_PATTERN.test("a".repeat(8))).toBe(true);
    expect(UNRAID_KEY_PATTERN.test("a")).toBe(false);
    expect(UNRAID_KEY_PATTERN.test("a".repeat(256))).toBe(true);
    expect(UNRAID_KEY_PATTERN.test("a".repeat(257))).toBe(false);
  });
});

describe("UnraidStatusSchema: both flags are required booleans", () => {
  it("keeps both flags and refuses a missing or mistyped one", () => {
    expect(UnraidStatusSchema.parse({ hasKey: false, encryptionAvailable: true })).toEqual({
      hasKey: false,
      encryptionAvailable: true,
    });
    expect(UnraidStatusSchema.safeParse({ hasKey: true }).success).toBe(false);
    expect(UnraidStatusSchema.safeParse({ encryptionAvailable: true }).success).toBe(false);
    expect(UnraidStatusSchema.safeParse({ hasKey: true, encryptionAvailable: 1 }).success).toBe(false);
  });
});

describe("StatusCardSchema: the shape and limits the template relies on", () => {
  const valid = build(REAL);
  const accepts = (patch: Record<string, unknown>): boolean =>
    StatusCardSchema.safeParse({ ...valid, ...patch }).success;

  it("passes a complete card through unchanged, nested sections included", () => {
    expect(StatusCardSchema.parse(valid)).toEqual(valid);
    expect(UnraidCardSchema.parse(valid)).toEqual(valid);
  });

  it("accepts the four health codes and nothing else", () => {
    for (const health of ["ok", "checking", "attention", "stopped"]) {
      expect(accepts({ health })).toBe(true);
    }
    for (const health of ["", "unknown", "OK", null, 1]) {
      expect(accepts({ health })).toBe(false);
    }
  });

  it("is tagged as a status card inside the union", () => {
    expect(accepts({ kind: "" })).toBe(false);
    expect(accepts({ kind: "other" })).toBe(false);
    expect(UnraidCardSchema.safeParse({ ...valid, kind: "" }).success).toBe(false);
    expect(UnraidCardSchema.safeParse({ ...valid, kind: "other" }).success).toBe(false);
    expect(UnraidCardSchema.safeParse(messageCard("offline", "t", "d")).success).toBe(true);
  });

  it("limits hostname, version and cache label in length, from above only", () => {
    expect(accepts({ hostname: "" })).toBe(true);
    expect(accepts({ hostname: "h" })).toBe(true);
    expect(accepts({ hostname: "h".repeat(64) })).toBe(true);
    expect(accepts({ hostname: "h".repeat(65) })).toBe(false);
    expect(accepts({ version: "7" })).toBe(true);
    expect(accepts({ version: null })).toBe(true);
    expect(accepts({ version: "9".repeat(32) })).toBe(true);
    expect(accepts({ version: "9".repeat(33) })).toBe(false);
    expect(accepts({ cache: { ...valid.cache, label: "c" } })).toBe(true);
    expect(accepts({ cache: { ...valid.cache, label: "c".repeat(32) } })).toBe(true);
    expect(accepts({ cache: { ...valid.cache, label: "c".repeat(33) } })).toBe(false);
  });

  it("keeps percentages as whole numbers from 0 to 100", () => {
    for (const parityProgress of [0, 1, 50, 99, 100, null]) {
      expect(accepts({ parityProgress })).toBe(true);
    }
    for (const parityProgress of [-1, 101, 50.5, "5"]) {
      expect(accepts({ parityProgress })).toBe(false);
    }
    expect(accepts({ ram: { ...valid.ram, percent: 50 } })).toBe(true);
    expect(accepts({ ram: { ...valid.ram, percent: 101 } })).toBe(false);
    expect(accepts({ ram: { ...valid.ram, percent: -1 } })).toBe(false);
  });

  it("keeps counts as whole numbers from 0 up", () => {
    expect(accepts({ docker: { running: 0, total: 0 } })).toBe(true);
    expect(accepts({ docker: { running: 3, total: 500 } })).toBe(true);
    expect(accepts({ docker: { running: -1, total: 5 } })).toBe(false);
    expect(accepts({ docker: { running: 1, total: 2.5 } })).toBe(false);
    expect(accepts({ cpu: { percent: 5, threads: 0, tempC: null } })).toBe(true);
    expect(accepts({ cpu: { percent: 5, threads: 64, tempC: null } })).toBe(true);
    expect(accepts({ cpu: { percent: 5, threads: -1, tempC: null } })).toBe(false);
    expect(accepts({ cpu: { percent: 5, threads: 1.5, tempC: null } })).toBe(false);
    expect(accepts({ array: { ...valid.array, disks: 0 } })).toBe(true);
    expect(accepts({ array: { ...valid.array, disks: 12 } })).toBe(true);
    expect(accepts({ array: { ...valid.array, disks: -1 } })).toBe(false);
  });

  it("keeps sizes as non-negative numbers", () => {
    expect(accepts({ ram: { ...valid.ram, usedBytes: 0 } })).toBe(true);
    expect(accepts({ ram: { ...valid.ram, usedBytes: 12.5 } })).toBe(true);
    expect(accepts({ ram: { ...valid.ram, totalBytes: 1e12 } })).toBe(true);
    expect(accepts({ ram: { ...valid.ram, usedBytes: -1 } })).toBe(false);
    expect(accepts({ ram: { ...valid.ram, totalBytes: -1 } })).toBe(false);
  });

  it("requires every field of every section", () => {
    expect(accepts({ ram: { percent: 5 } })).toBe(false);
    expect(accepts({ ram: {} })).toBe(false);
    expect(accepts({ cpu: {} })).toBe(false);
    expect(accepts({ cpu: { percent: 5, threads: null } })).toBe(false);
    expect(accepts({ cpu: { percent: 5, threads: null, tempC: 1.5 } })).toBe(false);
    expect(accepts({ array: { percent: 5, usedBytes: 1, totalBytes: 2 } })).toBe(false);
    expect(accepts({ array: { ...valid.array, avgTempC: undefined } })).toBe(false);
    expect(accepts({ cache: { percent: 5, usedBytes: 1, totalBytes: 2 } })).toBe(false);
    expect(accepts({ docker: { running: 1 } })).toBe(false);
    expect(accepts({ vms: {} })).toBe(false);
    expect(accepts({ stale: undefined })).toBe(false);
    expect(accepts({ bootTimeMs: undefined })).toBe(false);
  });
});

describe("UnraidResponseSchema: the rejection of an unusable answer", () => {
  it("reports a custom issue with a message", () => {
    const result = UnraidResponseSchema.safeParse({ info: null });
    expect(result.success).toBe(false);
    const issue = result.error?.issues[0];
    expect(issue?.code).toBe("custom");
    expect(issue?.message).not.toBe("");
    expect(result.error?.issues.length).toBe(1);
  });
});
