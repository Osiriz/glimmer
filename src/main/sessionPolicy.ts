/**
 * Permission policy of the two Electron sessions: the main window's default
 * session (serial and USB displays for the main renderer only) and the isolated website session
 * (nothing at all).
 */

import { app, session } from "electron";
import type { WebContents } from "electron";
import { isAppDeviceAllowed, isAppPermissionAllowed } from "./rendererAuth";

/** Name of the persistent partition of the embedded website. */
export const WEBSITE_PARTITION = "persist:turing-screen-website";

/**
 * Allow the main renderer to talk to the display: a serial device or one of the known USB displays.
 *
 * The permission CHECK handler scopes serial permission to the main renderer's
 * webContents; the DEVICE handler must simply accept serial devices and the USB displays, otherwise
 * already granted devices become invisible to getPorts(). Note: the device
 * handler must NOT compare against new URL(...).origin — for file:// pages
 * Chromium reports an opaque origin serialization, so the strict equality
 * would never hold and every granted device would be hidden (empty dropdown).
 * The request handler is needed too: without one Electron grants permission
 * REQUESTS (camera, microphone, notifications, ...) by default; the check
 * handler alone covers only synchronous checks.
 * @param getMainContents the webContents of the current main window (null when none)
 */
export function applyMainSessionPolicy(getMainContents: () => WebContents | null): void {
  const isMain = (contents: WebContents | null): boolean =>
    contents !== null && contents === getMainContents();
  session.defaultSession.setPermissionCheckHandler((webContents, permission) =>
    isAppPermissionAllowed(permission, isMain(webContents)),
  );
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    callback(isAppPermissionAllowed(permission, isMain(webContents)));
  });
  session.defaultSession.setDevicePermissionHandler(isAppDeviceAllowed);
}

/**
 * Isolate the embedded website's session: no permissions, no serial, no device
 * access. The "persist:" prefix keeps cookies/localStorage (e.g. a website
 * login) across app restarts.
 */
export function applyWebsiteSessionPolicy(): void {
  const websiteSession = session.fromPartition(WEBSITE_PARTITION);
  // Deny everything for the remote website: checks, requests (camera,
  // microphone, geolocation, notifications, openExternal, ...) and devices.
  // Without a request handler Electron would auto-grant permission requests.
  websiteSession.setPermissionCheckHandler(() => false);
  websiteSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  websiteSession.setDevicePermissionHandler(() => false);
  // A page-triggered download would open a save dialog on a possibly hidden window.
  websiteSession.on("will-download", (event) => event.preventDefault());
}

/**
 * Give no website a client certificate. Without a handler Electron sends the first certificate of the Windows store
 * that fits, which would identify the user to any page that asks.
 */
export function refuseClientCertificates(): void {
  app.on("select-client-certificate", (event, _webContents, _url, _certificates, callback) => {
    event.preventDefault();
    callback();
  });
}
