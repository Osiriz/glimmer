import { describe, expect, it } from "vitest";
import { TURING_IDS } from "./panelModels";
import { TURING_3_5_SIZE } from "./panelDriver";
import {
  SIMULATED_DISPLAYS,
  describeSimulatedDisplay,
  simulatedDisplayOf,
  simulatedSerialNumber,
} from "./simulatedDisplay";

/**
 * A port that only reports a serial number.
 * @param serialNumber the serial number, or none
 * @returns the port
 */
function portWithSerial(serialNumber?: string) {
  return {
    getInfo: () => ({
      ...TURING_IDS,
      ...(serialNumber === undefined ? {} : { serialNumber }),
    }),
  };
}

describe("SIMULATED_DISPLAYS", () => {
  it("offers the 3.5 inch panel as it is, and bigger ones in portrait", () => {
    expect(SIMULATED_DISPLAYS[0]?.size).toEqual(TURING_3_5_SIZE);
    for (const display of SIMULATED_DISPLAYS) {
      expect(display.size.width).toBeLessThanOrEqual(display.size.height);
    }
  });

  it("offers the three sizes of the Rev A panels first, and every diagonal once", () => {
    const inches = SIMULATED_DISPLAYS.map((display) => display.inches);
    expect(inches.slice(0, 3)).toEqual(["3.5", "5", "7"]);
    expect(new Set(inches).size).toBe(inches.length);
  });

  it("names the diagonal in inches", () => {
    for (const { inches } of SIMULATED_DISPLAYS) {
      expect(inches).toMatch(/^\d+(\.\d)?$/);
      expect(Number(inches)).toBeGreaterThan(2);
    }
  });

  it("starts every serial number with SIMULATED- and the diagonal", () => {
    for (const display of SIMULATED_DISPLAYS) {
      expect(simulatedSerialNumber(display)).toBe(`SIMULATED-${display.inches}`);
    }
  });

  it("offers round displays, which are as wide as high, and a square one that is not round", () => {
    const square = SIMULATED_DISPLAYS.filter(({ size }) => size.width === size.height);
    expect(square.filter(({ round }) => round).length).toBeGreaterThan(1);
    expect(square.some(({ round }) => !round)).toBe(true);
    for (const { size, round } of SIMULATED_DISPLAYS) if (round) expect(size.width).toBe(size.height);
  });

  it("has a unique serial number for every panel", () => {
    const serials = SIMULATED_DISPLAYS.map(simulatedSerialNumber);
    expect(new Set(serials).size).toBe(SIMULATED_DISPLAYS.length);
  });
});

describe("simulatedDisplayOf", () => {
  it.each(SIMULATED_DISPLAYS.map((display) => [display]))(
    "recognizes the port of the %# simulated panel",
    (display) => {
      expect(simulatedDisplayOf(portWithSerial(simulatedSerialNumber(display)))).toBe(display);
    },
  );

  it("knows no real port, with or without a serial number", () => {
    expect(simulatedDisplayOf(portWithSerial("USB35INCHIPSV2"))).toBeNull();
    expect(simulatedDisplayOf(portWithSerial())).toBeNull();
  });
});

describe("describeSimulatedDisplay", () => {
  it("names the diagonal and both sides of the size", () => {
    const display = SIMULATED_DISPLAYS[2]!;
    const text = describeSimulatedDisplay(display);
    expect(text).toContain(display.inches);
    expect(text).toContain(String(display.size.width));
    expect(text).toContain(String(display.size.height));
  });

  it("tells a round display from a square one of the same size", () => {
    const size = { width: 480, height: 480 };
    const square = describeSimulatedDisplay({ inches: "3", size });
    expect(describeSimulatedDisplay({ inches: "3", size, round: true })).not.toBe(square);
  });
});
