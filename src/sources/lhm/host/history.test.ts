import { describe, expect, it } from "vitest";
import type { LhmStatusCard } from "../model";
import { LHM_HISTORY_POINTS } from "../intervals";
import { LhmHistoryLog } from "./history";

/**
 * A card with the given load of the CPU and the GPU, the RAM in use and the speed of the network adapter.
 * @param cpu the CPU load, null for no CPU
 * @param gpu the GPU load, null for no GPU
 * @param ram the percentage of RAM in use, null for no RAM
 * @param network the download and upload speed in bytes per second, null for no adapter
 * @returns the card
 */
const card = (
  cpu: number | null,
  gpu: number | null,
  ram: number | null = null,
  network: readonly [number, number] | null = null,
): LhmStatusCard => ({
  kind: "status",
  stale: false,
  cpu:
    cpu === null
      ? null
      : { cores: 8, percent: cpu, tempC: 50, clockMhz: null, clockMaxMhz: null, powerW: null, threads: [] },
  gpu:
    gpu === null
      ? null
      : {
          name: "GPU",
          percent: gpu,
          tempC: 60,
          memUsedMb: null,
          memTotalMb: null,
          powerW: null,
          clockMhz: null,
          memClockMhz: null,
          hotSpotC: null,
          memTempC: null,
          fps: null,
          others: [],
        },
  ram:
    ram === null
      ? null
      : {
          percent: ram,
          usedGb: null,
          totalGb: null,
          freeGb: null,
          tempC: 41,
          modules: 2,
          virtualPercent: null,
          virtualUsedGb: null,
          virtualTotalGb: null,
        },
  drives: [],
  network:
    network === null
      ? null
      : {
          name: "Ethernet",
          percent: null,
          downBps: network[0],
          upBps: network[1],
          downloadedGb: null,
          uploadedGb: null,
          others: [],
        },
  history: { cpu: null, gpu: null, ram: null, network: null },
  rings: { cpu: null, gpu: null, ram: null },
});

describe("LhmHistoryLog", () => {
  it("gives a card with a graph its points, oldest first", () => {
    const log = new LhmHistoryLog();
    log.record(card(10, 70));
    log.record(card(20, null));
    expect(log.attach(card(20, null), ["cpu"]).history).toEqual({
      cpu: { load: [10, 20], temp: [50, 50] },
      gpu: null,
      ram: null,
      network: null,
    });
    // A card that was not on the screen has unknown points, so both keep the same time axis.
    expect(log.attach(card(20, null), ["gpu"]).history).toEqual({
      cpu: null,
      gpu: { load: [70, null], temp: [60, null] },
      ram: null,
      network: null,
    });
  });

  it("gives the CPU and the GPU card their own points when two cards share the screen", () => {
    const log = new LhmHistoryLog();
    log.record(card(10, 70));
    const both = {
      cpu: { load: [10], temp: [50] },
      gpu: { load: [70], temp: [60] },
      ram: null,
      network: null,
    };
    expect(log.attach(card(10, 70), ["cpu", "gpu"]).history).toEqual(both);
    expect(log.attach(card(10, 70), ["gpu", "cpu"]).history).toEqual(both);
    // The other card of the two has no graph.
    expect(log.attach(card(10, 70), ["cpu", "drives"]).history).toEqual({
      cpu: both.cpu,
      gpu: null,
      ram: null,
      network: null,
    });
  });

  it("gives the RAM card its used memory and module temperature", () => {
    const log = new LhmHistoryLog();
    log.record(card(null, null, 40));
    log.record(card(null, null, 45));
    expect(log.attach(card(null, null, 45), ["ram"]).history).toEqual({
      cpu: null,
      gpu: null,
      ram: { load: [40, 45], temp: [41, 41] },
      network: null,
    });
  });

  it("gives the network card its download and upload speed", () => {
    const log = new LhmHistoryLog();
    log.record(card(null, null, null, [1000, 10]));
    log.record(card(null, null, null, [2000, 20]));
    // A poll without an adapter adds an unknown point to both lines.
    log.record(card(null, null));
    expect(log.attach(card(null, null), ["network", "ram"]).history).toEqual({
      cpu: null,
      gpu: null,
      ram: { load: [null, null, null], temp: [null, null, null] },
      network: { down: [1000, 2000, null], up: [10, 20, null] },
    });
  });

  it("gives every card of a layout of two its own points", () => {
    const log = new LhmHistoryLog();
    log.record(card(10, 70, 40, [1000, 10]));
    const history = log.attach(card(10, 70, 40, [1000, 10]), ["ram", "network"]).history;
    expect(history.cpu).toBeNull();
    expect(history.gpu).toBeNull();
    expect(history.ram).toEqual({ load: [40], temp: [41] });
    expect(history.network).toEqual({ down: [1000], up: [10] });
  });

  it("gives every card of a larger layout its history, the drives none", () => {
    const log = new LhmHistoryLog();
    log.record(card(10, 70, 40, [1000, 10]));
    const history = log.attach(card(10, 70), ["cpu", "gpu", "drives", "network"]).history;
    expect(history.cpu?.load).toEqual([10]);
    expect(history.gpu?.load).toEqual([70]);
    expect(history.ram).toBeNull();
    expect(history.network?.down).toEqual([1000]);
    const none = { cpu: null, gpu: null, ram: null, network: null };
    expect(log.attach(card(10, 70), ["drives"]).history).toEqual(none);
  });

  it("records an unknown point for a card without data", () => {
    const log = new LhmHistoryLog();
    log.record(card(null, 70));
    expect(log.attach(card(null, 70), ["cpu"]).history?.cpu).toEqual({ load: [null], temp: [null] });
  });

  it("keeps the newest points only, and hands out copies", () => {
    const log = new LhmHistoryLog();
    for (let load = 0; load <= LHM_HISTORY_POINTS; load++) log.record(card(load % 101, null));
    const history = log.attach(card(0, null), ["cpu"]).history.cpu;
    expect(history?.load).toHaveLength(LHM_HISTORY_POINTS);
    expect(history?.temp).toHaveLength(LHM_HISTORY_POINTS);
    expect(history?.load[0]).toBe(1);
    expect(history?.load.at(-1)).toBe(LHM_HISTORY_POINTS % 101);
    history?.load.push(99);
    expect(log.attach(card(0, null), ["cpu"]).history.cpu?.load).toHaveLength(LHM_HISTORY_POINTS);
  });

  it("hands out copies of the network points too", () => {
    const log = new LhmHistoryLog();
    log.record(card(null, null, null, [1, 2]));
    const network = log.attach(card(null, null), ["network"]).history.network;
    network?.down.push(99);
    network?.up.push(99);
    expect(log.attach(card(null, null), ["network"]).history.network).toEqual({ down: [1], up: [2] });
  });
});
