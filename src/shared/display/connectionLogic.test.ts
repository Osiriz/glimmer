import { describe, expect, it } from "vitest";
import { Orientation } from "./panelDriver";
import { TURING_IDS } from "./panelModels";
import { SIMULATED_DISPLAYS, describeSimulatedDisplay, simulatedSerialNumber } from "./simulatedDisplay";
import {
  orientationFromString,
  buildPortOptions,
  portOptionsEqual,
  pickReappearedPort,
  shouldResetOnConnect,
} from "./connectionLogic";

function port(serial?: string): {
  getInfo: () => { usbVendorId: number; usbProductId: number; serialNumber?: string };
} {
  const info = TURING_IDS;
  return {
    getInfo: () => (serial === undefined ? info : { ...info, serialNumber: serial }),
  };
}

describe("orientationFromString", () => {
  it("maps every select value to its orientation", () => {
    expect(orientationFromString("landscape")).toBe(Orientation.LANDSCAPE);
    expect(orientationFromString("reverse_portrait")).toBe(Orientation.REVERSE_PORTRAIT);
    expect(orientationFromString("reverse_landscape")).toBe(Orientation.REVERSE_LANDSCAPE);
    expect(orientationFromString("portrait")).toBe(Orientation.PORTRAIT);
  });

  it("falls back to PORTRAIT for unknown values", () => {
    expect(orientationFromString("diagonal")).toBe(Orientation.PORTRAIT);
    expect(orientationFromString("")).toBe(Orientation.PORTRAIT);
  });
});

describe("buildPortOptions", () => {
  it("returns a placeholder when no ports are granted", () => {
    const options = buildPortOptions([]);
    expect(options).toHaveLength(1);
    expect(options[0]!.value).toBe("");
    expect(options[0]!.text).not.toBe("");
  });

  it("indexes granted ports with their description", () => {
    const options = buildPortOptions([port("SN-A"), port("SN-B")]);
    expect(options).toHaveLength(2);
    expect(options[0]!.value).toBe("0");
    expect(options[0]!.text).toContain("SN-A");
    expect(options[1]!.value).toBe("1");
    expect(options[1]!.text).toContain("SN-B");
  });
});

describe("buildPortOptions with simulated displays", () => {
  const simulated = SIMULATED_DISPLAYS.map((display) => port(simulatedSerialNumber(display)));

  it("lists them after the granted ports and continues the numbering", () => {
    const options = buildPortOptions([port("SN-A"), port("SN-B")], simulated);
    expect(options.map((option) => option.value)).toEqual(options.map((_option, i) => String(i)));
    expect(options).toHaveLength(2 + SIMULATED_DISPLAYS.length);
    expect(options[1]!.text).toContain("SN-B");
    expect(options[2]!.text).toContain(describeSimulatedDisplay(SIMULATED_DISPLAYS[0]!));
  });

  it("keeps the hint in front when no port is granted, so Connect still opens the chooser", () => {
    const options = buildPortOptions([], simulated);
    expect(options[0]!.value).toBe("");
    expect(options.slice(1).map((option) => option.value)).toEqual(simulated.map((_port, i) => String(i)));
  });
});

describe("portOptionsEqual", () => {
  it("detects identical option lists", () => {
    const next = buildPortOptions([port("SN-A")]);
    const current = [{ value: "0", textContent: next[0]!.text }];
    expect(portOptionsEqual(next, current)).toBe(true);
  });

  it("detects value or label changes", () => {
    const next = buildPortOptions([port("SN-A")]);
    expect(portOptionsEqual(next, [{ value: "0", textContent: "other" }])).toBe(false);
    expect(portOptionsEqual(next, [{ value: "1", textContent: next[0]!.text }])).toBe(false);
    expect(portOptionsEqual(next, [])).toBe(false);
    expect(portOptionsEqual([], [])).toBe(true);
  });
});

describe("shouldResetOnConnect", () => {
  it("does not reset on a fresh (user) connect", () => {
    expect(shouldResetOnConnect(0, false)).toBe(false);
  });

  it("resets on the first automatic reconnect of a loss episode", () => {
    expect(shouldResetOnConnect(1, false)).toBe(true);
  });

  it("never resets twice in the same episode (the RESET itself drops USB)", () => {
    expect(shouldResetOnConnect(1, true)).toBe(false);
    expect(shouldResetOnConnect(6, true)).toBe(false);
  });
});

describe("pickReappearedPort", () => {
  it("prefers the port with the same stable key", () => {
    const a = port("A");
    const b = port("B");
    expect(pickReappearedPort([a, b], "serial:B")).toBe(b);
  });

  it("falls back to the first Turing port when the key changed", () => {
    const a = port("A");
    expect(pickReappearedPort([a], "serial:gone")).toBe(a);
  });

  it("uses the first port when no previous key is known", () => {
    const a = port();
    expect(pickReappearedPort([a], undefined)).toBe(a);
  });

  it("returns null while the panel has not re-enumerated yet", () => {
    expect(pickReappearedPort([], "serial:A")).toBeNull();
  });
});

describe("portOptionsEqual with lists of different length", () => {
  it("is false when the dropdown has more entries than wanted, even if the first ones match", () => {
    const next = buildPortOptions([port("SN-A")]);
    const current = [
      { value: "0", textContent: next[0]!.text },
      { value: "1", textContent: "extra" },
    ];
    expect(portOptionsEqual(next, current)).toBe(false);
  });

  it("is false for a missing entry instead of failing", () => {
    const next = buildPortOptions([port("SN-A")]);
    const hollow: ArrayLike<{ value: string; textContent: string | null }> = { length: 1 };
    expect(portOptionsEqual(next, hollow)).toBe(false);
  });
});
