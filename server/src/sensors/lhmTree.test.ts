import { describe, expect, it } from "vitest";
import { buildLhmStatus, LHM_CARD_IDS, parseLhmTree } from "../../../src/sources/lhm/model";
import { buildHostTree, hostHardware } from "./lhmTree";
import type { HostSnapshot } from "./lhmTree";
import type { HwmonChip } from "./readers/hwmon";

const NVME_DEVICE = "/sys/devices/pci0000:00/0000:00:1d.0/0000:01:00.0/nvme/nvme0";

/** The chips of a small Intel host, with made-up values. */
const CHIPS: HwmonChip[] = [
  {
    id: "hwmon1",
    name: "nvme",
    device: NVME_DEVICE,
    temperatures: [
      { index: 1, label: "Composite", celsius: 38.85 },
      { index: 2, label: "Sensor 1", celsius: 40 },
    ],
  },
  {
    id: "hwmon2",
    name: "coretemp",
    device: null,
    temperatures: [
      { index: 1, label: "Package id 0", celsius: 45 },
      { index: 2, label: "Core 0", celsius: 43 },
      { index: 3, label: "Core 1", celsius: 47 },
    ],
  },
];

/**
 * A snapshot of a four-thread host without SMT, with one drive, one GPU and one adapter.
 * @param changes what differs
 * @returns the snapshot
 */
function snapshot(changes: Partial<HostSnapshot> = {}): HostSnapshot {
  return {
    hostname: "host",
    cpu: {
      identity: { name: "Intel(R) Example", vendor: "intel" },
      load: {
        totalPercent: 31.75,
        threads: [
          { index: 0, percent: 25 },
          { index: 1, percent: 2 },
          { index: 2, percent: 100 },
          { index: 3, percent: 0 },
        ],
      },
      clocks: [
        { index: 0, mhz: 3400 },
        { index: 1, mhz: 800 },
        { index: 2, mhz: 2900 },
        { index: 3, mhz: 700 },
      ],
      topology: new Map([
        [0, "0:0"],
        [1, "0:1"],
        [2, "0:2"],
        [3, "0:3"],
      ]),
      power: [{ index: 0, watts: 6.5 }],
    },
    memory: {
      ram: { usedGb: 4, availableGb: 28, percent: 12.5 },
      swap: { usedGb: 1, availableGb: 3, percent: 25 },
    },
    hwmon: CHIPS,
    gpus: [
      {
        maker: "nvidia",
        index: 0,
        name: "NVIDIA GeForce RTX 4080",
        loadPercent: 37,
        tempC: 61,
        hotSpotC: null,
        memTempC: null,
        memUsedMb: 5120,
        memTotalMb: 16376,
        powerW: 212,
        clockMhz: 2505,
        memClockMhz: 10501,
      },
    ],
    drives: [
      {
        name: "Data",
        totalGb: 100,
        freeGb: 25,
        usedPercent: 75,
        device: `${NVME_DEVICE}/nvme0n1/nvme0n1p2`,
      },
    ],
    network: [
      {
        name: "enp1s0",
        rxBytes: 3 * 1024 ** 3,
        txBytes: 1024 ** 3,
        downBps: 12_288_000,
        upBps: 1_024_000,
        speedMbps: 1000,
      },
    ],
    ...changes,
  };
}

/**
 * The status card the exe's LHM source builds from a snapshot: the tree goes through JSON, `parseLhmTree` and
 * `buildLhmStatus`, exactly as an answer of `data.json` does.
 * @param value the snapshot
 * @returns the status card
 */
function card(value: HostSnapshot) {
  const tree = parseLhmTree(JSON.parse(JSON.stringify(buildHostTree(value))));
  expect(tree).not.toBeNull();
  return buildLhmStatus(tree!, false, LHM_CARD_IDS);
}

describe("the host tree as the LHM card reads it", () => {
  it("gives the CPU card its name-independent values: load, threads, clock, temperature and power", () => {
    const { cpu } = card(snapshot());
    expect(cpu).toMatchObject({
      cores: 4,
      percent: 32,
      // Package id 0
      tempC: 45,
      clockMhz: 1950,
      clockMaxMhz: 3400,
      powerW: 7,
      threads: [25, 2, 100, 0],
    });
  });

  it("names the threads of a core like LibreHardwareMonitor and counts cores, not threads (SMT)", () => {
    const smt = snapshot({
      cpu: {
        ...snapshot().cpu,
        topology: new Map([
          [0, "0:0"],
          [1, "0:0"],
          [2, "0:1"],
          [3, "0:1"],
        ]),
      },
    });
    const sensors = hostHardware(smt)[0]!
      .sensors.filter((sensor) => sensor.type === "Load")
      .map((s) => s.name);
    expect(sensors).toEqual([
      "CPU Total",
      "CPU Core #1 Thread #1",
      "CPU Core #1 Thread #2",
      "CPU Core #2 Thread #1",
      "CPU Core #2 Thread #2",
    ]);
    expect(card(smt).cpu).toMatchObject({ cores: 2, threads: [25, 2, 100, 0] });
  });

  it("counts a thread that the topology does not know as a core of its own", () => {
    const unknown = snapshot({ cpu: { ...snapshot().cpu, topology: new Map() } });
    expect(card(unknown).cpu).toMatchObject({ cores: 4, threads: [25, 2, 100, 0] });
  });

  it("gives the RAM card RAM and swap in GB, and the percent", () => {
    expect(card(snapshot()).ram).toMatchObject({
      percent: 13,
      usedGb: 4,
      totalGb: 32,
      freeGb: 28,
      virtualPercent: 25,
      virtualUsedGb: 1,
      virtualTotalGb: 4,
    });
  });

  it("gives the GPU card load, temperature, memory, power and clocks, with the short name", () => {
    expect(card(snapshot()).gpu).toMatchObject({
      percent: 37,
      tempC: 61,
      memUsedMb: 5120,
      memTotalMb: 16376,
      powerW: 212,
      clockMhz: 2510,
    });
  });

  it("gives the drive card the size, the used share and the temperature of the NVMe chip that holds the drive", () => {
    expect(card(snapshot()).drives).toEqual([
      { name: "Data", percent: 75, usedGb: 75, totalGb: 100, tempC: 39 },
    ]);
  });

  it("gives the network card the rates and totals of the adapter, and the load of the busier direction", () => {
    expect(card(snapshot()).network).toMatchObject({
      name: "enp1s0",
      downBps: 12_288_000,
      upBps: 1_024_000,
      downloadedGb: 3,
      uploadedGb: 1,
      // 12 288 000 B/s (the card rounds to KiB) is 98 Mbit/s of 1 Gbit/s
      percent: 10,
    });
  });
});

describe("what is missing stays missing", () => {
  it("leaves out sensors without a value and groups left empty, and keeps a CPU node on the first reading", () => {
    const first = snapshot({
      cpu: { ...snapshot().cpu, load: null, clocks: [], power: [] },
      memory: { ram: null, swap: null },
      hwmon: [],
      gpus: [],
      drives: [],
      network: [],
    });
    expect(card(first)).toMatchObject({
      cpu: { percent: null, tempC: null, clockMhz: null, powerW: null, threads: [] },
      ram: null,
      gpu: null,
      drives: [],
      network: null,
    });
    const ids = hostHardware(first).map((hw) => hw.id);
    expect(ids).toEqual(["/intelcpu/0"]);
  });

  it("has no network load without a link speed or without rates, and no drive temperature without a matching chip", () => {
    const adapter = snapshot().network[0]!;
    expect(card(snapshot({ network: [{ ...adapter, speedMbps: null }] })).network?.percent).toBeNull();
    expect(
      card(snapshot({ network: [{ ...adapter, downBps: null, upBps: null }] })).network?.percent,
    ).toBeNull();
    expect(
      card(snapshot({ network: [{ ...adapter, downBps: 5, upBps: null }] })).network?.percent,
    ).toBeNull();
    const drive = snapshot().drives[0]!;
    expect(card(snapshot({ drives: [{ ...drive, device: null }] })).drives[0]?.tempC).toBeNull();
    expect(
      card(snapshot({ drives: [{ ...drive, device: "/sys/devices/other/sda1" }] })).drives[0]?.tempC,
    ).toBeNull();
    expect(card(snapshot({ hwmon: [] })).drives[0]?.tempC).toBeNull();
  });

  it("caps the network load at 100 percent", () => {
    const adapter = snapshot().network[0]!;
    expect(card(snapshot({ network: [{ ...adapter, downBps: 1e9 }] })).network?.percent).toBe(100);
  });

  it("takes the first temperature of a drive chip without a Composite sensor (SATA drivetemp)", () => {
    const drive = snapshot().drives[0]!;
    const chip: HwmonChip = {
      id: "hwmon3",
      name: "drivetemp",
      device: "/sys/devices/ata2/host1/target1/1:0:0:0",
      temperatures: [{ index: 1, label: null, celsius: 33.4 }],
    };
    const sata = { ...drive, device: "/sys/devices/ata2/host1/target1/1:0:0:0/block/sdb/sdb1" };
    expect(card(snapshot({ drives: [sata], hwmon: [chip] })).drives[0]?.tempC).toBe(33);
    expect(
      card(snapshot({ drives: [sata], hwmon: [{ ...chip, temperatures: [] }] })).drives[0]?.tempC,
    ).toBeNull();
  });
});

/**
 * The CPU node's id and temperature sensors for a snapshot.
 * @param value the snapshot
 * @returns the id and the temperatures by name
 */
function cpuTemps(value: HostSnapshot) {
  const node = hostHardware(value)[0]!;
  // No stray entries: every sensor of the node is a real draft.
  expect(node.sensors.every((sensor) => typeof sensor.type === "string")).toBe(true);
  return {
    id: node.id,
    temps: Object.fromEntries(
      node.sensors.filter((s) => s.type === "Temperature").map((s) => [s.name, s.value]),
    ),
  };
}

describe("the CPU node by maker and temperature chip", () => {
  it("uses the ids of LibreHardwareMonitor for Intel, AMD and other CPUs", () => {
    const base = snapshot().cpu;
    const id = (vendor: "intel" | "amd" | "other") =>
      cpuTemps(snapshot({ cpu: { ...base, identity: { name: "x", vendor } } })).id;
    expect([id("intel"), id("amd"), id("other")]).toEqual(["/intelcpu/0", "/amdcpu/0", "/cpu/0"]);
  });

  it("maps coretemp to package, cores and their average", () => {
    expect(cpuTemps(snapshot()).temps).toStrictEqual({
      "CPU Package": 45,
      "CPU Core #1": 43,
      "CPU Core #2": 47,
      "Core Average": 45,
    });
    const onlyPackage: HwmonChip = {
      id: "h",
      name: "coretemp",
      device: null,
      temperatures: [{ index: 1, label: "Package id 0", celsius: 50 }],
    };
    expect(cpuTemps(snapshot({ hwmon: [onlyPackage] })).temps).toStrictEqual({ "CPU Package": 50 });
    const odd: HwmonChip = {
      id: "h",
      name: "coretemp",
      device: null,
      temperatures: [
        { index: 1, label: null, celsius: 50 },
        { index: 2, label: "Core x", celsius: 60 },
      ],
    };
    expect(cpuTemps(snapshot({ hwmon: [odd] })).temps).toStrictEqual({});
  });

  it("maps k10temp to the die temperature and the CCDs, preferring Tdie over Tctl", () => {
    const k10: HwmonChip = {
      id: "h",
      name: "k10temp",
      device: null,
      temperatures: [
        { index: 1, label: "Tctl", celsius: 70 },
        { index: 3, label: "Tccd1", celsius: 60 },
        { index: 4, label: "Tccd2", celsius: 62 },
        { index: 5, label: "Tdie", celsius: 55 },
      ],
    };
    expect(cpuTemps(snapshot({ hwmon: [k10] })).temps).toStrictEqual({
      "Core (Tctl/Tdie)": 55,
      "CCD1 (Tdie)": 60,
      "CCD2 (Tdie)": 62,
    });
    const tctlOnly = { ...k10, name: "zenpower", temperatures: [{ index: 1, label: "Tctl", celsius: 70 }] };
    expect(cpuTemps(snapshot({ hwmon: [tctlOnly] })).temps).toStrictEqual({ "Core (Tctl/Tdie)": 70 });
    const unlabeled = { ...k10, temperatures: [{ index: 1, label: null, celsius: 1 }] };
    expect(cpuTemps(snapshot({ hwmon: [unlabeled] })).temps).toStrictEqual({});
    const none = { ...k10, temperatures: [{ index: 1, label: "other", celsius: 1 }] };
    expect(cpuTemps(snapshot({ hwmon: [none] })).temps).toStrictEqual({});
  });

  it("maps an ARM SoC chip to the package temperature", () => {
    const soc: HwmonChip = {
      id: "h",
      name: "cpu_thermal",
      device: null,
      temperatures: [{ index: 1, label: null, celsius: 48 }],
    };
    expect(cpuTemps(snapshot({ hwmon: [soc] })).temps).toStrictEqual({ "CPU Package": 48 });
    expect(cpuTemps(snapshot({ hwmon: [{ ...soc, temperatures: [] }] })).temps).toStrictEqual({});
    expect(cpuTemps(snapshot({ hwmon: [{ ...soc, name: null }] })).temps).toStrictEqual({});
  });
});

describe("the structure of the tree", () => {
  it("has the shape of data.json: root, computer, hardware, a group per type, numbered sensors", () => {
    const tree = buildHostTree(snapshot());
    const computer = tree.Children[0]!;
    expect(computer.Text).toBe("host");
    expect(computer.Children.map((hw) => hw.HardwareId)).toEqual([
      "/intelcpu/0",
      "/ram",
      "/vram",
      "/nvidiagpu/0",
      "/storage/0",
      "/nic/0",
    ]);
    const cpu = computer.Children[0]!;
    expect(cpu.Children.map((group) => group.Text)).toEqual(["Clock", "Temperature", "Load", "Power"]);
    const clocks = cpu.Children[0]!.Children;
    expect(clocks.map((sensor) => sensor.SensorId)).toEqual([
      "/intelcpu/0/clock/0",
      "/intelcpu/0/clock/1",
      "/intelcpu/0/clock/2",
      "/intelcpu/0/clock/3",
    ]);
  });

  it("gives every node a distinct id, as LibreHardwareMonitor does", () => {
    const ids: number[] = [];
    const walk = (node: { id: number; Children: readonly unknown[] }): void => {
      ids.push(node.id);
      for (const child of node.Children) walk(child as typeof node);
    };
    walk(buildHostTree(snapshot()));
    expect(new Set(ids).size).toBe(ids.length);
  });
});

/**
 * A hardware node of a snapshot by its id.
 * @param value the snapshot
 * @param id the hardware id
 * @returns the node
 */
function hardwareOf(value: HostSnapshot, id: string) {
  const found = hostHardware(value).find((hw) => hw.id === id);
  expect(found).toBeDefined();
  return found!;
}

describe("mutation guards: names and boundaries the LHM source depends on", () => {
  it.each(["cpu_thermal", "cpu-thermal", "soc_thermal", "soc-thermal"])("maps the ARM chip %s", (name) => {
    const soc: HwmonChip = {
      id: "h",
      name,
      device: null,
      temperatures: [{ index: 1, label: null, celsius: 48 }],
    };
    expect(cpuTemps(snapshot({ hwmon: [soc] })).temps).toStrictEqual({ "CPU Package": 48 });
  });

  it("does not take the temperature of a chip that is not a CPU chip", () => {
    const other: HwmonChip = {
      id: "h",
      name: "acpitz",
      device: null,
      temperatures: [{ index: 1, label: null, celsius: 48 }],
    };
    expect(cpuTemps(snapshot({ hwmon: [other] })).temps).toStrictEqual({});
  });

  it("matches the labels of coretemp and k10temp as a whole, with every digit", () => {
    const coretemp: HwmonChip = {
      id: "h",
      name: "coretemp",
      device: null,
      temperatures: [
        { index: 1, label: "Package id 10", celsius: 50 },
        { index: 2, label: "Package id 0 x", celsius: 51 },
        { index: 3, label: "xPackage id 0", celsius: 52 },
        { index: 4, label: "Core 12", celsius: 60 },
        { index: 5, label: "Core 1 x", celsius: 61 },
        { index: 6, label: "xCore 1", celsius: 62 },
      ],
    };
    expect(cpuTemps(snapshot({ hwmon: [coretemp] })).temps).toStrictEqual({
      "CPU Package": 50,
      "CPU Core #13": 60,
      "Core Average": 60,
    });
    const k10: HwmonChip = {
      id: "h",
      name: "k10temp",
      device: null,
      temperatures: [
        { index: 1, label: "Tccd12", celsius: 60 },
        { index: 2, label: "Tccd1x", celsius: 61 },
        { index: 3, label: "xTccd1", celsius: 62 },
      ],
    };
    expect(cpuTemps(snapshot({ hwmon: [k10] })).temps).toStrictEqual({ "CCD12 (Tdie)": 60 });
  });

  it("orders the threads of a core by their index, whatever order the readers found them in", () => {
    const base = snapshot().cpu;
    const unordered = snapshot({
      cpu: {
        ...base,
        topology: new Map([
          [3, "0:1"],
          [1, "0:0"],
          [2, "0:1"],
          [0, "0:0"],
        ]),
        load: {
          totalPercent: 0,
          threads: [
            { index: 3, percent: 30 },
            { index: 1, percent: 10 },
            { index: 2, percent: 20 },
            { index: 0, percent: 0 },
          ],
        },
        clocks: [],
      },
    });
    const loads = Object.fromEntries(
      hostHardware(unordered)[0]!
        .sensors.filter((s) => s.type === "Load")
        .map((s) => [s.name, s.value]),
    );
    expect(loads).toStrictEqual({
      "CPU Total": 0,
      "CPU Core #1 Thread #1": 0,
      "CPU Core #1 Thread #2": 10,
      "CPU Core #2 Thread #1": 20,
      "CPU Core #2 Thread #2": 30,
    });
  });

  it("names the threads of cores without SMT by the core only", () => {
    const names = hardwareOf(snapshot(), "/intelcpu/0")
      .sensors.filter((s) => s.type === "Load")
      .map((s) => s.name);
    expect(names).toEqual(["CPU Total", "CPU Core #1", "CPU Core #2", "CPU Core #3", "CPU Core #4"]);
  });

  it("takes a core's clock from the first of its threads that has one, and has none for a core without", () => {
    const base = snapshot().cpu;
    const clocks = (mhz: { index: number; mhz: number }[]) =>
      hardwareOf(
        snapshot({
          cpu: {
            ...base,
            topology: new Map([
              [0, "0:0"],
              [1, "0:0"],
              [2, "0:1"],
            ]),
            clocks: mhz,
          },
        }),
        "/intelcpu/0",
      )
        .sensors.filter((s) => s.type === "Clock")
        .map((s) => [s.name, s.value]);
    expect(clocks([{ index: 1, mhz: 900 }])).toEqual([["Core #1", 900]]);
    expect(
      clocks([
        { index: 0, mhz: 1000 },
        { index: 1, mhz: 900 },
        { index: 2, mhz: 800 },
      ]),
    ).toEqual([
      ["Core #1", 1000],
      ["Core #2", 800],
    ]);
  });

  it("uses the ids of LibreHardwareMonitor for AMD and Intel GPUs", () => {
    const gpu = snapshot().gpus[0]!;
    const id = (maker: "nvidia" | "amd" | "intel") => {
      const hardware = hostHardware(snapshot({ gpus: [{ ...gpu, maker, index: 2 }] }));
      return hardware[3]!.id;
    };
    expect([id("nvidia"), id("amd"), id("intel")]).toEqual(["/nvidiagpu/2", "/atigpu/2", "/intelgpu/2"]);
  });

  it("gives a GPU all its sensors, typed and named as LibreHardwareMonitor does", () => {
    const gpu = {
      ...snapshot().gpus[0]!,
      loadPercent: 1,
      tempC: 2,
      hotSpotC: 3,
      memTempC: 4,
      memUsedMb: 5,
      memTotalMb: 6,
      powerW: 7,
      clockMhz: 8,
      memClockMhz: 9,
    };
    expect(hardwareOf(snapshot({ gpus: [gpu] }), "/nvidiagpu/0").sensors).toStrictEqual([
      { type: "Load", name: "GPU Core", value: 1 },
      { type: "Temperature", name: "GPU Core", value: 2 },
      { type: "Temperature", name: "GPU Hot Spot", value: 3 },
      { type: "Temperature", name: "GPU Memory", value: 4 },
      { type: "SmallData", name: "GPU Memory Used", value: 5 },
      { type: "SmallData", name: "GPU Memory Total", value: 6 },
      { type: "Power", name: "GPU Package", value: 7 },
      { type: "Clock", name: "GPU Core", value: 8 },
      { type: "Clock", name: "GPU Memory", value: 9 },
    ]);
  });

  it("names the memory nodes and takes only the temperature of nvme and drivetemp chips for a drive", () => {
    const value = snapshot();
    expect(hardwareOf(value, "/ram").name).toBe("Total Memory");
    expect(hardwareOf(value, "/vram").name).toBe("Virtual Memory");
    const drive = value.drives[0]!;
    const chip = value.hwmon[0]!;
    // a chip of another kind that sits on the same device
    expect(hardwareOf(snapshot({ hwmon: [{ ...chip, name: "other" }] }), "/storage/0").sensors).toHaveLength(
      3,
    );
    expect(hardwareOf(snapshot({ hwmon: [{ ...chip, name: null }] }), "/storage/0").sensors).toHaveLength(3);
    // no stray entry for a drive without a temperature
    expect(
      hardwareOf(snapshot({ drives: [{ ...drive, device: null }] }), "/storage/0").sensors,
    ).toStrictEqual([
      { type: "Load", name: "Used Space", value: 75 },
      { type: "Data", name: "Total Space", value: 100 },
      { type: "Data", name: "Free Space", value: 25 },
    ]);
  });

  it("never matches a chip without a device to a drive", () => {
    const value = snapshot();
    const drive = value.drives[0]!;
    const chip = { ...value.hwmon[0]!, device: null };
    // "null/..." is what a missing device would look like if it were turned into text
    const sensors = hardwareOf(
      snapshot({ drives: [{ ...drive, device: "null/nvme0n1" }], hwmon: [chip] }),
      "/storage/0",
    ).sensors;
    expect(sensors).toHaveLength(3);
  });

  it("prefers the Composite sensor wherever it sits, and names the other kind of drive temperature", () => {
    const value = snapshot();
    const chip = value.hwmon[0]!;
    const reversed: HwmonChip = { ...chip, temperatures: chip.temperatures.toReversed() };
    const last = (changes: HwmonChip) =>
      hardwareOf(snapshot({ hwmon: [changes] }), "/storage/0").sensors.at(-1);
    expect(last(reversed)).toStrictEqual({
      type: "Temperature",
      name: "Composite Temperature",
      value: 38.85,
    });
    expect(last({ ...chip, temperatures: [{ index: 1, label: "Sensor 1", celsius: 40 }] })).toStrictEqual({
      type: "Temperature",
      name: "Temperature",
      value: 40,
    });
  });

  it("has no network load when only one direction is known", () => {
    const adapter = snapshot().network[0]!;
    const load = (changes: Partial<typeof adapter>) =>
      hardwareOf(snapshot({ network: [{ ...adapter, ...changes }] }), "/nic/0").sensors[0]!.value;
    expect(load({ downBps: null, upBps: 5 })).toBeNull();
    expect(load({ downBps: 5, upBps: null })).toBeNull();
    expect(load({ downBps: null, upBps: null })).toBeNull();
  });

  it("numbers the tree's nodes upwards from 0 and gives only sensors with a value a leaf", () => {
    const ids: number[] = [];
    const leaves: (number | undefined)[] = [];
    const walk = (n: { id: number; RawValue?: number; Children: readonly unknown[] }): void => {
      ids.push(n.id);
      if (n.Children.length === 0) leaves.push(n.RawValue);
      for (const child of n.Children) walk(child as typeof n);
    };
    walk(buildHostTree(snapshot()));
    expect(ids[0]).toBe(0);
    expect(ids.every((id) => Number.isInteger(id) && id >= 0)).toBe(true);
    expect(leaves.length).toBeGreaterThan(0);
    expect(leaves.every((value) => typeof value === "number")).toBe(true);
  });
});
