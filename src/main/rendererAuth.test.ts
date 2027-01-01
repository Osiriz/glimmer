import type { BrowserWindow, WebContents } from "electron";
import { describe, expect, it } from "vitest";
import { isAppDeviceAllowed, isAppPermissionAllowed, isMainRenderer } from "./rendererAuth";

function fakeWebContents(id: number): WebContents {
  return { id } as unknown as WebContents;
}

function fakeWindow(webContents: WebContents): BrowserWindow {
  return { webContents, isDestroyed: () => false } as unknown as BrowserWindow;
}

describe("isMainRenderer", () => {
  it("returns true when the sender is the main window's webContents", () => {
    const sender = fakeWebContents(1);
    const mainWindow = fakeWindow(sender);
    expect(isMainRenderer(mainWindow, sender)).toBe(true);
  });

  it("returns false when the sender is a different webContents", () => {
    const sender = fakeWebContents(2);
    const other = fakeWebContents(3);
    const mainWindow = fakeWindow(other);
    expect(isMainRenderer(mainWindow, sender)).toBe(false);
  });

  it("returns false when there is no main window", () => {
    expect(isMainRenderer(null, fakeWebContents(1))).toBe(false);
  });

  it("returns false when the main window is destroyed", () => {
    const sender = fakeWebContents(1);
    const mainWindow = {
      webContents: sender,
      isDestroyed: () => true,
    } as unknown as BrowserWindow;
    expect(isMainRenderer(mainWindow, sender)).toBe(false);
  });
});

describe("isAppPermissionAllowed", () => {
  it.each(["serial", "usb", "hid"])("allows %s for the main renderer only", (permission) => {
    expect(isAppPermissionAllowed(permission, true)).toBe(true);
    expect(isAppPermissionAllowed(permission, false)).toBe(false);
  });

  it("denies every other permission, even for the main renderer", () => {
    for (const permission of ["media", "display-capture", "geolocation", "notifications", "openExternal"]) {
      expect(isAppPermissionAllowed(permission, true)).toBe(false);
    }
  });
});

const hid = (device: object) => isAppDeviceAllowed({ deviceType: "hid", device });

describe("isAppDeviceAllowed", () => {
  it("shows every serial port, but of the USB devices only the displays", () => {
    expect(isAppDeviceAllowed({ deviceType: "serial", device: {} })).toBe(true);
    expect(isAppDeviceAllowed({ deviceType: "usb", device: { vendorId: 0x1cbe } })).toBe(true);
    expect(isAppDeviceAllowed({ deviceType: "usb", device: { vendorId: 0x4e58 } })).toBe(true);
    expect(isAppDeviceAllowed({ deviceType: "usb", device: { vendorId: 0x046d } })).toBe(false);
    expect(isAppDeviceAllowed({ deviceType: "usb", device: {} })).toBe(false);
    expect(isAppDeviceAllowed({ deviceType: "hid", device: { vendorId: 0x1cbe } })).toBe(false);
    // A kind of device the app does not use, whatever its vendor.
    expect(isAppDeviceAllowed({ deviceType: "bluetooth", device: { vendorId: 0x1cbe } })).toBe(false);
  });

  it("allows exactly the one pair of IDs of the HID display", () => {
    expect(hid({ vendorId: 0x0416, productId: 0x5302 })).toBe(true);
    expect(hid({ vendorId: 0x0416, productId: 0x5303 })).toBe(false);
    expect(hid({ vendorId: 0x0417, productId: 0x5302 })).toBe(false);
    expect(hid({ vendorId: 0x0416 })).toBe(false);
    expect(hid({ productId: 0x5302 })).toBe(false);
    expect(isAppDeviceAllowed({ deviceType: "usb", device: { vendorId: 0x0416, productId: 0x5302 } })).toBe(
      false,
    );
  });
});
