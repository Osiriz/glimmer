/**
 * Entry of the server process (`node dist/server.mjs`): wires the process to {@link startServer}.
 * Everything with a decision in it lives in main.ts and is tested there.
 */

import { execFile } from "node:child_process";
import * as nodeFs from "node:fs";
import * as fs from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { hostname, release } from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { SerialPort } from "serialport";
import { usb } from "usb";
import { Logger } from "../../src/shared/diagnostics/logger";
import { programRunner } from "./display/exclusiveLock";
import { nodeSysfs } from "./display/nodeSysfs";
import { createRecentLog } from "./log/recentLog";
import { createLineSink } from "./log/stdoutSink";
import type { WebAssets } from "./http/httpServer";
import { startServer } from "./main";
import { DEV_VERSION } from "./serverDeps";
import { launchCardBrowser, launchWebsiteBrowser } from "./render/chromiumBrowser";
import { outputRunner } from "./sensors/readers/nvidiaSmi";
import { errorMessage } from "../../src/shared/diagnostics/errorMessage";
import type { UsbDeviceLike } from "../../src/shared/display/usb/usbBulkLink";

/** Set by scripts/build.mjs from package.json. */
declare const GLIMMER_SERVER_VERSION: string | undefined;

/**
 * Read the files of the configuration page and of its login window, built next to this bundle (scripts/build.mjs).
 * @param dir the folder `dist/web`
 * @returns the files as text
 */
function readWebAssets(dir: string): WebAssets {
  const read = (name: string): string => nodeFs.readFileSync(path.join(dir, name), "utf8");
  return {
    html: read("index.html"),
    script: read("web.js"),
    styles: read("web.css"),
    loginHtml: read("login.html"),
    loginScript: read("login.js"),
  };
}

// Files the server creates are private: the data folder holds the encrypted secrets.
process.umask(0o077);

const logger = new Logger();
logger.addSink(createLineSink((line) => process.stdout.write(line)));
const recentLog = createRecentLog();
logger.addSink(recentLog.sink);

process.on("unhandledRejection", (reason) => {
  logger.error(
    `Unhandled rejection: ${reason instanceof Error ? (reason.stack ?? reason.message) : String(reason)}`,
  );
});
process.on("uncaughtException", (error) => {
  logger.error(`Uncaught exception: ${error.stack ?? error.message}`);
  process.exit(1);
});

startServer({
  env: process.env,
  logger,
  recentLog: () => recentLog.text(),
  system: `${process.platform} ${release()} ${process.arch}`,
  fs,
  startupFs: nodeFs,
  fetchFn: (url, init) => fetch(url, init),
  randomBytes,
  version: typeof GLIMMER_SERVER_VERSION === "string" ? GLIMMER_SERVER_VERSION : DEV_VERSION,
  onSignal: (signal, handler) => process.once(signal, handler),
  exit: (code) => process.exit(code),
  portFactory: (options) => new SerialPort(options),
  // The package types its devices with the browser's own `USBDevice`, which a Node project does not have.
  usbDevices: async () => (await usb.getDevices()) as unknown as UsbDeviceLike[],
  runProgram: programRunner(execFile),
  sysfs: nodeSysfs,
  statfs: (file) => {
    try {
      return nodeFs.statfsSync(file);
    } catch {
      return null;
    }
  },
  runForOutput: outputRunner(execFile),
  now: () => performance.now(),
  wallClock: () => Date.now(),
  hostname,
  launchBrowser: launchCardBrowser,
  launchWebsite: launchWebsiteBrowser,
  galleryFs: fs,
  // The card pages and the configuration page are built next to this bundle (scripts/build.mjs).
  templatesDir: path.join(path.dirname(fileURLToPath(import.meta.url)), "templates"),
  webAssets: readWebAssets(path.join(path.dirname(fileURLToPath(import.meta.url)), "web")),
}).catch((error: unknown) => {
  // A plain Error says what is wrong with the setup; anything else is a bug, which needs its stack.
  const bug = error instanceof Error && error.name !== "Error";
  logger.error(`The server could not start: ${bug ? (error.stack ?? error.message) : errorMessage(error)}`);
  process.exit(1);
});
