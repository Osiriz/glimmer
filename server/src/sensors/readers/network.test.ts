import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fakeSysfs } from "./fakeSysfs";
import { createMountedNetworkReader, createNetworkReader, parseNetDev } from "./network";

/**
 * `/proc/net/dev` of a host with loopback, a wired adapter, Wi-Fi and a bridge (made-up counters).
 * @param rx the received bytes of the wired adapter
 * @param tx the sent bytes of the wired adapter
 * @returns the file's content
 */
function netDev(rx: number, tx: number): string {
  return [
    "Inter-|   Receive                                                |  Transmit",
    " face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed",
    "    lo: 5000 50 0 0 0 0 0 0 5000 50 0 0 0 0 0 0",
    `enp1s0: ${rx} 900 0 0 0 0 0 10 ${tx} 800 0 0 0 0 0 0`,
    " wlp2s0: 1000 10 0 0 0 0 0 0 2000 20 0 0 0 0 0 0",
    "docker0: 70000 100 0 0 0 0 0 0 80000 120 0 0 0 0 0 0",
  ].join("\n");
}

const SYS = fakeSysfs({
  "/sys/class/net/enp1s0/device/vendor": "0x8086",
  "/sys/class/net/enp1s0/speed": "2500",
  "/sys/class/net/wlp2s0/device/vendor": "0x8086",
  "/sys/class/net/wlp2s0/speed": "-1",
  "/sys/class/net/lo/mtu": "65536",
  "/sys/class/net/docker0/mtu": "1500",
});

describe("parseNetDev", () => {
  it("reads the received and sent bytes by adapter, skipping the two header lines", () => {
    const counters = parseNetDev(netDev(123, 456));
    expect([...counters.keys()]).toEqual(["lo", "enp1s0", "wlp2s0", "docker0"]);
    expect(counters.get("enp1s0")).toEqual({ rx: 123, tx: 456 });
    expect(counters.get("wlp2s0")).toEqual({ rx: 1000, tx: 2000 });
  });

  it("skips malformed lines and takes the first of a name that appears twice", () => {
    const counters = parseNetDev(
      [
        "eth0: 1 0 0 0 0 0 0 0",
        "eth1: a 0 0 0 0 0 0 0 5 0",
        "eth2: 1 0 0 0 0 0 0 0 -2 0",
        "eth3: 1 0 0 0 0 0 0 0 3 0",
        "eth3: 9 0 0 0 0 0 0 0 9 0",
        "no name here",
      ].join("\n"),
    );
    expect([...counters.keys()]).toEqual(["eth3"]);
    expect(counters.get("eth3")).toEqual({ rx: 1, tx: 3 });
  });

  it("reads a name that touches its first counter, and skips what is no adapter line or no whole number", () => {
    const counters = parseNetDev(
      [
        "enp1s0f0np0:1 0 0 0 0 0 0 0 3 0",
        "a b: 1 0 0 0 0 0 0 0 2 0",
        "eth5: x1 0 0 0 0 0 0 0 2 0",
        "eth6: 1x 0 0 0 0 0 0 0 2 0",
        "eth7: 1 0 0 0 0 0 0 0 2x 0",
        `eth8: ${"1".repeat(21)} 0 0 0 0 0 0 0 2 0`,
      ].join("\n"),
    );
    expect([...counters]).toEqual([["enp1s0f0np0", { rx: 1, tx: 3 }]]);
  });

  it("reads at most 64 adapters", () => {
    const lines = Array.from({ length: 70 }, (_, n) => `v${n}: 1 0 0 0 0 0 0 0 2 0`);
    expect(parseNetDev(lines.join("\n")).size).toBe(64);
  });
});

describe("createNetworkReader", () => {
  it("reports only physical adapters, with totals but no rates on the first reading", () => {
    let ms = 0;
    const read = createNetworkReader(SYS, () => ms);
    const first = read(netDev(1_000_000, 500_000));
    expect(first.map((adapter) => adapter.name)).toEqual(["enp1s0", "wlp2s0"]);
    expect(first[0]).toEqual({
      name: "enp1s0",
      rxBytes: 1_000_000,
      txBytes: 500_000,
      downBps: null,
      upBps: null,
      speedMbps: 2500,
    });
    // Wi-Fi reports -1 while it has no link speed
    expect(first[1]?.speedMbps).toBeNull();
    ms = 2000;
    expect(read(netDev(3_000_000, 700_000))[0]).toMatchObject({ downBps: 1_000_000, upBps: 100_000 });
  });

  it("has no rate after a counter reset or for a new adapter, and none when the clock did not move", () => {
    let ms = 0;
    const read = createNetworkReader(SYS, () => ms);
    read(netDev(5_000_000, 5_000_000));
    ms = 1000;
    expect(read(netDev(100, 100))[0]).toMatchObject({ downBps: null, upBps: null });
    expect(read(netDev(300, 300))[0]).toMatchObject({ downBps: null, upBps: null });
    ms = 2000;
    expect(read(netDev(1300, 2300))[0]).toMatchObject({ downBps: 1000, upBps: 2000 });
    const fresh = createNetworkReader(SYS, () => 0);
    fresh(netDev(1, 1));
    expect(fresh(netDev(2, 2))[0]).toMatchObject({ downBps: null });
  });

  it("reports a rate of zero for counters that did not change", () => {
    let ms = 0;
    const read = createNetworkReader(SYS, () => ms);
    read(netDev(500, 700));
    ms = 1000;
    expect(read(netDev(500, 700))[0]).toMatchObject({ downBps: 0, upBps: 0 });
  });

  it("knows no link speed above seven digits or written as anything but plain digits", () => {
    for (const speed of ["12345678", "1e3", "0x10"]) {
      const sys = fakeSysfs({ "/sys/class/net/a0/device/x": "", "/sys/class/net/a0/speed": speed });
      expect(createNetworkReader(sys, () => 0)("a0: 1 0 0 0 0 0 0 0 1 0")[0]?.speedMbps).toBeNull();
    }
  });

  it("gives nothing for an unreadable file but keeps the previous reading for the next rate", () => {
    let ms = 0;
    const read = createNetworkReader(SYS, () => ms);
    read(netDev(0, 0));
    ms = 1000;
    expect(read(null)).toEqual([]);
    ms = 2000;
    expect(read(netDev(2000, 4000))[0]).toMatchObject({ downBps: 1000, upBps: 2000 });
  });

  it("knows no link speed for a missing, zero or malformed value", () => {
    const sys = fakeSysfs({
      "/sys/class/net/a0/device/x": "",
      "/sys/class/net/a1/device/x": "",
      "/sys/class/net/a1/speed": "0",
      "/sys/class/net/a2/device/x": "",
      "/sys/class/net/a2/speed": "fast",
    });
    const text = ["a0", "a1", "a2"].map((name) => `${name}: 1 0 0 0 0 0 0 0 1 0`).join("\n");
    expect(createNetworkReader(sys, () => 0)(text).map((adapter) => adapter.speedMbps)).toEqual([
      null,
      null,
      null,
    ]);
  });
});

/**
 * The files of an adapter folder of the host (`/sys/class/net/<name>`) mounted under /hostnet.
 * @param name the folder name under /hostnet
 * @param rx the received bytes
 * @param tx the sent bytes
 * @param speed the content of `speed`, null for none
 * @returns the files by path
 */
function mounted(name: string, rx: string, tx: string, speed: string | null): Record<string, string | null> {
  return {
    [`/hostnet/${name}/statistics/rx_bytes`]: rx,
    [`/hostnet/${name}/statistics/tx_bytes`]: tx,
    [`/hostnet/${name}/speed`]: speed,
  };
}

/**
 * A fake sysfs whose files can change between two readings.
 * @param files the first files
 * @returns the reader and a function that replaces the files
 */
function liveSysfs(files: Record<string, string | null>): {
  sys: ReturnType<typeof fakeSysfs>;
  set: (next: Record<string, string | null>) => void;
} {
  let current = fakeSysfs(files);
  return {
    sys: { ...current, readText: (file) => current.readText(file), list: (folder) => current.list(folder) },
    set: (next) => {
      current = fakeSysfs(next);
    },
  };
}

describe("createMountedNetworkReader", () => {
  it("reads the adapters under /hostnet sorted by name, with totals but no rates on the first reading", () => {
    const files = {
      ...mounted("eth1", "50", "60", "-1"),
      ...mounted("eth0", "1000000", "500000", "2500"),
    };
    const first = createMountedNetworkReader(fakeSysfs(files), () => 0)();
    expect(first.map((adapter) => adapter.name)).toEqual(["eth0", "eth1"]);
    expect(first[0]).toEqual({
      name: "eth0",
      rxBytes: 1_000_000,
      txBytes: 500_000,
      downBps: null,
      upBps: null,
      speedMbps: 2500,
    });
    expect(first[1]?.speedMbps).toBeNull();
  });

  it("measures the rates between two readings", () => {
    let ms = 0;
    const live = liveSysfs(mounted("eth0", "1000000", "500000", "1000"));
    const read = createMountedNetworkReader(live.sys, () => ms);
    read();
    ms = 2000;
    live.set(mounted("eth0", "3000000", "700000", "1000"));
    expect(read()[0]).toMatchObject({ downBps: 1_000_000, upBps: 100_000 });
  });

  it("has no rate for an adapter that was not there before, nor after a counter reset", () => {
    let ms = 0;
    const live = liveSysfs(mounted("eth0", "5000", "5000", null));
    const read = createMountedNetworkReader(live.sys, () => ms);
    read();
    ms = 1000;
    live.set({ ...mounted("eth0", "100", "100", null), ...mounted("eth1", "10", "10", null) });
    expect(read().map((adapter) => adapter.downBps)).toEqual([null, null]);
    ms = 2000;
    live.set({ ...mounted("eth0", "200", "300", null), ...mounted("eth1", "110", "210", null) });
    expect(read().map((adapter) => [adapter.downBps, adapter.upBps])).toEqual([
      [100, 200],
      [100, 200],
    ]);
  });

  it("leaves out folders that are no adapter mount and names that are no adapter names", () => {
    const files = {
      ...mounted("eth0", "1", "2", null),
      "/hostnet/plain/.keep": "",
      ...mounted("half", "1", "x", null),
      "/hostnet/only-rx/statistics/rx_bytes": "1",
      ...mounted("a name that is far too long", "1", "2", null),
      ...mounted("with space", "1", "2", null),
    };
    expect(createMountedNetworkReader(fakeSysfs(files), () => 0)().map((adapter) => adapter.name)).toEqual([
      "eth0",
    ]);
  });

  it("reports a rate of zero for mounted counters that did not change", () => {
    let ms = 0;
    const read = createMountedNetworkReader(fakeSysfs(mounted("eth0", "10", "20", null)), () => ms);
    read();
    ms = 1000;
    expect(read()[0]).toMatchObject({ downBps: 0, upBps: 0 });
  });

  it("leaves out an adapter whose received counter is no number, whatever its sent counter says", () => {
    const files = { ...mounted("eth0", "1", "2", null), ...mounted("bad", "x", "2", null) };
    expect(createMountedNetworkReader(fakeSysfs(files), () => 0)().map((adapter) => adapter.name)).toEqual([
      "eth0",
    ]);
  });

  it("gives nothing without a mount and reads at most 64 adapters", () => {
    expect(createMountedNetworkReader(fakeSysfs({}), () => 0)()).toEqual([]);
    const files: Record<string, string | null> = {};
    for (let n = 0; n < 70; n++) Object.assign(files, mounted(`v${n}`, "1", "2", null));
    expect(createMountedNetworkReader(fakeSysfs(files), () => 0)()).toHaveLength(64);
  });
});

describe("a real kernel (Linux 6.18 in WSL2, names and sizes replaced)", () => {
  it("reads the counters of every adapter, loopback included, with names of any length up to 15", () => {
    const text = readFileSync(new URL("./fixtures/real-proc-net-dev.txt", import.meta.url), "utf8");
    const counters = parseNetDev(text);
    expect([...counters.keys()]).toEqual(["lo", "eth0", "eth1", "loopback0", "eth2"]);
    expect(counters.get("eth1")?.rx).toBeGreaterThan(0);
  });
});
