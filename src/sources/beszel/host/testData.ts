/** Invented answers of a hub for the tests, the pictures of the cards and nothing else. */

import { StatsRecordSchema, SystemRecordSchema } from "./answers";
import type { StatsRecord, SystemRecord } from "./answers";
import type { BeszelData } from "./status";

/** The time of the newest values. */
export const BESZEL_NEWEST = Date.UTC(2026, 5, 17, 12, 34);
const GB = 1024 ** 3;
const MB = 1024 ** 2;

/**
 * A server of the hub.
 * @param id its id
 * @param patch what differs
 * @returns the record
 */
export function systemRecord(id: string, patch: Readonly<Record<string, unknown>> = {}): SystemRecord {
  return SystemRecordSchema.parse({
    id,
    name: id,
    status: "up",
    updated: "2026-06-17 12:34:01.000Z",
    info: { u: 1_051_200, cpu: 12.4, mp: 43.2, dp: 58.6, t: 16 },
    ...patch,
  });
}

/**
 * The values of a minute as the hub sends them.
 * @param minutesAgo the age in minutes
 * @returns the record
 */
export function statsRecord(minutesAgo: number): StatsRecord {
  const wave = Math.sin(minutesAgo / 7);
  return StatsRecordSchema.parse({
    created: new Date(BESZEL_NEWEST - minutesAgo * 60_000).toISOString().replace("T", " "),
    stats: {
      cpu: 34 + 22 * wave,
      cpub: [21.4, 8.2, 1.3, 0, 68.1],
      cpus: Array.from({ length: 16 }, (_, i) => Math.round(35 + 30 * Math.sin(i * 1.7 + minutesAgo))),
      la: [2.31, 1.87, 1.42],
      mp: 61 + 4 * wave,
      mem: [62.7 * GB, 38.3 * GB, 17.9 * GB, 9.2 * GB],
      swap: [8 * GB, 1.2 * GB],
      d: 233.8,
      du: 137,
      dp: 58.6,
      dio: [1.4 * MB, 12.8 * MB],
      efs: {
        sda1: { d: 7452, du: 6781.4, rb: 88 * MB, wb: 0 },
        sdb1: { d: 3726, du: 1229.6, rb: 0, wb: 24 * MB },
      },
      z: { tank: { d: 14_890, du: 8934, rb: 3 * MB, wb: 5 * MB, h: "ONLINE" } },
      b: [Math.round((1.8 + wave) * MB), Math.round((14.2 + 11 * wave) * MB)],
      ni: {
        eth0: [1.7 * MB, 13.9 * MB, 412 * GB, 1890 * GB],
        wg0: [100 * 1024, 300 * 1024, 3 * GB, 12 * GB],
      },
      t: {
        coretemp_package_id_0: Math.round(54 + 9 * wave),
        nvme_composite: 47,
        sda: 38,
        acpitz: 28,
        "Example RTX": Math.round(61 + 6 * wave),
        nct6798_systin: 34,
      },
      g: { 0: { n: "Example RTX", u: 47 + 30 * wave, mu: 6349, mt: 16_384, p: 131 } },
    },
  });
}

/** A server with everything the cards can show. */
export const BESZEL_FULL: BeszelData = {
  system: systemRecord("s1", {
    name: "homelab",
    info: { u: 1_051_200, cpu: 34, mp: 61, dp: 58.6, rdn: "nvme0n1p2" },
  }),
  systems: [
    systemRecord("s1", { name: "homelab" }),
    systemRecord("s2", { name: "backup-nas", info: { u: 7_600_000, cpu: 3.1, mp: 27, dp: 81 } }),
    systemRecord("s3", { name: "garden-pi", status: "down" }),
    systemRecord("s4", { name: "web-vps", info: { u: 41_000, cpu: 9.4, mp: 76, dp: 33 } }),
    systemRecord("s5", { name: "old-laptop", status: "paused" }),
  ],
  detail: {
    stats: statsRecord(0).stats,
    history: Array.from({ length: 60 }, (_, i) => statsRecord(i)),
    details: { cores: 8 },
    containers: [
      {
        name: "immich-server",
        status: "Up 3 days (healthy)",
        health: 2,
        cpu: 8.42,
        memory: 1843,
        updated: BESZEL_NEWEST,
      },
      {
        name: "postgres",
        status: "Up 3 days (healthy)",
        health: 2,
        cpu: 2.13,
        memory: 412.4,
        updated: BESZEL_NEWEST,
      },
      { name: "jellyfin", status: "Up 12 days", health: 0, cpu: 14.7, memory: 967, updated: BESZEL_NEWEST },
      {
        name: "paperless",
        status: "Exited (1) 2 hours ago",
        health: 0,
        cpu: 0,
        memory: 0,
        updated: BESZEL_NEWEST,
      },
      {
        name: "home-assistant",
        status: "Up 12 days",
        health: 0,
        cpu: 3.4,
        memory: 688,
        updated: BESZEL_NEWEST,
      },
      {
        name: "traefik",
        status: "Up 12 days (healthy)",
        health: 2,
        cpu: 0.4,
        memory: 61,
        updated: BESZEL_NEWEST,
      },
      {
        name: "vaultwarden",
        status: "Up 9 hours (unhealthy)",
        health: 3,
        cpu: 0.1,
        memory: 48,
        updated: BESZEL_NEWEST,
      },
      {
        name: "nightly-backup",
        status: "Exited (0) 9 hours ago",
        health: 0,
        cpu: 0,
        memory: 0,
        updated: BESZEL_NEWEST,
      },
      { name: "mosquitto", status: "Up 12 days", health: 0, cpu: 0.1, memory: 9, updated: BESZEL_NEWEST },
      { name: "grafana", status: "Up 12 days", health: 0, cpu: 0.6, memory: 141, updated: BESZEL_NEWEST },
    ],
    smart: [
      { name: "/dev/nvme0", state: "PASSED", temp: 47 },
      { name: "/dev/sda", state: "PASSED", temp: 38 },
      { name: "/dev/sdb", state: "PASSED", temp: 36 },
    ],
  },
};
