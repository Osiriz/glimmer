/**
 * Network adapters. Two ways to see the host's adapters:
 *
 * - `/proc/net/dev` and `/sys/class/net`: in Docker's bridge network both show the container's own `eth0`, so
 *   this way is used only with `HOST_NETWORK=true` and the host network. Only physical adapters count (those with a
 *   `device` link in sysfs): the loopback, bridges, veth pairs and tunnels would double the traffic of the real adapter.
 * - A read-only mount of the adapter's sysfs folder under `/hostnet/<name>` (`/sys/class/net/<name>` of the host).
 *   A mount shows the host's counters whatever the container's network is, and gives no access to the host's
 *   network. The adapters the user mounted are the ones that count, like the drives under `/hostfs`.
 *
 * Rates need two readings, so the readers keep the previous one; their first answer has the totals but no rates.
 */

import type { SysfsReader } from "../../display/sysfsPorts";

/** One physical network adapter. */
export interface NetworkAdapter {
  /** The kernel name, e.g. `enp1s0`. */
  readonly name: string;
  /** Received since boot, in bytes. */
  readonly rxBytes: number;
  /** Sent since boot, in bytes. */
  readonly txBytes: number;
  /** Bytes per second since the previous reading, null on the first one or after a counter reset. */
  readonly downBps: number | null;
  readonly upBps: number | null;
  /** The link speed in Mbit/s, null when unknown (Wi-Fi, a link that is down). */
  readonly speedMbps: number | null;
}

/** The byte counters of one adapter. */
interface Counters {
  readonly rx: number;
  readonly tx: number;
}

const NET_CLASS = "/sys/class/net";
/** Where the user mounts the sysfs folders of the host's adapters in the container. */
export const HOSTNET_DIR = "/hostnet";
/** A kernel adapter name (IFNAMSIZ is 16 with the terminator): plain names only, they become text on the card. */
const ADAPTER_NAME = /^[\w.@-]{1,15}$/;
/** `  eth0: 1234 5 0 0 0 0 0 0 5678 ...`: the name (IFNAMSIZ is 16 with the terminator), then 16 counters. */
const DEV_LINE = /^\s*([\w.@-]{1,15}):\s*(.*)$/;
const COUNTER = /^\d{1,20}$/;
const SPEED = /^\d{1,7}$/;
const RX_BYTES = 0;
const TX_BYTES = 8;
/** More adapters than a home server has. */
const MAX_ADAPTERS = 64;

/**
 * Parse `/proc/net/dev`.
 * @param text the file's content
 * @returns the byte counters by adapter name (header lines and malformed lines are skipped)
 */
export function parseNetDev(text: string): ReadonlyMap<string, Counters> {
  const counters = new Map<string, Counters>();
  for (const line of text.split(/\r?\n/)) {
    const match = DEV_LINE.exec(line);
    if (!match) continue;
    const [, name = "", rest = ""] = match;
    const fields = rest.trim().split(/\s+/);
    const rx = fields[RX_BYTES];
    const tx = fields[TX_BYTES];
    if (rx === undefined || tx === undefined || !COUNTER.test(rx) || !COUNTER.test(tx)) continue;
    if (!counters.has(name) && counters.size < MAX_ADAPTERS)
      counters.set(name, { rx: Number(rx), tx: Number(tx) });
  }
  return counters;
}

/**
 * A rate between two counter readings.
 * @param before the earlier counter
 * @param after the later counter
 * @param seconds the time between them
 * @returns bytes per second, or null when the counter went back
 */
function rate(before: number, after: number, seconds: number): number | null {
  return after >= before ? (after - before) / seconds : null;
}

/** The rates of one adapter. */
interface Rates {
  readonly downBps: number | null;
  readonly upBps: number | null;
}

/**
 * Keep the previous counters and turn the next ones into rates.
 * @param now a monotonic clock in milliseconds
 * @returns a function that takes all counters of one reading and gives the rates of an adapter of it
 */
function createRateTracker(
  now: () => number,
): (counters: ReadonlyMap<string, Counters>) => (name: string, current: Counters) => Rates {
  let previous: { at: number; counters: ReadonlyMap<string, Counters> } | null = null;
  return (counters) => {
    const at = now();
    const before = previous;
    previous = { at, counters };
    // No rates on the first reading, nor when the clock did not move.
    const earlierCounters = before !== null && at > before.at ? before.counters : null;
    const seconds = before === null ? 0 : (at - before.at) / 1000;
    return (name, current) => {
      const earlier = earlierCounters?.get(name);
      if (earlier === undefined) return { downBps: null, upBps: null };
      return { downBps: rate(earlier.rx, current.rx, seconds), upBps: rate(earlier.tx, current.tx, seconds) };
    };
  };
}

/**
 * The link speed of an adapter.
 * @param text the content of its `speed` file, null when missing
 * @returns Mbit/s, null when unknown (Wi-Fi and a link that is down say -1 or 0)
 */
function parseSpeed(text: string | null): number | null {
  return text !== null && SPEED.test(text) && Number(text) > 0 ? Number(text) : null;
}

/**
 * A reader of `/proc/net/dev` that keeps the previous counters.
 * @param sys the sysfs access (`device` links and link speeds)
 * @param now a monotonic clock in milliseconds
 * @returns a function that takes the text of `/proc/net/dev` (null when unreadable) and gives the physical adapters
 *   in the order of the file
 */
export function createNetworkReader(
  sys: Pick<SysfsReader, "readText" | "exists">,
  now: () => number,
): (text: string | null) => NetworkAdapter[] {
  const track = createRateTracker(now);
  return (text) => {
    if (text === null) return [];
    const counters = parseNetDev(text);
    const ratesOf = track(counters);
    const adapters: NetworkAdapter[] = [];
    for (const [name, current] of counters) {
      if (!sys.exists(`${NET_CLASS}/${name}/device`)) continue;
      adapters.push({
        name,
        rxBytes: current.rx,
        txBytes: current.tx,
        ...ratesOf(name, current),
        speedMbps: parseSpeed(sys.readText(`${NET_CLASS}/${name}/speed`)),
      });
    }
    return adapters;
  };
}

/**
 * A reader of the adapters mounted under `/hostnet/<name>` that keeps the previous counters.
 * @param sys the file access
 * @param now a monotonic clock in milliseconds
 * @returns a function that gives the mounted adapters sorted by name; a folder without readable counters (a plain
 *   folder, not a mount) is left out
 */
export function createMountedNetworkReader(
  sys: Pick<SysfsReader, "readText" | "list">,
  now: () => number,
): () => NetworkAdapter[] {
  const track = createRateTracker(now);
  return () => {
    const counters = new Map<string, Counters>();
    const names = sys
      .list(HOSTNET_DIR)
      .filter((name) => ADAPTER_NAME.test(name))
      .toSorted((a, b) => a.localeCompare(b, "en"))
      .slice(0, MAX_ADAPTERS);
    for (const name of names) {
      const rx = sys.readText(`${HOSTNET_DIR}/${name}/statistics/rx_bytes`);
      const tx = sys.readText(`${HOSTNET_DIR}/${name}/statistics/tx_bytes`);
      if (rx === null || tx === null || !COUNTER.test(rx) || !COUNTER.test(tx)) continue;
      counters.set(name, { rx: Number(rx), tx: Number(tx) });
    }
    const ratesOf = track(counters);
    const adapters: NetworkAdapter[] = [];
    for (const [name, current] of counters) {
      adapters.push({
        name,
        rxBytes: current.rx,
        txBytes: current.tx,
        ...ratesOf(name, current),
        speedMbps: parseSpeed(sys.readText(`${HOSTNET_DIR}/${name}/speed`)),
      });
    }
    return adapters;
  };
}
