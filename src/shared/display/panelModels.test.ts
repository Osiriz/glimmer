import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { PortInfoLike } from "./deviceMatcher";
import { DISPLAY_MODELS } from "./displayModels";
import {
  isAwakeRevC,
  isUnsupportedPanel,
  isUsbPanel,
  matchPanel,
  SERIAL_PANEL_IDS,
  supportedPanels,
  TURING_IDS,
  withKnownSize,
  USB_PANEL_VENDORS,
  HID_PANEL_IDS,
  isHidPanel,
} from "./panelModels";
import { SIMULATED_DISPLAYS, simulatedSerialNumber } from "./simulatedDisplay";
import { TURING_USB_MODELS } from "./usb/turingUsbModels";

const port = (info: PortInfoLike) => ({ getInfo: () => info });
const device = (usbVendorId: number, usbProductId: number, serialNumber?: string) =>
  port({ usbVendorId, usbProductId, ...(serialNumber === undefined ? {} : { serialNumber }) });

const ROUND = { width: 480, height: 480 };
const FIVE_INCH = { width: 480, height: 800 };
const BAR = { width: 480, height: 1920 };

const revA = device(0x1a86, 0x5722, "USB35INCHIPSV2");
const revB = device(0x1a86, 0x5722, "2017-2-25");
const revC = device(0x1d6b, 0x0106, "20080411");
const asleep = device(0x1a86, 0xca21, "CT88INCH");
const revD = device(0x454d, 0x4e41);
const weAct = device(0x1a86, 0xfe0c, "AB0123");
const usb = device(0x1cbe, 0x0088, "whatever");
const beada = device(0x4e58, 0x1001, "whatever");

describe("matchPanel", () => {
  it.each([
    ["Turing 3.5", revA, { protocol: "revA" }],
    [
      "the serial number of the Turing 3.5 on other USB IDs",
      device(1, 2, "USB35INCHIPSV2"),
      { protocol: "revA" },
    ],
    ["UsbPCMonitor, whose serial number is not known", device(0x1a86, 0x5722, "X"), { protocol: "revA" }],
    ["XuanFang 3.5", revB, { protocol: "revB" }],
    ["Turing 5 asleep", device(0x1a86, 0xca21, "USB7INCH"), { protocol: "revC", asleep: true }],
    [
      "Turing 5 asleep by its serial number alone",
      device(1, 2, "USB7INCH"),
      { protocol: "revC", asleep: true },
    ],
    [
      "Turing 5 asleep, newer, by its serial number alone",
      device(1, 2, "CT50INCH"),
      { protocol: "revC", asleep: true, size: FIVE_INCH },
    ],
    ["a sleeping Rev C by its USB IDs alone", device(0x1a86, 0xca21), { protocol: "revC", asleep: true }],
    [
      "Turing 5 asleep, newer, by its USB IDs alone",
      device(0x1a86, 0xca50),
      { protocol: "revC", asleep: true, size: FIVE_INCH },
    ],
    [
      "a Linux gadget with the IDs of the 2.1",
      device(0x1d6b, 0x0121),
      { protocol: "revC", unsure: true, size: ROUND },
    ],
    ["a Linux gadget with the IDs of the 5", device(0x1d6b, 0x0106), { protocol: "revC", unsure: true }],
    // It has the IDs of the 3.5": only the serial number tells.
    [
      "a sleeping Rev C whose serial number the 2.1, 2.8 and 5 share",
      device(0x1a86, 0x5722, "CT21INCH"),
      { protocol: "revC", asleep: true },
    ],
    [
      "Turing 5 asleep, newer",
      device(0x1a86, 0xca50, "CT50INCH"),
      { protocol: "revC", asleep: true, size: FIVE_INCH },
    ],
    [
      "Turing 8.8 asleep on its own USB IDs",
      device(0x1a86, 0xca88),
      { protocol: "revC", asleep: true, size: BAR },
    ],
    ["Turing 2.1 awake", device(0x1d6b, 0x0121, "20080411"), { protocol: "revC", size: ROUND }],
    ["Turing 8.8 asleep", asleep, { protocol: "revC", asleep: true, size: BAR }],
    ["Turing 5 awake", revC, { protocol: "revC" }],
    ["a Linux gadget", device(0x0525, 0xa4a7), { protocol: "revC", unsure: true }],
    ["Kipye", revD, { protocol: "revD" }],
    ["WeAct 3.5", weAct, { protocol: "weAct" }],
    ["Turing 8.8 on USB", usb, { protocol: "turingUsb", model: TURING_USB_MODELS.get(0x0088) }],
    [
      "Lian Li Square on its USB IDs",
      device(0x1cbe, 0xa034),
      { protocol: "turingUsb", model: TURING_USB_MODELS.get(0xa034) },
    ],
    [
      "Lian Li Universal Screen on its USB IDs",
      device(0x1cbe, 0xa088),
      { protocol: "turingUsb", model: TURING_USB_MODELS.get(0xa088) },
    ],
    ["BeadaPanel", beada, { protocol: "beadaPanel" }],
  ])("recognises %s", (_name, found, expected) => {
    expect(matchPanel(found)).toEqual(expected);
  });

  it.each([
    ["another chip of the same vendor", device(0x1a86, 0x7523)],
    ["half of the USB IDs", device(TURING_IDS.usbVendorId + 1, TURING_IDS.usbProductId)],
    ["a port without USB", port({})],
    ["another product of NXElec", device(0x4e58, 0x1002)],
    ["the WeAct 0.96, which is too small", device(0x1a86, 0xfe0c, "AD0123")],
    ["a USB display that is too small", device(0x1cbe, 0x0005)],
    ["the wireless LCD fan of Lian Li", device(0x1cbe, 0x0006)],
    ["the Flex LCD of Lian Li, not tested upstream", device(0x1cbe, 0xa019)],
  ])("does not take %s for a display", (_name, other) => {
    expect(matchPanel(other)).toBeNull();
  });

  it("lets the user correct a model that its identity does not tell", () => {
    expect(matchPanel(revA, "xuanfang-3.5")).toEqual({ protocol: "revB" });
    expect(matchPanel(revB, "turing-3.5")).toEqual({ protocol: "revA" });
    expect(matchPanel(revC, "turing-2.1")).toEqual({ protocol: "revC", size: ROUND });
    expect(matchPanel(revC, "turing-5")).toEqual({ protocol: "revC", size: FIVE_INCH });
    expect(matchPanel(revC, "turing-8.8")).toEqual({ protocol: "revC", size: BAR });
    // It still has to be woken up.
    expect(matchPanel(asleep, "turing-2.1")).toEqual({ protocol: "revC", asleep: true, size: ROUND });
  });

  it("ignores a model of another family, whose commands the display would not understand", () => {
    const simulated = device(0, 0, simulatedSerialNumber(SIMULATED_DISPLAYS[1]!));
    for (const other of [revA, revD, weAct, usb, beada, simulated]) {
      expect(matchPanel(other, "turing-8.8")).toEqual(matchPanel(other));
    }
    expect(matchPanel(revC, "xuanfang-3.5")).toEqual(matchPanel(revC));
  });

  it("gives a simulated display its own size", () => {
    for (const display of SIMULATED_DISPLAYS) {
      expect(matchPanel(device(0, 0, simulatedSerialNumber(display)))).toEqual({
        protocol: "revA",
        size: display.size,
        ...(display.round ? { round: true } : {}),
      });
    }
  });

  it("recognises a display with every pair of IDs the chooser offers", () => {
    for (const ids of SERIAL_PANEL_IDS) expect(matchPanel(port(ids))).not.toBeNull();
  });
});

describe("supportedPanels", () => {
  it("lists only displays, and the ones that may be something else last", () => {
    const gadget = device(0x1d6b, 0x0121);
    const simulated = device(0, 0, simulatedSerialNumber(SIMULATED_DISPLAYS[0]!));
    expect(supportedPanels([gadget, device(1, 2), revB, simulated, usb])).toEqual([revB, usb, gadget]);
  });
});

describe("isUsbPanel", () => {
  it("tells the displays without a serial port from the others, whose vendors the app may open", () => {
    for (const display of [usb, beada]) {
      expect(isUsbPanel(matchPanel(display)!)).toBe(true);
      expect(USB_PANEL_VENDORS).toContain(display.getInfo().usbVendorId);
    }
    for (const display of [revA, revB, revC, revD, weAct])
      expect(isUsbPanel(matchPanel(display)!)).toBe(false);
  });
});

describe("isUnsupportedPanel", () => {
  it("knows the displays that are too small, and nothing else", () => {
    expect(isUnsupportedPanel(device(0x1a86, 0xfe0c, "AD0123").getInfo())).toBe(true);
    expect(isUnsupportedPanel(device(0x1cbe, 0x0126).getInfo())).toBe(true);
    expect(isUnsupportedPanel({ usbVendorId: 0x1cbe })).toBe(true);
    for (const other of [weAct, usb, beada, revA, device(0x1a86, 0xfe0c), device(1, 2, "AD0123")]) {
      expect(isUnsupportedPanel(other.getInfo())).toBe(false);
    }
  });
});

describe("the dropdown of the models", () => {
  it.each(["../../renderer/index.html", "../../../server/web/index.html"])(
    "lists every model in %s",
    (page) => {
      const html = readFileSync(new URL(page, import.meta.url), "utf8");
      const select = /<select id="display-model".*?<\/select>/s.exec(html)?.[0] ?? "";
      expect(Array.from(select.matchAll(/value="([^"]+)"/g), (option) => option[1])).toEqual([
        ...DISPLAY_MODELS,
      ]);
    },
  );
});

describe("a Rev C panel that was woken up", () => {
  it("is awake only under its second identity", () => {
    expect(isAwakeRevC(matchPanel(revC))).toBe(true);
    expect(isAwakeRevC(matchPanel(asleep))).toBe(false);
    expect(isAwakeRevC(matchPanel(revA))).toBe(false);
    expect(isAwakeRevC(null)).toBe(false);
  });

  it("gets the size it named while it slept, unless it names one itself", () => {
    expect(withKnownSize({ protocol: "revC" }, BAR)).toMatchObject({ size: BAR });
    expect(withKnownSize({ protocol: "revC", size: ROUND }, BAR)).toMatchObject({
      size: ROUND,
    });
    expect(withKnownSize({ protocol: "revC" }, null)).not.toHaveProperty("size");
    expect(withKnownSize({ protocol: "revB" }, BAR)).toEqual({ protocol: "revB" });
  });
});

describe("the HID displays", () => {
  it("are named by exact IDs only, never by a vendor", () => {
    expect(HID_PANEL_IDS.map(({ usbVendorId, usbProductId }) => ({ usbVendorId, usbProductId }))).toEqual([
      { usbVendorId: 0x0416, usbProductId: 0x5302 },
      { usbVendorId: 0x264a, usbProductId: 0x2347 },
      { usbVendorId: 0x2516, usbProductId: 0x023a },
      { usbVendorId: 0x1d6b, usbProductId: 0x0103 },
      { usbVendorId: 0x1b1c, usbProductId: 0x0c39 },
      { usbVendorId: 0x1b1c, usbProductId: 0x0c33 },
      { usbVendorId: 0x1b1c, usbProductId: 0x0c4e },
      { usbVendorId: 0x1b1c, usbProductId: 0x0c43 },
      { usbVendorId: 0x1b1c, usbProductId: 0x0c42 },
      { usbVendorId: 0x1b1c, usbProductId: 0x0c55 },
      { usbVendorId: 0x1b1c, usbProductId: 0x0c57 },
    ]);
    for (const { usbVendorId } of HID_PANEL_IDS) {
      expect(USB_PANEL_VENDORS).not.toContain(usbVendorId);
    }
  });

  it("count as displays without a serial port", () => {
    const panel = { protocol: "trofeo", unsure: true } as const;
    expect(isHidPanel(panel)).toBe(true);
    expect(isUsbPanel(panel)).toBe(true);
    expect(isHidPanel({ protocol: "beadaPanel" })).toBe(false);
  });
});

const usbDevice = (usbVendorId: number, usbProductId: number) => ({
  getInfo: () => ({ usbVendorId, usbProductId }),
});

const namedDevice = (usbVendorId: number, usbProductId: number, productName: string) => ({
  getInfo: () => ({ usbVendorId, usbProductId, productName }),
});

describe("the Trofeo Vision", () => {
  it("is recognised by its exact IDs only, and comes after every sure match", () => {
    expect(matchPanel(usbDevice(0x0416, 0x5302))).toEqual({ protocol: "trofeo", unsure: true });
    expect(matchPanel(usbDevice(0x0416, 0x5302), "turing-8.8")).toEqual(
      matchPanel(usbDevice(0x0416, 0x5302)),
    );
    expect(matchPanel(usbDevice(0x0416, 0x5303))).toBeNull();
    expect(USB_PANEL_VENDORS).not.toContain(0x0416);
  });

  it("has a choice that does nothing to other displays", () => {
    expect(matchPanel(usbDevice(0x1a86, 0x5722), "trofeo-6.86")).toEqual(
      matchPanel(usbDevice(0x1a86, 0x5722)),
    );
  });
});

describe("the Thermaltake 6-inch LCD Panel Kit", () => {
  it("is a sure match by its exact IDs", () => {
    expect(matchPanel(usbDevice(0x264a, 0x2347))).toEqual({ protocol: "thermaltake" });
    expect(matchPanel(usbDevice(0x264a, 0x2346))).toBeNull();
    expect(matchPanel(usbDevice(0x264a, 0x233c))).toBeNull();
  });
});

describe("the Cooler Master Core LCD 6-inch", () => {
  it("is a sure match by its exact IDs", () => {
    expect(matchPanel(usbDevice(0x2516, 0x023a))).toEqual({ protocol: "coolerMaster" });
    expect(matchPanel(usbDevice(0x2516, 0x023b))).toBeNull();
    // Its bootloader shows as 33c3:6677 and is not a display of ours.
    expect(matchPanel(usbDevice(0x33c3, 0x6677))).toBeNull();
  });
});

describe("the AIGO Xingcanchen case screen", () => {
  it("is only taken where the product names AIGO, and comes after every sure match", () => {
    expect(matchPanel(namedDevice(0x1d6b, 0x0103, "Aigo USB Device"))).toEqual({
      protocol: "aigo",
      unsure: true,
    });
    expect(matchPanel(namedDevice(0x1d6b, 0x0103, "AIGO screen"))).toEqual({
      protocol: "aigo",
      unsure: true,
    });
    expect(matchPanel(namedDevice(0x1d6b, 0x0103, "Linux Gadget"))).toBeNull();
    expect(matchPanel(namedDevice(0x1d6b, 0x0103, ""))).toBeNull();
    expect(matchPanel(usbDevice(0x1d6b, 0x0103))).toBeNull();
  });
});

describe("the Corsair LCD caps", () => {
  it.each([
    [0x0c39, 0x40],
    [0x0c33, 0x40],
    [0x0c4e, 0x01],
    [0x0c43, 0x01],
    [0x0c42, 0x00],
    [0x0c55, 0x00],
    [0x0c57, 0x00],
  ] as const)("is a sure match for the cap %i, with its byte 2", (usbProductId, mode) => {
    expect(matchPanel(usbDevice(0x1b1c, usbProductId))).toEqual({
      protocol: "corsair",
      model: { usbProductId, mode },
    });
  });

  it.each([
    ["the pump and fan controllers of the H150i and H100i RGB ELITE", 0x0c37],
    ["the other controller behind corsair-elite-display's list", 0x0c40],
    ["a cap of which no second source knows the protocol", 0x0c53],
    ["the other one of them", 0x0c5b],
    ["a keyboard of the maker", 0x1b3e],
  ] as const)("never takes %s (%#x)", (_name, usbProductId) => {
    expect(matchPanel(usbDevice(0x1b1c, usbProductId))).toBeNull();
    expect(matchPanel(device(0x1b1c, usbProductId))).toBeNull();
  });

  it("does not take the vendor alone, and counts as a display without a serial port", () => {
    expect(matchPanel(device(0x1b1c, 0x0001))).toBeNull();
    expect(matchPanel(usbDevice(0x1b1c, 0x0c39))).not.toBeNull();
    expect(isUsbPanel(matchPanel(usbDevice(0x1b1c, 0x0c39))!)).toBe(true);
    expect(USB_PANEL_VENDORS).not.toContain(0x1b1c);
  });
});
