/**
 * The drives the user mounted under `/hostfs/<name>`. The server never mounts
 * the host's root: each drive is a mount of its own, its folder name is the name on the card. Size and free space
 * come from `statfs`; `/proc/self/mountinfo` gives the block device of the mount, whose sysfs path lets the tree
 * builder find the drive's temperature (an `nvme` or `drivetemp` chip above that path).
 *
 * File systems without a block device of their own (fuse, ZFS, btrfs subvolumes, network mounts: major number 0)
 * still show size and free space, only no temperature.
 */

import type { SysfsReader } from "../../display/sysfsPorts";

/** The part of node's `StatFs` the reader needs (sizes in blocks). */
export interface StatfsLike {
  readonly bsize: number;
  readonly blocks: number;
  /** Blocks free for an ordinary user (what `df` calls available). */
  readonly bavail: number;
}

/** What the reader needs besides sysfs. */
export interface DriveAccess {
  readonly sys: Pick<SysfsReader, "readText" | "list" | "realpath">;
  /** `statfs` of a path, null when it fails. */
  readonly statfs: (path: string) => StatfsLike | null;
}

/** One mounted drive. */
export interface HostDrive {
  /** The folder name under `/hostfs`. */
  readonly name: string;
  /** In GB of 1024³ bytes. */
  readonly totalGb: number;
  /** Free for an ordinary user, in GB of 1024³ bytes. */
  readonly freeGb: number;
  /** The used share in percent, 0 to 100. */
  readonly usedPercent: number;
  /** The sysfs path of its block device, null for a file system without one. */
  readonly device: string | null;
}

/** Where the drives are mounted in the container. */
export const HOSTFS_DIR = "/hostfs";
/** The card shows at most 16 drives (MAX_DRIVES of sources/lhm/model.ts). */
const MAX_DRIVES = 16;
/** Plain folder names only: they become text on the card. */
const DRIVE_NAME = /^[\w.\- ]{1,32}$/;
const DEVICE_NUMBER = /^(\d{1,4}):(\d{1,7})$/;
const BYTES_PER_GB = 1024 ** 3;

/**
 * Undo the octal escapes of mountinfo (`\040` for a space, `\134` for a backslash).
 * @param text the escaped path
 * @returns the path
 */
function unescapeMountPath(text: string): string {
  return text.replaceAll(/\\([0-7]{3})/g, (_match, octal: string) =>
    String.fromCodePoint(Number.parseInt(octal, 8)),
  );
}

/**
 * The device numbers of the mount points (the last mount on a path counts: it hides the earlier ones).
 * @param text the content of `/proc/self/mountinfo`, null when it could not be read
 * @returns `major:minor` by mount point
 */
export function parseMountDevices(text: string | null): ReadonlyMap<string, string> {
  const devices = new Map<string, string>();
  for (const line of (text ?? "").split(/\r?\n/)) {
    // mount ID, parent ID, major:minor, root, mount point, ...
    const fields = line.trim().split(" ");
    const number = fields[2];
    const mountPoint = fields[4];
    if (number === undefined || mountPoint === undefined || !DEVICE_NUMBER.test(number)) continue;
    devices.set(unescapeMountPath(mountPoint), number);
  }
  return devices;
}

/**
 * Read the drives mounted under `/hostfs`.
 * @param access sysfs and statfs
 * @param mountinfo the content of `/proc/self/mountinfo`, null when it could not be read
 * @returns the drives sorted by name; folders that are no mount with a size are left out
 */
export function readDrives(access: DriveAccess, mountinfo: string | null): HostDrive[] {
  const devices = parseMountDevices(mountinfo);
  const names = access.sys
    .list(HOSTFS_DIR)
    .filter((name) => DRIVE_NAME.test(name))
    .toSorted((a, b) => a.localeCompare(b, "en"));
  const drives: HostDrive[] = [];
  for (const name of names) {
    if (drives.length >= MAX_DRIVES) break;
    const path = `${HOSTFS_DIR}/${name}`;
    const number = devices.get(path);
    // A plain folder of the image, not a mount: its size would be the container's own file system.
    if (number === undefined) continue;
    const stats = access.statfs(path);
    if (stats === null || !(stats.blocks > 0) || !(stats.bsize > 0)) continue;
    const total = stats.blocks * stats.bsize;
    const free = Math.min(Math.max(0, stats.bavail), stats.blocks) * stats.bsize;
    drives.push({
      name,
      totalGb: total / BYTES_PER_GB,
      freeGb: free / BYTES_PER_GB,
      usedPercent: (100 * (total - free)) / total,
      device: number.startsWith("0:") ? null : access.sys.realpath(`/sys/dev/block/${number}`),
    });
  }
  return drives;
}
