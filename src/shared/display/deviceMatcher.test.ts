import { describe, expect, it } from "vitest";
import {
  isRevBPort,
  isTuringPort,
  portKey,
  describePort,
  TURING_VID,
  TURING_PID,
  TURING_SERIAL_V2,
  REV_B_SERIAL,
} from "./deviceMatcher";
import type { PortInfoLike } from "./deviceMatcher";
import { SIMULATED_DISPLAYS, describeSimulatedDisplay, simulatedSerialNumber } from "./simulatedDisplay";

function port(info: PortInfoLike) {
  return { getInfo: () => info };
}

function turingVidPid(): PortInfoLike {
  return { usbVendorId: TURING_VID, usbProductId: TURING_PID };
}

describe("deviceMatcher", () => {
  it("matches serial USB35INCHIPSV2 even with a different VID/PID", () => {
    expect(
      isTuringPort(port({ usbVendorId: 0x1234, usbProductId: 0x5678, serialNumber: TURING_SERIAL_V2 })),
    ).toBe(true);
  });

  it("matches by VID/PID fallback (rev A without serial)", () => {
    expect(isTuringPort(port(turingVidPid()))).toBe(true);
  });

  it("rejects a rev B panel, which has the same VID/PID", () => {
    const revB = port({ ...turingVidPid(), serialNumber: REV_B_SERIAL });
    expect(isRevBPort(revB)).toBe(true);
    expect(isTuringPort(revB)).toBe(false);
  });

  it("matches the VID/PID with an unknown serial number (UsbPCMonitor)", () => {
    const other = port({ ...turingVidPid(), serialNumber: "SN-A" });
    expect(isRevBPort(other)).toBe(false);
    expect(isTuringPort(other)).toBe(true);
  });

  it("rejects unrelated CH340-like devices", () => {
    expect(isTuringPort(port({ usbVendorId: 0x1a86, usbProductId: 0x9999 }))).toBe(false);
  });

  it("portKey prefers the serial number over VID/PID", () => {
    expect(portKey(port({ ...turingVidPid(), serialNumber: TURING_SERIAL_V2 }))).toBe(
      `serial:${TURING_SERIAL_V2}`,
    );
  });

  it("portKey falls back to VID:PID stably across replug cycles", () => {
    expect(portKey(port(turingVidPid()))).toBe(
      `usb:${TURING_VID.toString(16).padStart(4, "0")}:${TURING_PID.toString(16).padStart(4, "0")}`,
    );
  });

  it("portKey works for a port without USB IDs", () => {
    expect(portKey(port({}))).toBe("usb:0000:0000");
  });

  it("describePort mentions serial and VID/PID", () => {
    const desc = describePort(port({ ...turingVidPid(), serialNumber: TURING_SERIAL_V2 }));
    expect(desc).toContain(TURING_SERIAL_V2);
    expect(desc).toContain("0x1a86");
  });

  it("describePort names a simulated display by its size, not by its serial number", () => {
    const display = SIMULATED_DISPLAYS[1]!;
    const desc = describePort(
      port({ usbVendorId: 0, usbProductId: 0, serialNumber: simulatedSerialNumber(display) }),
    );
    expect(desc).toBe(describeSimulatedDisplay(display));
  });

  it("does not take a simulated display for a Turing panel", () => {
    const display = SIMULATED_DISPLAYS[0]!;
    expect(
      isTuringPort(port({ usbVendorId: 0, usbProductId: 0, serialNumber: simulatedSerialNumber(display) })),
    ).toBe(false);
  });

  it("describePort falls back to VID/PID without a serial number", () => {
    expect(describePort(port(turingVidPid()))).toContain(
      `0x${TURING_VID.toString(16).padStart(4, "0")}:0x${TURING_PID.toString(16).padStart(4, "0")}`,
    );
  });

  it("describePort shows the bluetooth class id for non-USB ports", () => {
    const bi = {
      usbVendorId: 0,
      usbProductId: 0,
      bluetoothServiceClassId: "00001101-0000-1000-8000-00805f9b34fb",
    };
    const desc = describePort(port(bi));
    expect(desc).toContain("00001101");
    expect(desc).not.toContain("-0000-");
  });

  it("describePort reports unknown ports", () => {
    const desc = describePort(port({ usbVendorId: 0, usbProductId: 0 }));
    expect(desc).not.toBe("");
    expect(desc).not.toContain("0x");
  });

  it("distinguishes two same-VID/PID devices by serial", () => {
    const devA = port({ ...turingVidPid(), serialNumber: "SN-A" });
    const devB = port({ ...turingVidPid(), serialNumber: "SN-B" });
    expect(portKey(devA)).not.toBe(portKey(devB));
  });
});

describe("deviceMatcher with small ids and one matching half", () => {
  it("pads vendor and product ids to four hex digits in the key and the descriptions", () => {
    const small = port({ usbVendorId: 0x1, usbProductId: 0x2 });
    expect(portKey(small)).toBe("usb:0001:0002");
    expect(describePort(small)).toContain("0x0001:0x0002");
    const withSerial = port({ usbVendorId: 0x1, usbProductId: 0x2, serialNumber: "ABC" });
    expect(describePort(withSerial)).toContain("0x0001:0x0002");
  });

  it("needs both the vendor and the product id to match", () => {
    expect(isTuringPort(port({ usbVendorId: TURING_VID + 1, usbProductId: TURING_PID }))).toBe(false);
    expect(isTuringPort(port({ usbVendorId: TURING_VID, usbProductId: TURING_PID + 1 }))).toBe(false);
  });
});
