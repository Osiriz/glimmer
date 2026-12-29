/** What the renderer of the main window may do: the checks that need to know Electron's windows. */

import type { BrowserWindow } from "electron";
import { USB_PANEL_VENDORS } from "../shared/display/panelModels";

/** True when the IPC sender is the main window's renderer. Every privileged IPC
 *  channel must pass this check so no other webContents (webview guests, future
 *  windows) can drive privileged handlers.
 *  @param mainWindow the current main BrowserWindow (may be null/not ready)
 *  @param sender the webContents of the IPC sender
 *  @returns true when the sender is the main window's renderer */
export function isMainRenderer(mainWindow: BrowserWindow | null, sender: unknown): boolean {
  return Boolean(mainWindow && !mainWindow.isDestroyed() && sender === mainWindow.webContents);
}

/** Permission policy for the app's own session: only Web Serial and WebUSB (the
 *  displays), and only for the main renderer. Everything else (camera, microphone, geolocation,
 *  notifications, clipboard, openExternal, ...) is denied.
 *  @param permission the requested/checked permission name
 *  @param fromMainRenderer whether the requester is the main renderer
 *  @returns true when the permission may be granted */
export function isAppPermissionAllowed(permission: string, fromMainRenderer: boolean): boolean {
  return (permission === "serial" || permission === "usb") && fromMainRenderer;
}

/** Which devices the app's own session sees: serial ports, because the renderer finds the displays among them itself, and
 *  of the USB devices only those of the vendors of the USB displays.
 *  @param details the device Electron asks about
 *  @param details.deviceType the kind of the device ("serial", "usb", "hid")
 *  @param details.device the device itself
 *  @returns true when the renderer may use the device */
export function isAppDeviceAllowed(details: { deviceType: string; device: object }): boolean {
  if (details.deviceType === "serial") return true;
  const { device } = details;
  return (
    details.deviceType === "usb" &&
    "vendorId" in device &&
    USB_PANEL_VENDORS.some((vendor) => vendor === device.vendorId)
  );
}
