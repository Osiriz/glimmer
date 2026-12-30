import { describe, expect, it } from "vitest";
import { parseDisplayTarget } from "./displayTarget";

describe("parseDisplayTarget", () => {
  it("reads a device path, auto and the simulated displays", () => {
    expect(parseDisplayTarget("/dev/ttyACM0")).toEqual({ kind: "serial", path: "/dev/ttyACM0" });
    expect(parseDisplayTarget("auto")).toEqual({ kind: "auto" });
    expect(parseDisplayTarget("simulated:3.5")).toEqual({
      kind: "simulated",
      inches: "3.5",
      size: { width: 320, height: 480 },
    });
    expect(parseDisplayTarget("simulated:2.1")).toMatchObject({ inches: "2.1", round: true });
    expect(parseDisplayTarget("simulated:7")).toMatchObject({ size: { width: 600, height: 1024 } });
  });

  it.each(["ttyACM0", "COM3", "simulated:", "simulated:10", "simulated:8.8", "Auto"])(
    "refuses %s",
    (value) => {
      expect(parseDisplayTarget(value)).toBeNull();
    },
  );
});
