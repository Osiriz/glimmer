import { describe, expect, it } from "vitest";
import { portKey, describePort } from "./deviceMatcher";
import type { PortInfoLike } from "./deviceMatcher";
import { TURING_IDS } from "./panelModels";
import { SIMULATED_DISPLAYS, describeSimulatedDisplay, simulatedSerialNumber } from "./simulatedDisplay";

const PANEL_SERIAL = "USB35INCHIPSV2";

function port(info: PortInfoLike) {
  return { getInfo: () => info };
}

function turingVidPid(): PortInfoLike {
  return TURING_IDS;
}

describe("deviceMatcher", () => {
  it("portKey prefers the serial number over VID/PID", () => {
    expect(portKey(port({ ...turingVidPid(), serialNumber: PANEL_SERIAL }))).toBe(`serial:${PANEL_SERIAL}`);
  });

  it("portKey falls back to VID:PID stably across replug cycles", () => {
    expect(portKey(port(turingVidPid()))).toBe("usb:1a86:5722");
  });

  it("portKey works for a port without USB IDs", () => {
    expect(portKey(port({}))).toBe("usb:0000:0000");
  });

  it("describePort mentions serial and VID/PID", () => {
    const desc = describePort(port({ ...turingVidPid(), serialNumber: PANEL_SERIAL }));
    expect(desc).toContain(PANEL_SERIAL);
    expect(desc).toContain("0x1a86");
  });

  it("describePort names a simulated display by its size, not by its serial number", () => {
    const display = SIMULATED_DISPLAYS[1]!;
    const desc = describePort(
      port({ usbVendorId: 0, usbProductId: 0, serialNumber: simulatedSerialNumber(display) }),
    );
    expect(desc).toBe(describeSimulatedDisplay(display));
  });

  it("describePort names a USB display by its model, which its serial number does not tell", () => {
    const desc = describePort(port({ usbVendorId: 0x1cbe, usbProductId: 0x0088, serialNumber: "0123ABC" }));
    expect(desc).toContain('8.8"');
    expect(desc).not.toContain("0123ABC");
  });

  it("describePort names the maker of a display that only one maker sells", () => {
    const desc = describePort(port({ usbVendorId: 0x1cbe, usbProductId: 0xa034 }));
    expect(desc).toContain("Lian Li");
    expect(desc).toContain('3.4"');
  });

  it("describePort names a BeadaPanel, whose serial number says nothing", () => {
    const desc = describePort(port({ usbVendorId: 0x4e58, usbProductId: 0x1001, serialNumber: "0123ABC" }));
    expect(desc).toContain("BeadaPanel");
    expect(desc).not.toContain("0123ABC");
  });

  it("describePort falls back to VID/PID without a serial number", () => {
    expect(describePort(port(turingVidPid()))).toContain("0x1a86:0x5722");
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
});

describe("describePort and a display of several makers", () => {
  it("starts with the kind of the display and shows the IDs as hex numbers", () => {
    const desc = describePort(port({ usbVendorId: 0x1cbe, usbProductId: 0x0088 }));
    expect(desc.startsWith("USB ")).toBe(true);
    expect(desc).toContain("0x1cbe:0x0088");
    expect(describePort(port({ usbVendorId: 0x4e58, usbProductId: 0x1001 }))).toContain("0x4e58:0x1001");
  });
});
