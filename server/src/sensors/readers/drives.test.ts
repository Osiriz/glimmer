import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fakeSysfs } from "./fakeSysfs";
import { parseMountDevices, readDrives } from "./drives";
import type { StatfsLike } from "./drives";

const GB = 1024 ** 3;

/** A mountinfo in the layout of Linux 6.x: two drives under /hostfs, a NAS share (major 0) and the container's own mounts. */
const MOUNTINFO = [
  "2210 2200 0:98 / / rw,relatime - overlay overlay rw,lowerdir=/x",
  "2215 2210 259:2 / /hostfs/Data rw,relatime - ext4 /dev/nvme0n1p2 rw",
  "2216 2210 8:17 / /hostfs/Backup\\040Disk rw,relatime - xfs /dev/sdb1 rw",
  "2217 2210 0:55 / /hostfs/nas rw,relatime - nfs4 server:/share rw",
  "2218 2210 0:99 / /dev rw,nosuid - tmpfs tmpfs rw",
].join("\n");

/**
 * The sysfs of a host with an NVMe drive and a SATA disk.
 * @returns the fake sysfs
 */
function sysWithDrives() {
  return fakeSysfs(
    {
      "/hostfs/Data/.keep": "",
      "/hostfs/Backup Disk/.keep": "",
      "/hostfs/nas/.keep": "",
      "/hostfs/not a mount/.keep": "",
    },
    {
      "/sys/dev/block/0:55": "/sys/devices/virtual/bdi/0:55",
      "/sys/dev/block/259:2":
        "/sys/devices/pci0000:00/0000:00:1d.0/0000:01:00.0/nvme/nvme0/nvme0n1/nvme0n1p2",
      "/sys/dev/block/8:17":
        "/sys/devices/pci0000:00/0000:00:17.0/ata2/host1/target1:0:0/1:0:0:0/block/sdb/sdb1",
    },
  );
}

/**
 * statfs of the fixture: 100 GB with 25 GB free, and 1 TB with 900 GB free.
 * @param path the path
 * @returns the sizes
 */
function statfs(path: string): StatfsLike | null {
  if (path === "/hostfs/Data") return { bsize: 4096, blocks: (100 * GB) / 4096, bavail: (25 * GB) / 4096 };
  if (path === "/hostfs/Backup Disk")
    return { bsize: 4096, blocks: (1024 * GB) / 4096, bavail: (900 * GB) / 4096 };
  if (path === "/hostfs/nas") return { bsize: 1024, blocks: (500 * GB) / 1024, bavail: (100 * GB) / 1024 };
  return null;
}

describe("parseMountDevices", () => {
  it("maps mount points to device numbers and undoes the octal escapes of the path", () => {
    const devices = parseMountDevices(MOUNTINFO);
    expect(devices.get("/hostfs/Data")).toBe("259:2");
    expect(devices.get("/hostfs/Backup Disk")).toBe("8:17");
    expect(devices.get("/")).toBe("0:98");
  });

  it("lets the last mount on a path win, and skips short and malformed lines", () => {
    const devices = parseMountDevices(
      "1 0 8:1 / /a rw - ext4 x rw\n2 0 8:2 / /a rw - ext4 y rw\nshort\n3 0 x:y / /b - -",
    );
    expect(devices.get("/a")).toBe("8:2");
    expect(devices.has("/b")).toBe(false);
    expect(parseMountDevices(null).size).toBe(0);
  });

  it("skips a line that ends before the mount point, and takes only whole device numbers", () => {
    const devices = parseMountDevices(
      ["4 0 8:1", "5 0 x8:1 / /c rw", "6 0 8:1x / /d rw", "7 0 8:1 / /e rw", " \t8 0 8:2 / /f rw"].join("\n"),
    );
    expect([...devices]).toEqual([
      ["/e", "8:1"],
      ["/f", "8:2"],
    ]);
  });
});

describe("readDrives", () => {
  it("reads size, free space and the block device of every mount under /hostfs, sorted by name", () => {
    const drives = readDrives({ sys: sysWithDrives(), statfs }, MOUNTINFO);
    expect(drives.map((drive) => drive.name)).toEqual(["Backup Disk", "Data", "nas"]);
    const data = drives[1]!;
    expect(data.totalGb).toBeCloseTo(100, 6);
    expect(data.freeGb).toBeCloseTo(25, 6);
    expect(data.usedPercent).toBeCloseTo(75, 6);
    expect(data.device).toContain("nvme0n1p2");
    expect(drives[0]!.usedPercent).toBeCloseTo((100 * 124) / 1024, 6);
  });

  it("has no block device for a file system without one (major 0), like a NAS share", () => {
    const nas = readDrives({ sys: sysWithDrives(), statfs }, MOUNTINFO).find((drive) => drive.name === "nas");
    expect(nas).toMatchObject({ device: null });
    expect(nas?.totalGb).toBeCloseTo(500, 6);
  });

  it("leaves out folders that are no mount, names that are not plain, and mounts without a size", () => {
    const sys = fakeSysfs({
      "/hostfs/plain/.keep": "",
      "/hostfs/mounted/.keep": "",
      "/hostfs/<script>/.keep": "",
      "/hostfs/broken/.keep": "",
      "/hostfs/empty/.keep": "",
    });
    const mountinfo = [
      "1 0 8:1 / /hostfs/mounted rw - ext4 a rw",
      "2 0 8:2 / /hostfs/<script> rw - ext4 b rw",
      "3 0 8:3 / /hostfs/broken rw - ext4 c rw",
      "4 0 8:4 / /hostfs/empty rw - ext4 d rw",
    ].join("\n");
    const sizes: Record<string, StatfsLike | null> = {
      "/hostfs/mounted": { bsize: 4096, blocks: 1000, bavail: 500 },
      "/hostfs/<script>": { bsize: 4096, blocks: 1000, bavail: 500 },
      "/hostfs/broken": null,
      "/hostfs/empty": { bsize: 4096, blocks: 0, bavail: 0 },
    };
    expect(
      readDrives({ sys, statfs: (path) => sizes[path] ?? null }, mountinfo).map((drive) => drive.name),
    ).toEqual(["mounted"]);
  });

  it("clamps free space to the total and to zero, and skips a zero block size", () => {
    const sys = fakeSysfs({ "/hostfs/a/.keep": "", "/hostfs/b/.keep": "", "/hostfs/c/.keep": "" });
    const mountinfo = ["a", "b", "c"]
      .map((name, i) => `${i} 0 8:${i} / /hostfs/${name} rw - ext4 x rw`)
      .join("\n");
    const sizes: Record<string, StatfsLike> = {
      "/hostfs/a": { bsize: 1024, blocks: 100, bavail: 500 },
      "/hostfs/b": { bsize: 1024, blocks: 100, bavail: -5 },
      "/hostfs/c": { bsize: 0, blocks: 100, bavail: 50 },
    };
    const drives = readDrives({ sys, statfs: (path) => sizes[path] ?? null }, mountinfo);
    expect(drives.map((drive) => [drive.name, drive.usedPercent])).toEqual([
      ["a", 0],
      ["b", 100],
    ]);
  });

  it("accepts only plain names as a whole, up to 32 characters", () => {
    const names = ["a<b", "<b>a", "x".repeat(33), "x".repeat(32)];
    const sys = fakeSysfs(Object.fromEntries(names.map((name) => [`/hostfs/${name}/.keep`, ""])));
    const mountinfo = names.map((name, i) => `${i} 0 8:${i} / /hostfs/${name} rw - ext4 x rw`).join("\n");
    const drives = readDrives({ sys, statfs: () => ({ bsize: 1024, blocks: 10, bavail: 5 }) }, mountinfo);
    expect(drives.map((drive) => drive.name)).toEqual(["x".repeat(32)]);
  });

  it("shows at most 16 drives", () => {
    const files: Record<string, string> = {};
    const lines: string[] = [];
    for (let n = 0; n < 20; n++) {
      files[`/hostfs/d${String(n).padStart(2, "0")}/.keep`] = "";
      lines.push(`${n} 0 8:${n} / /hostfs/d${String(n).padStart(2, "0")} rw - ext4 x rw`);
    }
    const drives = readDrives(
      { sys: fakeSysfs(files), statfs: () => ({ bsize: 1024, blocks: 10, bavail: 5 }) },
      lines.join("\n"),
    );
    expect(drives).toHaveLength(16);
  });

  it("gives nothing without /hostfs or without a readable mountinfo", () => {
    expect(readDrives({ sys: fakeSysfs({}), statfs }, MOUNTINFO)).toEqual([]);
    expect(readDrives({ sys: sysWithDrives(), statfs }, null)).toEqual([]);
  });
});

describe("a real kernel (Linux 6.18 in WSL2, names and sizes replaced)", () => {
  it("maps the mount points of a real mountinfo, with its optional fields and tmpfs, 9p and overlay mounts", () => {
    const text = readFileSync(new URL("./fixtures/real-proc-mountinfo.txt", import.meta.url), "utf8");
    const devices = parseMountDevices(text);
    expect(devices.get("/")).toMatch(/^\d+:\d+$/);
    expect(devices.get("/mnt/wsl")).toBe("0:34");
    expect(devices.size).toBeGreaterThan(20);
  });
});
