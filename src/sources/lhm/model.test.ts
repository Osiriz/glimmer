import { t } from "../../shared/i18n/translate";
import { describe, expect, it } from "vitest";
import sample from "./fixtures/lhm-data.json";
import {
  LHM_ADDRESS_MAX_LENGTH,
  LHM_CARD_IDS,
  LHM_CARD_TITLE_KEYS,
  LHM_DEFAULT_LAYOUT,
  LHM_MAX_CARDS,
  MAX_OTHER_ADAPTERS,
  LhmCardSchema,
  LhmGpuSchema,
  LhmLayoutSchema,
  LhmNetworkSchema,
  LhmOtherAdapterSchema,
  LhmOtherGpuSchema,
  LhmRamSchema,
  LhmStatusCardSchema,
  buildLhmStatus,
  splitLhmAddress,
  normalizeLhmEndpoint,
  parseLhmTree,
  parseSensorValue,
  shortGpuName,
  LhmStatusSchema,
} from "./model";
import type { LhmLayout, LhmStatusCard, LhmTree } from "./model";
import { LHM_HISTORY_POINTS } from "./intervals";

/** The four cards of the classic screen (network is left out: the layout holds four at most). */
const ALL: LhmLayout = ["cpu", "gpu", "ram", "drives"];

// Helpers that build data.json nodes the way LibreHardwareMonitor writes them.
let nextId = 1;
function sensor(type: string, name: string, raw: unknown, id = `/x/${nextId}`): Record<string, unknown> {
  nextId += 1;
  return { id: nextId, Text: name, SensorId: id, Type: type, RawValue: raw, Value: raw, Children: [] };
}
function hardware(id: string, name: string, sensors: unknown[]): Record<string, unknown> {
  return { id: nextId++, Text: name, HardwareId: id, Children: [{ Text: "Group", Children: sensors }] };
}
/**
 * A network adapter the way LibreHardwareMonitor lists it.
 * @param id the hardware id
 * @param name the adapter name
 * @param traffic the readings of its sensors
 * @returns the data.json node
 */
function nic(
  id: string,
  name: string,
  traffic: { down: number; up: number; load: number; downSpeed: number; upSpeed: number },
): Record<string, unknown> {
  return hardware(id, name, [
    sensor("Load", "Network Utilization", traffic.load),
    sensor("Throughput", "Upload Speed", traffic.upSpeed),
    sensor("Throughput", "Download Speed", traffic.downSpeed),
    sensor("Data", "Data Uploaded", traffic.up),
    sensor("Data", "Data Downloaded", traffic.down),
  ]);
}

function root(...hw: unknown[]): Record<string, unknown> {
  return { id: 0, Text: "Sensor", Children: [{ id: 1, Text: "PC", Children: hw }] };
}
function tree(...hw: unknown[]): LhmTree {
  const parsed = parseLhmTree(root(...hw));
  if (!parsed) throw new Error("fixture is not a tree");
  return parsed;
}

describe("normalizeLhmEndpoint", () => {
  it("builds an http origin from host names, IPv4 and IPv6 addresses", () => {
    expect(normalizeLhmEndpoint("localhost", 8085)).toBe("http://localhost:8085");
    expect(normalizeLhmEndpoint("  192.168.1.20 ", 9000)).toBe("http://192.168.1.20:9000");
    expect(normalizeLhmEndpoint("Gaming-PC.local", 8085)).toBe("http://gaming-pc.local:8085");
    expect(normalizeLhmEndpoint("::1", 8085)).toBe("http://[::1]:8085");
    expect(normalizeLhmEndpoint("[fe80::1]", 1)).toBe("http://[fe80::1]:1");
    // The default http port disappears from the origin; still the same server.
    expect(normalizeLhmEndpoint("localhost", 80)).toBe("http://localhost");
  });

  it("accepts an http:// or https:// prefix (reverse proxy) and one trailing slash", () => {
    expect(normalizeLhmEndpoint("http://localhost", 8085)).toBe("http://localhost:8085");
    expect(normalizeLhmEndpoint(" HTTPS://LHM.example.lan/ ", 443)).toBe("https://lhm.example.lan");
    expect(normalizeLhmEndpoint("https://192.168.1.20", 8443)).toBe("https://192.168.1.20:8443");
    expect(normalizeLhmEndpoint("https://[::1]", 8085)).toBe("https://[::1]:8085");
    expect(normalizeLhmEndpoint("localhost/", 8085)).toBe("http://localhost:8085");
  });

  it("refuses schemes, paths, credentials, whitespace and bad ports", () => {
    for (const host of [
      "",
      "   ",
      "https://",
      "http:///",
      "ftp://localhost",
      "https://lhm.example.lan/lhm",
      "https://user@lhm.example.lan",
      "https:/localhost",
      "localhost/data.json",
      "localhost?x=1",
      "localhost#x",
      "user@localhost",
      "my host",
      "\\\\server\\share",
      "%41",
      "a:b:c:zz",
      "[::1",
      "h".repeat(254),
      `https://${"h".repeat(254)}`,
    ]) {
      expect(normalizeLhmEndpoint(host, 8085)).toBeNull();
    }
    for (const port of [0, -1, 65536, 80.5, Number.NaN]) {
      expect(normalizeLhmEndpoint("localhost", port)).toBeNull();
    }
  });
});

describe("splitLhmAddress", () => {
  it("splits off an optional scheme; a plain host means http", () => {
    expect(splitLhmAddress("pc.local")).toEqual({ scheme: "http:", host: "pc.local" });
    expect(splitLhmAddress("Https://proxy.lan/")).toEqual({ scheme: "https:", host: "proxy.lan" });
    expect(splitLhmAddress("http://10.0.0.2")).toEqual({ scheme: "http:", host: "10.0.0.2" });
    expect(splitLhmAddress(" https:// ")).toBeNull();
  });
});

describe("parseSensorValue", () => {
  it("reads numbers (newer servers) as they are", () => {
    expect(parseSensorValue(50.5, "Temperature")).toBe(50.5);
    expect(parseSensorValue(18.5, "Data")).toBe(18.5);
    expect(parseSensorValue(Number.NaN, "Load")).toBeNull();
    expect(parseSensorValue(Number.POSITIVE_INFINITY, "Load")).toBeNull();
  });

  it("reads text in either number format with its unit (older servers)", () => {
    expect(parseSensorValue("50,5 °C", "Temperature")).toBe(50.5);
    expect(parseSensorValue("3972.0 MHz", "Clock")).toBe(3972);
    expect(parseSensorValue("4,3 %", "Load")).toBeCloseTo(4.3);
    expect(parseSensorValue("-5,0 °C", "Temperature")).toBe(-5);
    expect(parseSensorValue("12", "Power")).toBe(12);
  });

  it("converts °F and scales sizes to GB (Data) or MB (SmallData)", () => {
    expect(parseSensorValue("212,0 °F", "Temperature")).toBe(100);
    expect(parseSensorValue("2,0 TB", "Data")).toBe(2048);
    expect(parseSensorValue("512,0 MB", "Data")).toBe(0.5);
    expect(parseSensorValue("1048576 KB", "Data")).toBe(1);
    expect(parseSensorValue("1,5 GB", "SmallData")).toBe(1536);
    expect(parseSensorValue("2048 KB", "SmallData")).toBe(2);
    expect(parseSensorValue("1 TB", "SmallData")).toBe(1024 ** 2);
    // Unknown units are kept as they are.
    expect(parseSensorValue("128,1 XB/s", "Throughput")).toBeCloseTo(128.1);
  });

  it.each([
    ["10,0 B/s", 10],
    ["512,0 KB/s", 512 * 1024],
    ["12.5 MB/s", 12.5 * 1024 ** 2],
    ["1 GB/s", 1024 ** 3],
  ])("reads the throughput %s as bytes per second", (text, bytes) => {
    expect(parseSensorValue(text, "Throughput")).toBe(bytes);
  });

  it("returns null for anything else", () => {
    for (const raw of ["", "n/a", "-", null, undefined, true, {}, []]) {
      expect(parseSensorValue(raw, "Load")).toBeNull();
    }
  });
});

describe("parseLhmTree", () => {
  it("flattens the real sample into hardware with their own sensors", () => {
    const parsed = parseLhmTree(sample);
    expect(parsed?.hostname).toBe("DESKTOP-PC");
    const ids = parsed?.hardware.map((hw) => hw.id) ?? [];
    expect(ids).toContain("/amdcpu/0");
    expect(ids).toContain("/ram");
    expect(ids).toContain("/nvme/1");
    // The chip below the mainboard is its own hardware; its sensors do not belong to the board.
    const board = parsed?.hardware.find((hw) => hw.id === "/motherboard");
    expect(board?.sensors).toEqual([]);
    const cpu = parsed?.hardware.find((hw) => hw.id === "/amdcpu/0");
    expect(cpu?.sensors.find((s) => s.name === "CPU Total")).toMatchObject({ type: "Load", value: 4.3 });
  });

  it("prefers RawValue and falls back to Value", () => {
    const parsed = tree(
      hardware("/ram", "Memory", [
        {
          Text: "Memory",
          SensorId: "/ram/load/0",
          Type: "Load",
          RawValue: "x",
          Value: "20,0 %",
          Children: [],
        },
        {
          Text: "Memory Used",
          SensorId: "/ram/data/0",
          Type: "Data",
          RawValue: 8,
          Value: "9,0 GB",
          Children: [],
        },
      ]),
    );
    expect(parsed.hardware[0]?.sensors.map((s) => s.value)).toEqual([20, 8]);
  });

  it("refuses bodies that are no sensor tree", () => {
    for (const json of [null, 5, "x", [], {}, { Children: "no" }]) expect(parseLhmTree(json)).toBeNull();
  });

  it("skips malformed nodes, sensors without hardware and bounds the walk", () => {
    const parsed = parseLhmTree({
      Children: [
        null,
        "x",
        { Text: 5, Children: [{ SensorId: "/orphan", Type: "Load", RawValue: 1 }] },
        {
          HardwareId: "/ram",
          Children: [
            { SensorId: "/ram/load/0", RawValue: 3 },
            { SensorId: "   ", Text: "blank id" },
            { Children: "not a list" },
          ],
        },
      ],
    });
    expect(parsed?.hostname).toBeNull();
    expect(parsed?.hardware).toEqual([
      { id: "/ram", name: "/ram", sensors: [{ id: "/ram/load/0", type: "", name: "", value: 3 }] },
    ]);

    // A hostile, very deep tree stops at the depth limit instead of overflowing the stack.
    let deep: Record<string, unknown> = { HardwareId: "/deep", Children: [] };
    for (let i = 0; i < 100; i += 1) deep = { Children: [deep] };
    expect(parseLhmTree({ Children: [deep] })?.hardware).toEqual([]);

    // A very wide tree stops at the node limit.
    const wide = Array.from({ length: 60_000 }, (_, i) => ({ HardwareId: `/hdd/${i}`, Children: [] }));
    expect(parseLhmTree({ Children: wide })?.hardware.length).toBeLessThan(50_000);
  });

  it("does not count entries that are no node against the size limit", () => {
    const junk = Array.from({ length: 60_000 }, () => 1);
    const padded = parseLhmTree({ Children: [...junk, hardware("/hdd/0", "Disk", [])] });
    expect(padded?.hardware.map(({ id }) => id)).toEqual(["/hdd/0"]);
  });

  it("shortens overlong texts", () => {
    const parsed = tree(hardware("/hdd/0", "n".repeat(500), []));
    expect(parsed.hardware[0]?.name).toHaveLength(128);
  });
});

describe("shortGpuName", () => {
  it("drops the vendor words and trademark marks", () => {
    expect(shortGpuName("NVIDIA GeForce RTX 4080")).toBe("RTX 4080");
    expect(shortGpuName("AMD Radeon RX 7900 XT")).toBe("RX 7900 XT");
    expect(shortGpuName("Intel(R) Arc(TM) A770 Graphics")).toBe("Arc A770 Graphics");
    expect(shortGpuName("AMD Radeon(TM) Graphics")).toBe("AMD Radeon Graphics");
    expect(shortGpuName("NVIDIA")).toBe("NVIDIA");
  });
});

describe("buildLhmStatus", () => {
  it("builds the card of the real sample", () => {
    const parsed = parseLhmTree(sample);
    if (!parsed) throw new Error("sample is not a tree");
    const card = buildLhmStatus(parsed, false, ALL);
    expect(
      LhmCardSchema.safeParse({ style: { hue: 0, hue2: 40, theme: "dark" }, layout: ALL, body: card })
        .success,
    ).toBe(true);
    expect(card.stale).toBe(false);
    expect(card.cpu).toEqual({
      cores: 8,
      percent: 4,
      tempC: 51,
      clockMhz: 3970,
      clockMaxMhz: 4840,
      powerW: 35,
      threads: [9, 2, 11, 9, 0, 0, 20, 0, 0, 0, 9, 8, 0, 0, 0, 0],
    });
    // The discrete card wins over the integrated GPU (more video memory).
    expect(card.gpu).toEqual({
      name: "RX 7900 XT",
      percent: 9,
      tempC: 60,
      memUsedMb: 1881,
      memTotalMb: 20464,
      powerW: 93,
      clockMhz: 170,
      memClockMhz: 2490,
      hotSpotC: 68,
      memTempC: 80,
      fps: null,
      // The integrated GPU follows as a further one.
      others: [{ name: "AMD Radeon Graphics", percent: 0, tempC: 44 }],
    });
    expect(card.ram).toEqual({
      percent: 29,
      usedGb: 18.5,
      totalGb: 63.1,
      freeGb: 44.6,
      tempC: 46,
      modules: 2,
      virtualPercent: 34,
      virtualUsedGb: 23,
      virtualTotalGb: 67.1,
    });
    expect(card.drives.map((drive) => drive.name)).toEqual(["Example NVMe 2TB", "Example SSD 960GB"]);
    expect(card.drives[0]).toEqual({
      name: "Example NVMe 2TB",
      percent: 94,
      usedGb: 1872.2,
      totalGb: 2000.4,
      tempC: 50,
    });
    expect(card.drives[1]?.tempC).toBe(33);
    expect(buildLhmStatus(parsed, true, ALL).stale).toBe(true);
  });

  it("reads Intel and NVIDIA sensor names", () => {
    const card = buildLhmStatus(
      tree(
        hardware("/intelcpu/0", "Intel Core i7", [
          sensor("Load", "CPU Total", "55,4 %"),
          sensor("Temperature", "CPU Core #1 Distance to TjMax", "40,0 °C"),
          sensor("Temperature", "CPU Package", "61,6 °C"),
          sensor("Clock", "CPU Core #1", "4800,0 MHz"),
          sensor("Clock", "CPU Core #2", "4600,0 MHz"),
          sensor("Clock", "CPU Core #3", null),
          sensor("Power", "CPU Package", "88,4 W"),
        ]),
        hardware("/gpu-nvidia/0", "NVIDIA GeForce RTX 4080", [
          sensor("Load", "GPU Core", 78),
          sensor("Temperature", "GPU Hot Spot", 70),
          sensor("SmallData", "GPU Memory Used", 11674),
          sensor("SmallData", "GPU Memory Total", 16376),
        ]),
      ),
      false,
      ALL,
    );
    expect(card.cpu).toEqual({
      cores: 3,
      percent: 55,
      tempC: 62,
      clockMhz: 4700,
      clockMaxMhz: 4800,
      powerW: 88,
      threads: [],
    });
    expect(card.gpu).toEqual({
      name: "RTX 4080",
      percent: 78,
      tempC: 70,
      memUsedMb: 11674,
      memTotalMb: 16376,
      powerW: null,
      clockMhz: null,
      memClockMhz: null,
      hotSpotC: null,
      memTempC: null,
      fps: null,
      others: [],
    });
  });

  it("falls back to helper sensors and shows unknown values as null", () => {
    const card = buildLhmStatus(
      tree(
        hardware("/cpu/0", "Generic CPU", [
          sensor("Temperature", "Tctl Limit", 95),
          sensor("Temperature", "Something", 41),
          sensor("Clock", "Bus Speed", 100),
        ]),
        hardware("/gpu-intel/0", "Intel(R) UHD Graphics", [
          sensor("Load", "D3D 3D", 3),
          sensor("SmallData", "D3D Dedicated Memory Used", 100),
        ]),
        hardware("/hdd/0", "Old Disk", [sensor("Temperature", "Warning Temperature", 70)]),
      ),
      false,
      ALL,
    );
    expect(card.cpu).toEqual({
      cores: null,
      percent: null,
      tempC: 41,
      clockMhz: null,
      clockMaxMhz: null,
      powerW: null,
      threads: [],
    });
    expect(card.gpu).toEqual({
      name: "UHD Graphics",
      percent: 3,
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
    });
    expect(card.ram).toBeNull();
    expect(card.drives).toEqual([
      { name: "Old Disk", percent: null, usedGb: null, totalGb: null, tempC: null },
    ]);
  });

  it("clamps and drops implausible values", () => {
    const card = buildLhmStatus(
      tree(
        hardware("/amdcpu/0", "CPU", [
          sensor("Load", "CPU Total", 130),
          sensor("Temperature", "Core (Tctl/Tdie)", 1000),
          sensor("Power", "Package", -5),
          sensor("Clock", "Cores (Average)", 2e9),
        ]),
        hardware("/gpu-amd/0", "GPU", [sensor("Load", "GPU Core", -3)]),
      ),
      false,
      ALL,
    );
    expect(card.cpu).toMatchObject({ cores: null, percent: 100, tempC: null, clockMhz: null, powerW: null });
    expect(card.gpu?.percent).toBe(0);
  });

  it("shows memory modules alone, without a memory node", () => {
    const withDimm = buildLhmStatus(
      tree(hardware("/memory/dimm/0", "DIMM", [sensor("Temperature", "DIMM #0", 44.6)])),
      false,
      ALL,
    );
    expect(withDimm.ram).toEqual({
      percent: null,
      usedGb: null,
      totalGb: null,
      freeGb: null,
      tempC: 45,
      modules: 1,
      virtualPercent: null,
      virtualUsedGb: null,
      virtualTotalGb: null,
    });
    const empty = buildLhmStatus(tree(hardware("/memory/dimm/0", "DIMM", [])), false, ALL);
    expect(empty).toEqual({
      kind: "status",
      stale: false,
      cpu: null,
      gpu: null,
      ram: null,
      drives: [],
      network: null,
      history: { cpu: null, gpu: null, ram: null, network: null },
      rings: { cpu: null, gpu: null, ram: null },
    });
  });

  it("keeps the first GPU when a later one has less video memory", () => {
    const card = buildLhmStatus(
      tree(
        hardware("/gpu-nvidia/0", "NVIDIA GeForce RTX 4080", [
          sensor("SmallData", "GPU Memory Total", 16376),
        ]),
        hardware("/gpu-intel/0", "Intel(R) UHD Graphics", [sensor("SmallData", "GPU Memory Total", 512)]),
      ),
      false,
      ALL,
    );
    expect(card.gpu?.name).toBe("RTX 4080");
  });

  it("leaves the memory total unknown without the available amount", () => {
    const card = buildLhmStatus(
      tree(
        hardware("/ram", "Total Memory", [sensor("Load", "Memory", 50), sensor("Data", "Memory Used", 8)]),
      ),
      false,
      ALL,
    );
    expect(card.ram).toMatchObject({ percent: 50, usedGb: 8, totalGb: null, freeGb: null, tempC: null });
    const exact = buildLhmStatus(
      tree(hardware("/ram", "Total Memory", [sensor("Data", "Memory Used", "19,2 GB")])),
      false,
      ALL,
    );
    expect(exact.ram?.usedGb).toBe(19.2);
  });

  it("keeps at most 16 drives", () => {
    const drives = Array.from({ length: 20 }, (_, i) => hardware(`/ssd/${i}`, `SSD ${i}`, []));
    expect(buildLhmStatus(tree(...drives), false, ALL).drives).toHaveLength(16);
  });

  it("leaves out the cards that are not on the screen", () => {
    const parsed = parseLhmTree(sample);
    if (!parsed) throw new Error("sample is not a tree");
    const onlyGpu = buildLhmStatus(parsed, false, ["gpu"]);
    expect(onlyGpu.gpu).not.toBeNull();
    expect(onlyGpu.cpu).toBeNull();
    expect(onlyGpu.ram).toBeNull();
    expect(onlyGpu.drives).toEqual([]);
    const withoutGpu = buildLhmStatus(parsed, false, ["cpu", "ram", "drives"]);
    expect(withoutGpu.gpu).toBeNull();
    expect(withoutGpu.cpu).not.toBeNull();
    expect(withoutGpu.ram).not.toBeNull();
    expect(withoutGpu.drives).toHaveLength(2);
  });

  it("reads thread loads (also with a thread suffix), the peak clock and the other GPUs", () => {
    const card = buildLhmStatus(
      tree(
        hardware("/amdcpu/0", "CPU", [
          sensor("Load", "CPU Core #1 Thread #1", 10.4),
          sensor("Load", "CPU Core #1 Thread #2", 99.6),
          sensor("Load", "CPU Core #2", null),
          sensor("Load", "CPU Core Max", 99),
          sensor("Load", "CPU Total", 50),
          sensor("Clock", "Core #1", 4000),
          sensor("Clock", "Core #1 (Effective)", 9000),
          sensor("Clock", "Core #2", 5004),
        ]),
        hardware("/gpu-nvidia/0", "NVIDIA GeForce RTX 4080", [
          sensor("SmallData", "GPU Memory Total", 16376),
        ]),
        hardware("/gpu-intel/0", "Intel(R) UHD Graphics", [
          sensor("Load", "GPU Core", 7),
          sensor("Temperature", "GPU Core", 41),
          sensor("SmallData", "GPU Memory Total", 512),
        ]),
        hardware("/gpu-nvidia/1", "NVIDIA GeForce GTX 1050", [sensor("SmallData", "GPU Memory Total", 4096)]),
      ),
      false,
      ALL,
    );
    expect(card.cpu?.threads).toEqual([10, 100]);
    expect(card.cpu?.clockMaxMhz).toBe(5000);
    expect(card.gpu?.name).toBe("RTX 4080");
    // Largest video memory first.
    expect(card.gpu?.others).toEqual([
      { name: "GTX 1050", percent: null, tempC: null },
      { name: "UHD Graphics", percent: 7, tempC: 41 },
    ]);
  });

  it("keeps at most 64 threads and 3 other GPUs", () => {
    const threads = Array.from({ length: 70 }, (_, i) => sensor("Load", `CPU Core #${i + 1}`, i));
    const gpus = Array.from({ length: 6 }, (_, i) => hardware(`/gpu-amd/${i}`, `GPU ${i}`, []));
    const card = buildLhmStatus(tree(hardware("/amdcpu/0", "CPU", threads), ...gpus), false, ALL);
    expect(card.cpu?.threads).toHaveLength(64);
    expect(card.gpu?.others).toHaveLength(3);
  });

  it("reads the virtual memory and the free memory", () => {
    const card = buildLhmStatus(
      tree(
        hardware("/ram", "Total Memory", [
          sensor("Data", "Memory Used", 10),
          sensor("Data", "Memory Available", 22),
        ]),
        hardware("/vram", "Virtual Memory", [
          sensor("Load", "Memory", 40.4),
          sensor("Data", "Memory Used", 20),
        ]),
      ),
      false,
      ALL,
    );
    expect(card.ram).toMatchObject({ freeGb: 22, totalGb: 32, virtualPercent: 40, virtualUsedGb: 20 });
    // Without the available amount the virtual total stays unknown.
    expect(card.ram?.virtualTotalGb).toBeNull();
  });

  describe("network", () => {
    const idle = { down: 0, up: 0, load: 0, downSpeed: 0, upSpeed: 0 };

    it("takes the adapter that moved the most data and lists the other busy ones", () => {
      const card = buildLhmStatus(
        tree(
          nic("/nic/{1}", "vEthernet (WSL)", idle),
          nic("/nic/{2}", "Wi-Fi", { down: 5, up: 1, load: 3.2, downSpeed: 0, upSpeed: 1024 }),
          nic("/nic/{3}", "Ethernet", {
            down: 120.34,
            up: 8.26,
            load: 12.4,
            downSpeed: 12 * 1024 ** 2,
            upSpeed: 2048,
          }),
        ),
        false,
        ["network"],
      );
      expect(card.network).toEqual({
        name: "Ethernet",
        percent: 12,
        downBps: 12 * 1024 ** 2,
        upBps: 2048,
        downloadedGb: 120.3,
        uploadedGb: 8.3,
        // The idle virtual adapter stays out of the list.
        others: [{ name: "Wi-Fi", percent: 3, downBps: 0, upBps: 1024 }],
      });
      // The other cards stay empty.
      expect(card.cpu).toBeNull();
      expect(card.drives).toEqual([]);
    });

    it("rounds speeds to whole KB/s and keeps at most 3 other adapters", () => {
      const adapters = Array.from({ length: 6 }, (_, i) =>
        nic(`/nic/{${i}}`, `NIC ${i}`, { ...idle, down: i + 1, downSpeed: 1500 }),
      );
      const card = buildLhmStatus(tree(...adapters), false, ["network"]);
      expect(card.network?.name).toBe("NIC 5");
      expect(card.network?.downBps).toBe(1024);
      expect(card.network?.others).toHaveLength(3);
    });

    it("ranks adapters that report only one direction of traffic", () => {
      const card = buildLhmStatus(
        tree(
          hardware("/nic/{1}", "Receive only", [sensor("Data", "Data Downloaded", 9)]),
          hardware("/nic/{2}", "Send only", [sensor("Data", "Data Uploaded", 20)]),
        ),
        false,
        ["network"],
      );
      expect(card.network?.name).toBe("Send only");
      expect(card.network?.others.map((other) => other.name)).toEqual(["Receive only"]);
    });

    it("shows an adapter without sensors with unknown values, and none without an adapter", () => {
      const bare = buildLhmStatus(tree(hardware("/nic/{1}", "Ethernet", [])), false, ["network"]);
      expect(bare.network).toEqual({
        name: "Ethernet",
        percent: null,
        downBps: null,
        upBps: null,
        downloadedGb: null,
        uploadedGb: null,
        others: [],
      });
      expect(buildLhmStatus(tree(), false, ["network"]).network).toBeNull();
      // Not on the screen: left out even when the adapter exists.
      expect(buildLhmStatus(tree(hardware("/nic/{1}", "Ethernet", [])), false, ["cpu"]).network).toBeNull();
    });
  });

  it("produces cards the schema accepts and refuses broken ones", () => {
    const body = buildLhmStatus(tree(), false, ALL);
    expect(
      LhmCardSchema.safeParse({ style: { hue: 132, hue2: 40, theme: "light" }, layout: ALL, body }).success,
    ).toBe(true);
    expect(
      LhmCardSchema.safeParse({ style: { hue: 256, hue2: 40, theme: "dark" }, layout: ALL, body }).success,
    ).toBe(false);
    expect(
      LhmCardSchema.safeParse({ style: { hue: 1, hue2: 40, theme: "dim" }, layout: ALL, body }).success,
    ).toBe(false);
    expect(
      LhmCardSchema.safeParse({
        style: { hue: 1, hue2: 40, theme: "dark" },
        layout: ALL,
        body: { ...body, drives: [{ name: 5 }] },
      }).success,
    ).toBe(false);
  });
});

describe("card layout", () => {
  it("offers every card with a badge label and starts with CPU, GPU and RAM", () => {
    for (const card of LHM_CARD_IDS) expect(t(LHM_CARD_TITLE_KEYS[card])).not.toBe("");
    expect(LHM_DEFAULT_LAYOUT).toEqual(["cpu", "gpu", "ram"]);
    expect(LHM_DEFAULT_LAYOUT.length).toBeLessThanOrEqual(LHM_MAX_CARDS);
    // More cards exist than fit on the screen, so the user chooses.
    expect(LHM_CARD_IDS.length).toBeGreaterThan(LHM_MAX_CARDS);
  });

  it("accepts one to four distinct cards in any order", () => {
    expect(LhmLayoutSchema.parse(["drives", "cpu"])).toEqual(["drives", "cpu"]);
    expect(LhmLayoutSchema.parse(["gpu"])).toEqual(["gpu"]);
    expect(LhmLayoutSchema.parse(["ram", "drives", "gpu", "cpu"])).toEqual(["ram", "drives", "gpu", "cpu"]);
  });

  it("drops duplicates and refuses an empty, an overlong or an unknown list", () => {
    expect(LhmLayoutSchema.parse(["cpu", "cpu", "gpu"])).toEqual(["cpu", "gpu"]);
    expect(LhmLayoutSchema.safeParse([]).success).toBe(false);
    expect(LhmLayoutSchema.safeParse(["cpu", "gpu", "ram", "drives", "cpu"]).success).toBe(false);
    expect(LhmLayoutSchema.safeParse(["cpu", "storage"]).success).toBe(false);
    expect(LhmLayoutSchema.safeParse("cpu").success).toBe(false);
  });
});

/**
 * The CPU card of a CPU node with these sensors.
 * @param sensors the sensors of the node
 * @returns the CPU part of the card
 */
function cpuOf(...sensors: Record<string, unknown>[]): LhmStatusCard["cpu"] {
  return buildLhmStatus(tree(hardware("/amdcpu/0", "CPU", sensors)), false, ALL).cpu;
}

/**
 * The GPU card of a GPU node with these sensors.
 * @param sensors the sensors of the node
 * @returns the GPU part of the card
 */
function gpuOf(...sensors: Record<string, unknown>[]): LhmStatusCard["gpu"] {
  return buildLhmStatus(tree(hardware("/gpu-nvidia/0", "GPU", sensors)), false, ALL).gpu;
}

/**
 * The temperature of a CPU whose only sensor reads this value.
 * @param value the raw reading
 * @returns the temperature on the card
 */
function cpuTempOf(value: number): number | null | undefined {
  return cpuOf(sensor("Temperature", "Core (Tctl/Tdie)", value))?.tempC;
}

/**
 * The power of a CPU whose only sensor reads this value.
 * @param value the raw reading
 * @returns the power on the card
 */
function cpuPowerOf(value: number): number | null | undefined {
  return cpuOf(sensor("Power", "Package", value))?.powerW;
}

/**
 * How many hardware nodes the parser finds when one sits this deep in the tree.
 * @param depth the depth of the hardware node (the root is 0)
 * @returns the number of hardware nodes found
 */
function hardwareCountAtDepth(depth: number): number {
  let node: Record<string, unknown> = { HardwareId: "/deep", Children: [] };
  for (let i = 1; i < depth; i += 1) node = { Children: [node] };
  return parseLhmTree({ Children: [node] })?.hardware.length ?? -1;
}

/**
 * A list of this many hardware nodes.
 * @param count how many nodes
 * @returns the data.json nodes
 */
function wideTree(count: number): Record<string, unknown>[] {
  return Array.from({ length: count }, (_, i) => ({ HardwareId: `/hdd/${i}`, Children: [] }));
}

/**
 * The RAM card of a memory node and a virtual memory node that both carry one data sensor of this name.
 * @param name the name of the sensor
 * @returns the RAM part of the card
 */
function ramOfSensorName(name: string): LhmStatusCard["ram"] {
  return buildLhmStatus(
    tree(
      hardware("/ram", "Memory", [sensor("Data", name, 5)]),
      hardware("/vram", "Virtual Memory", [sensor("Data", name, 5)]),
    ),
    false,
    ALL,
  ).ram;
}

/**
 * The RAM card of an empty memory node and these memory modules.
 * @param dimms the module nodes
 * @returns the RAM part of the card
 */
function ramOfModules(...dimms: unknown[]): LhmStatusCard["ram"] {
  return buildLhmStatus(tree(hardware("/ram", "Memory", []), ...dimms), false, ALL).ram;
}

/**
 * The first drive of an SSD node with these sensors.
 * @param sensors the sensors of the node
 * @returns the drive on the card
 */
function driveOf(...sensors: Record<string, unknown>[]): LhmStatusCard["drives"][number] | undefined {
  return buildLhmStatus(tree(hardware("/nvme/0", "SSD", sensors)), false, ALL).drives[0];
}

/**
 * An entry of the list of other network adapters.
 * @param name the adapter name
 * @returns the adapter with unknown readings
 */
function otherAdapter(name: string): { name: string; percent: null; downBps: null; upBps: null } {
  return { name, percent: null, downBps: null, upBps: null };
}

describe("limits, anchors and sensor names", () => {
  it("fixes the longest host field and holds a host to 253 characters", () => {
    expect(LHM_ADDRESS_MAX_LENGTH).toBe(262);
    expect(splitLhmAddress("a".repeat(253))).not.toBeNull();
    expect(splitLhmAddress("a".repeat(254))).toBeNull();
  });

  it("takes a scheme only at the start of the host field", () => {
    expect(splitLhmAddress("pc.local/http://x")).toEqual({ scheme: "http:", host: "pc.local/http://x" });
  });

  it("reads a number only at the start of the text, with any number of decimals", () => {
    expect(parseSensorValue("abc 5", "Load")).toBeNull();
    expect(parseSensorValue("50.55 °C", "Temperature")).toBe(50.55);
    expect(parseSensorValue([5], "Load")).toBeNull();
    expect(parseSensorValue({}, "Load")).toBeNull();
  });

  it("keeps the first level below the root as the host name", () => {
    const parsed = parseLhmTree({
      Text: "Sensor",
      Children: [{ Text: "PC", Children: [{ Text: "Group" }] }, { Text: "Second PC" }],
    });
    expect(parsed?.hostname).toBe("PC");
  });

  it("walks to the depth limit and the node limit, and not one step further", () => {
    expect(hardwareCountAtDepth(24)).toBe(1);
    expect(hardwareCountAtDepth(25)).toBe(0);
    // The root is the first node, so 49,999 hardware nodes fill the limit of 50,000 exactly.
    expect(parseLhmTree({ Children: wideTree(49_999) })?.hardware.length).toBe(49_999);
    expect(parseLhmTree({ Children: wideTree(50_000) })?.hardware.length).toBe(49_999);
  });

  it("takes hardware only by its id from the start, not from the middle", () => {
    const card = buildLhmStatus(
      tree(
        hardware("/x/amdcpu/0", "CPU", [sensor("Load", "CPU Total", 5)]),
        hardware("/x/gpu-nvidia/0", "GPU", [sensor("Load", "GPU Core", 5)]),
        hardware("/x/nvme/0", "SSD", []),
        hardware("/x/nic/0", "NIC", []),
        hardware("/x/memory/dimm/0", "DIMM", [sensor("Temperature", "Temp", 40)]),
      ),
      false,
      [...ALL, "network"],
    );
    expect(card.cpu).toBeNull();
    expect(card.gpu).toBeNull();
    expect(card.drives).toEqual([]);
    expect(card.network).toBeNull();
    expect(card.ram).toBeNull();
  });

  it("reads the CPU temperature under each of its names, before any other temperature", () => {
    const names = [
      "Core (Tctl/Tdie)",
      "CPU Package",
      "Core (Tctl)",
      "Core (Tdie)",
      "Package",
      "Core Average",
      "CPU Cores",
    ];
    for (const name of names) {
      const cpu = cpuOf(sensor("Temperature", "Some Reading", 99), sensor("Temperature", name, 50));
      expect(cpu?.tempC, name).toBe(50);
    }
  });

  it("skips a named sensor without a value and takes the next name", () => {
    const cpu = cpuOf(
      sensor("Temperature", "Core (Tctl/Tdie)", null),
      sensor("Temperature", "CPU Package", 55),
    );
    expect(cpu?.tempC).toBe(55);
  });

  it("skips thresholds and helper values when it looks for any temperature", () => {
    const ssd = buildLhmStatus(
      tree(
        hardware("/nvme/0", "SSD", [
          sensor("Temperature", "Sensor A", null),
          sensor("Temperature", "Warning Temperature", 70),
          sensor("Temperature", "Sensor B", 41),
        ]),
      ),
      false,
      ALL,
    );
    expect(ssd.drives[0]?.tempC).toBe(41);
  });

  it("reads the clock, the power and the load of the CPU under each of their names", () => {
    for (const name of ["Cores (Average)", "CPU Cores (Average)"]) {
      expect(cpuOf(sensor("Clock", name, 4000))?.clockMhz, name).toBe(4000);
    }
    for (const name of ["Package", "CPU Package"]) {
      expect(cpuOf(sensor("Power", name, 65))?.powerW, name).toBe(65);
    }
    expect(cpuOf(sensor("Load", "CPU Total", 42))?.percent).toBe(42);
  });

  it("counts only the core clocks, also with two-digit numbers", () => {
    const cpu = cpuOf(
      sensor("Clock", "Core #1", 4000),
      sensor("Clock", "CPU Core #10", 4200),
      sensor("Clock", "Core #11", 4400),
      sensor("Clock", "Bonus Core #1", 9000),
      sensor("Clock", "Core #1 Boost", 9000),
    );
    expect(cpu?.cores).toBe(3);
    expect(cpu?.clockMaxMhz).toBe(4400);
  });

  it("counts only the thread loads, also with two-digit numbers", () => {
    const cpu = cpuOf(
      sensor("Load", "CPU Core #1", 10),
      sensor("Load", "CPU Core #2 Thread #1", 20),
      sensor("Load", "CPU Core #3 Thread #10", 30),
      sensor("Load", "Bad CPU Core #4", 99),
      sensor("Load", "CPU Core #5 Extra", 98),
      sensor("Load", "CPU Core #6 Thread #1 x", 97),
    );
    expect(cpu?.threads).toEqual([10, 20, 30]);
  });

  it("keeps the temperature at -100 to 300 °C and the amounts from 0 to a billion", () => {
    expect(cpuTempOf(300)).toBe(300);
    expect(cpuTempOf(301)).toBeNull();
    expect(cpuTempOf(-100)).toBe(-100);
    expect(cpuTempOf(-101)).toBeNull();
    expect(cpuPowerOf(0)).toBe(0);
    expect(cpuPowerOf(1e9)).toBe(1e9);
    expect(cpuPowerOf(1e9 + 1)).toBeNull();
  });

  it("reads the GPU under each of its sensor names, before any other temperature", () => {
    for (const name of ["GPU Core", "D3D 3D"])
      expect(gpuOf(sensor("Load", name, 42))?.percent, name).toBe(42);
    for (const name of ["GPU Core", "GPU Hot Spot"]) {
      const gpu = gpuOf(sensor("Temperature", "Other", 70), sensor("Temperature", name, 60));
      expect(gpu?.tempC, name).toBe(60);
    }
    for (const name of ["GPU Package", "GPU Power", "GPU Core"]) {
      expect(gpuOf(sensor("Power", name, 120))?.powerW, name).toBe(120);
    }
    expect(gpuOf(sensor("Clock", "GPU Core", 1800))?.clockMhz).toBe(1800);
    expect(gpuOf(sensor("Clock", "GPU Memory", 9000))?.memClockMhz).toBe(9000);
    for (const name of ["GPU Memory Total", "D3D Dedicated Memory Total"]) {
      expect(gpuOf(sensor("SmallData", name, 8192))?.memTotalMb, name).toBe(8192);
    }
    for (const name of ["GPU Memory Used", "D3D Dedicated Memory Used"]) {
      expect(gpuOf(sensor("SmallData", name, 2048))?.memUsedMb, name).toBe(2048);
    }
  });

  it("keeps the first of two GPUs with the same amount of video memory as the main one", () => {
    const memory = [sensor("SmallData", "GPU Memory Total", 8192)];
    const gpu = buildLhmStatus(
      tree(
        hardware("/gpu-nvidia/0", "GPU One", memory),
        hardware("/gpu-nvidia/1", "GPU Two", [sensor("SmallData", "GPU Memory Total", 8192)]),
      ),
      false,
      ALL,
    ).gpu;
    expect(gpu?.name).toBe("GPU One");
    expect(gpu?.others.map((other) => other.name)).toEqual(["GPU Two"]);
  });

  it("reads the readings of the other GPUs under the same names as the main one", () => {
    const gpu = buildLhmStatus(
      tree(
        hardware("/gpu-nvidia/0", "GPU One", [sensor("SmallData", "GPU Memory Total", 16384)]),
        hardware("/gpu-nvidia/1", "GPU Two", [
          sensor("SmallData", "GPU Memory Total", 8192),
          sensor("Temperature", "Other", 70),
          sensor("Temperature", "GPU Core", 60),
          sensor("Load", "GPU Core", 33),
        ]),
      ),
      false,
      ALL,
    ).gpu;
    expect(gpu?.others).toEqual([{ name: "GPU Two", percent: 33, tempC: 60 }]);
  });

  it("takes the next name when the first one has no value", () => {
    expect(
      cpuOf(sensor("Clock", "Cores (Average)", null), sensor("Clock", "CPU Cores (Average)", 4000))?.clockMhz,
    ).toBe(4000);
  });

  it("reads the other GPUs under all names of their load and temperature", () => {
    const total = (mb: number) => sensor("SmallData", "GPU Memory Total", mb);
    const others = (...sensors: Record<string, unknown>[]) =>
      buildLhmStatus(
        tree(
          hardware("/gpu-nvidia/0", "Main", [total(16384)]),
          hardware("/gpu-nvidia/1", "Second", [total(8192), ...sensors]),
        ),
        false,
        ALL,
      ).gpu?.others[0];
    expect(others(sensor("Load", "D3D 3D", 21))?.percent).toBe(21);
    expect(others(sensor("Temperature", "Other", 70), sensor("Temperature", "GPU Hot Spot", 64))?.tempC).toBe(
      64,
    );
  });

  it("leaves a memory total unknown when only one of its two parts is there", () => {
    expect(ramOfSensorName("Memory Available")).toMatchObject({
      usedGb: null,
      totalGb: null,
      freeGb: 5,
      virtualTotalGb: null,
    });
    expect(ramOfSensorName("Memory Used")).toMatchObject({ usedGb: 5, totalGb: null, virtualTotalGb: null });
  });

  it("ignores a memory module without a reading next to one with a reading", () => {
    const ram = buildLhmStatus(
      tree(
        hardware("/ram", "Memory", []),
        hardware("/memory/dimm/0", "A", [sensor("Temperature", "Temp", 50)]),
        hardware("/memory/dimm/1", "B", []),
      ),
      false,
      ALL,
    ).ram;
    expect(ram?.tempC).toBe(50);
  });

  it("shortens a GPU name only at its start and keeps a name that would be left empty", () => {
    expect(shortGpuName("NVIDIA")).toBe("NVIDIA");
    expect(shortGpuName("Intel(R) Graphics")).toBe("Intel Graphics");
    expect(shortGpuName("Intel(R) UHD Graphics")).toBe("UHD Graphics");
    expect(shortGpuName("AMD Graphics Pro")).toBe("Graphics Pro");
    expect(shortGpuName("RTX    4080")).toBe("RTX 4080");
    expect(shortGpuName("Foo NVIDIA Bar")).toBe("Foo NVIDIA Bar");
  });

  it("returns a name that is only a brand without the space a removed trademark mark leaves", () => {
    expect(shortGpuName("NVIDIA (R)")).toBe("NVIDIA");
    expect(shortGpuName("  (TM) AMD")).toBe("AMD");
  });

  it("reads the memory under each of its names and leaves a total unknown without both parts", () => {
    for (const [used, available] of [
      ["Memory Used", "Memory Available"],
      ["Used Memory", "Available Memory"],
    ] as const) {
      const ram = buildLhmStatus(
        tree(
          hardware("/ram", "Memory", [
            sensor("Data", used, 12.3),
            sensor("Data", available, 3.7),
            sensor("Load", "Memory", 77),
          ]),
          hardware("/vram", "Virtual Memory", [sensor("Data", used, 20), sensor("Data", available, 10)]),
        ),
        false,
        ALL,
      ).ram;
      expect(ram).toMatchObject({
        percent: 77,
        usedGb: 12.3,
        freeGb: 3.7,
        totalGb: 16,
        virtualUsedGb: 20,
        virtualTotalGb: 30,
      });
    }
    const onlyUsed = buildLhmStatus(
      tree(
        hardware("/ram", "Memory", [sensor("Data", "Memory Used", 10)]),
        hardware("/vram", "Virtual Memory", [sensor("Data", "Memory Used", 10)]),
      ),
      false,
      ALL,
    ).ram;
    expect(onlyUsed).toMatchObject({ usedGb: 10, totalGb: null, virtualUsedGb: 10, virtualTotalGb: null });
  });

  it("takes the warmest memory module and none for a module without a reading", () => {
    expect(
      ramOfModules(
        hardware("/memory/dimm/0", "A", [sensor("Temperature", "Temp", 40)]),
        hardware("/memory/dimm/1", "B", [sensor("Temperature", "Temp", 50)]),
      )?.tempC,
    ).toBe(50);
    expect(ramOfModules(hardware("/memory/dimm/0", "A", []))?.tempC).toBeNull();
  });

  it("works out the used space of a drive only from both the total and the free space", () => {
    expect(driveOf(sensor("Data", "Total Space", 500), sensor("Data", "Free Space", 200))).toMatchObject({
      usedGb: 300,
      totalGb: 500,
    });
    expect(driveOf(sensor("Data", "Total Space", 500))).toMatchObject({ usedGb: null, totalGb: 500 });
    expect(driveOf(sensor("Data", "Free Space", 200))).toMatchObject({ usedGb: null, totalGb: null });
    expect(driveOf(sensor("Load", "Used Space", 60))?.percent).toBe(60);
    for (const name of ["Composite Temperature", "Temperature"]) {
      expect(driveOf(sensor("Temperature", "Sensor", 70), sensor("Temperature", name, 45))?.tempC, name).toBe(
        45,
      );
    }
  });

  it("builds the network card from the network adapters only", () => {
    const card = buildLhmStatus(
      tree(hardware("/amdcpu/0", "CPU", []), hardware("/nic/0", "Ethernet", [])),
      false,
      ["network"],
    );
    expect(card.network?.name).toBe("Ethernet");
  });

  it("refuses card parts with missing fields, and more than three other adapters", () => {
    for (const schema of [
      LhmOtherGpuSchema,
      LhmGpuSchema,
      LhmRamSchema,
      LhmOtherAdapterSchema,
      LhmNetworkSchema,
    ]) {
      expect(schema.safeParse({}).success).toBe(false);
    }
    const network = {
      name: "Ethernet",
      percent: null,
      downBps: null,
      upBps: null,
      downloadedGb: null,
      uploadedGb: null,
    };
    const others = Array.from({ length: MAX_OTHER_ADAPTERS }, (_, i) => otherAdapter(`n${i}`));
    expect(LhmNetworkSchema.safeParse({ ...network, others }).success).toBe(true);
    expect(
      LhmNetworkSchema.safeParse({ ...network, others: [...others, otherAdapter("one more")] }).success,
    ).toBe(false);
  });
});

describe("the extras of a GPU card", () => {
  it("reads hot spot and video memory temperature of the real sample, and no FPS without a fullscreen app", () => {
    const parsed = parseLhmTree(sample);
    if (!parsed) throw new Error("sample is not a tree");
    const solo = buildLhmStatus(parsed, false, ["gpu"]);
    expect(solo.gpu).toMatchObject({ tempC: 60, hotSpotC: 68, memTempC: 80, fps: null });
    expect(solo.history).toEqual({ cpu: null, gpu: null, ram: null, network: null });
    // Also read beside other cards: the page decides whether the card has the room to show them.
    expect(buildLhmStatus(parsed, false, ["gpu", "cpu"]).gpu).toEqual(solo.gpu);
  });

  it("accepts a frame rate from 0 to 10,000 in the card and refuses anything outside", () => {
    const gpu = buildLhmStatus(
      tree(hardware("/gpu-nvidia/0", "GPU", [sensor("Factor", "Fullscreen FPS", 60)])),
      false,
      ["gpu"],
    ).gpu;
    if (!gpu) throw new Error("no GPU card");
    const withFps = (fps: number | null) => LhmGpuSchema.safeParse({ ...gpu, fps }).success;
    for (const fps of [null, 0, 60, 10_000]) expect(withFps(fps), String(fps)).toBe(true);
    for (const fps of [-1, 10_001, 1.5]) expect(withFps(fps), String(fps)).toBe(false);
  });

  it("reads the frame rate of a fullscreen app, rounded and bounded", () => {
    const gpuWith = (fps: unknown) =>
      buildLhmStatus(
        tree(hardware("/gpu-nvidia/0", "NVIDIA GeForce RTX 4080", [sensor("Factor", "Fullscreen FPS", fps)])),
        false,
        ["gpu"],
      ).gpu?.fps;
    expect(gpuWith(143.6)).toBe(144);
    expect(gpuWith(0)).toBe(0);
    expect(gpuWith("-1,000")).toBeNull();
    expect(gpuWith(1e6)).toBe(10_000);
    expect(
      buildLhmStatus(
        tree(hardware("/gpu-nvidia/0", "GPU", [sensor("Factor", "Fullscreen FPS", 60)])),
        false,
        ["gpu", "ram"],
      ).gpu?.fps,
    ).toBe(60);
  });

  it("leaves out the hot spot when it is the temperature of the header already", () => {
    const gpu = buildLhmStatus(
      tree(hardware("/gpu-nvidia/0", "GPU", [sensor("Temperature", "GPU Hot Spot", 70)])),
      false,
      ["gpu"],
    ).gpu;
    expect(gpu).toMatchObject({ tempC: 70, hotSpotC: null, memTempC: null });
  });
});

/**
 * An empty status card with a history.
 * @param history the history field
 * @returns the card
 */
function bodyWithHistory(history: unknown): Record<string, unknown> {
  return {
    kind: "status",
    stale: false,
    cpu: null,
    gpu: null,
    ram: null,
    drives: [],
    network: null,
    history,
    rings: { cpu: null, gpu: null, ram: null },
  };
}

/**
 * Known and unknown points, alternating.
 * @param length how many
 * @returns the points
 */
function historyPoints(length: number): (number | null)[] {
  return Array.from({ length }, (_, index) => (index % 2 === 0 ? 50 : null));
}

/**
 * A history of known and unknown points.
 * @param length how many points of each series
 * @returns the history
 */
function points(length: number): { load: (number | null)[]; temp: (number | null)[] } {
  return { load: historyPoints(length), temp: historyPoints(length) };
}

/**
 * The history field of a card with the given history of the CPU card (and none of the other cards).
 * @param cpu the history of the CPU card
 * @returns the field
 */
function cpuHistory(cpu: unknown): unknown {
  return { cpu, gpu: null, ram: null, network: null };
}

/**
 * The history field of a card with the given history of the network card (and none of the other cards).
 * @param network the history of the network card
 * @returns the field
 */
function networkHistory(network: unknown): unknown {
  return { cpu: null, gpu: null, ram: null, network };
}

/**
 * Known and unknown speeds, alternating.
 * @param length how many points of each line
 * @returns the history of the network card
 */
function speeds(length: number): { down: (number | null)[]; up: (number | null)[] } {
  const known = Array.from({ length }, (_, index) => (index % 2 === 0 ? 125_000_000 : null));
  return { down: known, up: known.toReversed() };
}

describe("LhmStatusCardSchema history", () => {
  it("accepts a history or none for each of the four cards", () => {
    expect(
      LhmStatusCardSchema.safeParse(bodyWithHistory({ cpu: null, gpu: null, ram: null, network: null }))
        .success,
    ).toBe(true);
    expect(
      LhmStatusCardSchema.safeParse(
        bodyWithHistory({
          cpu: points(LHM_HISTORY_POINTS),
          gpu: points(LHM_HISTORY_POINTS),
          ram: points(LHM_HISTORY_POINTS),
          network: speeds(LHM_HISTORY_POINTS),
        }),
      ).success,
    ).toBe(true);
    expect(LhmStatusCardSchema.safeParse(bodyWithHistory(cpuHistory(points(3)))).success).toBe(true);
    expect(LhmStatusCardSchema.safeParse(bodyWithHistory(networkHistory(speeds(3)))).success).toBe(true);
  });

  it("rejects wrong points of the network card, and a missing RAM or network history", () => {
    const tooMany = speeds(LHM_HISTORY_POINTS + 1);
    for (const network of [
      tooMany,
      { down: [-1], up: [] },
      { down: [], up: [2e9] },
      { down: [], up: ["fast"] },
      { down: [] },
      [],
    ]) {
      expect(LhmStatusCardSchema.safeParse(bodyWithHistory(networkHistory(network))).success).toBe(false);
    }
    expect(LhmStatusCardSchema.safeParse(bodyWithHistory({ cpu: null, gpu: null, ram: null })).success).toBe(
      false,
    );
    expect(
      LhmStatusCardSchema.safeParse(bodyWithHistory({ cpu: null, gpu: null, network: null })).success,
    ).toBe(false);
  });

  it("rejects too many or wrong points and a missing history", () => {
    expect(
      LhmStatusCardSchema.safeParse(
        bodyWithHistory(cpuHistory({ load: historyPoints(LHM_HISTORY_POINTS + 1), temp: [] })),
      ).success,
    ).toBe(false);
    expect(
      LhmStatusCardSchema.safeParse(bodyWithHistory(cpuHistory({ load: [101], temp: [] }))).success,
    ).toBe(false);
    expect(
      LhmStatusCardSchema.safeParse(bodyWithHistory(cpuHistory({ load: [], temp: [12.5] }))).success,
    ).toBe(false);
    expect(LhmStatusCardSchema.safeParse(bodyWithHistory(null)).success).toBe(false);
    expect(LhmStatusCardSchema.safeParse(bodyWithHistory({ cpu: null })).success).toBe(false);
    expect(LhmStatusCardSchema.safeParse(bodyWithHistory(undefined)).success).toBe(false);
  });
});

describe("the values of the round view", () => {
  it("are there whatever cards are chosen", () => {
    const parsed = parseLhmTree(sample);
    if (!parsed) throw new Error("fixture");
    const all = buildLhmStatus(parsed, false, ["cpu", "gpu", "ram"]);
    const none = buildLhmStatus(parsed, false, ["drives"]);
    expect(none.cpu).toBeNull();
    expect(none.rings).toEqual(all.rings);
    expect(all.rings.cpu).toEqual({ percent: all.cpu?.percent, tempC: all.cpu?.tempC });
    expect(all.rings.gpu).not.toBeNull();
    expect(all.rings.ram).not.toBeNull();
  });

  it("are null without the hardware", () => {
    const parsed = parseLhmTree({ Children: [] });
    if (!parsed) throw new Error("tree");
    expect(buildLhmStatus(parsed, false, ["cpu"]).rings).toEqual({ cpu: null, gpu: null, ram: null });
  });
});

describe("values without their sensors", () => {
  it("has no used drive space without the total", () => {
    expect(driveOf(sensor("Data", "Free Space", 0))?.usedGb).toBeNull();
  });

  it("takes the temperature of the memory ring from the modules only", () => {
    const parsed = tree(
      hardware("/amdcpu/0", "CPU", [sensor("Temperature", "CPU Package", 90)]),
      hardware("/memory/dimm/0", "DIMM", [sensor("Temperature", "DIMM #0", 40)]),
    );
    expect(buildLhmStatus(parsed, false, ["drives"]).rings.ram?.tempC).toBe(40);
  });
});

describe("what crosses to the page", () => {
  it("keeps the values of the rings", () => {
    const card = buildLhmStatus(tree(hardware("/amdcpu/0", "CPU", [])), false, ALL);
    const rings = { cpu: { percent: 1, tempC: 2 }, gpu: null, ram: { percent: null, tempC: 3 } };
    expect(LhmStatusCardSchema.parse({ ...card, rings }).rings).toEqual(rings);
  });

  it("refuses a login state without its two answers", () => {
    expect(LhmStatusSchema.safeParse({}).success).toBe(false);
  });

  it("has a badge label for every card", () => {
    expect(Object.keys(LHM_CARD_TITLE_KEYS)).toEqual([...LHM_CARD_IDS]);
  });
});
