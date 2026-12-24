/**
 * The transport of the configured display, ready for the connection lifecycle:
 *
 * - a device path: node-serialport with lock and flow control; before every open the identity check of sysfs warns
 *   when the path is not the panel, refuses a rev B panel (and warns when the panel is visible under a name the container cannot open);
 * - `auto`: the panel's path is looked up in sysfs before every open (variant B);
 * - `simulated:<inches>`: one simulated panel for the server's whole run, which writes its picture into a PNG file
 *   (D50). It never gets a reset (D50) and has no bus to watch.
 *
 * Right after a real port opened, it is put into exclusive mode (`TIOCEXCL`, exclusiveLock.ts): serialport's own lock
 * does not reach another container, the exclusive mode does. A failure is logged and the display keeps running.
 *
 * After a reset of a real panel `watchReset` watches sysfs: a working panel leaves it within about 2 s, a hung one
 * stays. The check gives up after 3 s.
 */

import { describeSimulatedDisplay } from "../../../src/shared/display/simulatedDisplay";
import type { DisplayTarget } from "../config/displayTarget";
import type { DisplayLink, LifecycleDeps } from "../engine/connectionLifecycle";
import { NodeSerialLink } from "./nodeSerialLink";
import type { NodePortFactory } from "./nodeSerialLink";
import { PngFileLink } from "./pngFileLink";
import type { PngFileFs } from "./pngFileLink";
import { lockTtyExclusively } from "./exclusiveLock";
import type { RunProgram } from "./exclusiveLock";
import { DeviceMissingError } from "./serialErrorMap";
import { UnsupportedDisplayError } from "../../../src/shared/display/serialErrors";
import { checkIdentity, findTuringPath, isTtyPresent, ttyOfPath } from "./sysfsPorts";
import type { SysfsReader } from "./sysfsPorts";
import { errorMessage } from "../../../src/shared/diagnostics/errorMessage";

/** How long the panel may take to leave sysfs after a reset, and how often it is looked at. */
const RESET_WATCH_MS = 3000;
const RESET_WATCH_INTERVAL_MS = 100;

/** The transport, as the lifecycle and the status page need it. */
export interface DisplayLinks {
  readonly openLink: LifecycleDeps["openLink"];
  /** Absent for the simulated display (no bus). */
  readonly watchReset?: () => Promise<boolean>;
  /** Whether the first connection starts with a reset (never for the simulated display, D50). */
  readonly resetOnStartup: boolean;
  /** Where the display is, for the status page and the log. */
  readonly description: string;
  /** Start what runs in the background (the PNG writer of the simulated display). */
  start(): void;
  /** Stop it again (the last picture is written). */
  close(): Promise<void>;
}

/** What the transport is built from. */
export interface DisplayLinksOptions {
  readonly target: DisplayTarget;
  /** Hardware flow control (`SERIAL_RTSCTS`, `auto` already turned into on). */
  readonly rtscts: boolean;
  /** `RESET_ON_STARTUP`. */
  readonly resetOnStartup: boolean;
  readonly portFactory: NodePortFactory;
  /** Runs the helper that puts the tty into exclusive mode. */
  readonly runProgram: RunProgram;
  readonly sysfs: SysfsReader;
  /** File access and path of the simulated display's PNG. */
  readonly pngFs: PngFileFs;
  readonly simulatedFile: string;
  readonly log: { warn(message: string): void };
  readonly sleep?: (ms: number) => Promise<void>;
}

/**
 * Build the transport of the configured display.
 * @param options the target, serial settings, sysfs access and logger
 * @returns the transport
 */
export function createDisplayLinks(options: DisplayLinksOptions): DisplayLinks {
  const { target } = options;
  if (target.kind === "simulated") {
    const png = new PngFileLink({
      size: target.size,
      file: options.simulatedFile,
      fs: options.pngFs,
      onError: (error) =>
        options.log.warn(`Simulated display: the picture could not be written (${errorMessage(error)}).`),
    });
    // The same panel for every connection: it keeps its picture over a reconnect, like a real one.
    const link: DisplayLink = {
      write: (data) => png.write(data),
      drain: () => png.drain(),
      close: async () => undefined,
    };
    return {
      openLink: async () => link,
      resetOnStartup: false,
      description: `${describeSimulatedDisplay({ inches: target.inches, size: target.size })}, picture in ${options.simulatedFile}`,
      start: () => png.start(),
      close: () => png.stop(),
    };
  }

  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let lastTty: string | null = null;
  let lastIdentityWarning: string | null = null;
  let lastLockWarning: string | null = null;
  const checkPath = (path: string): void => {
    const finding = checkIdentity(options.sysfs, path);
    if (finding.kind === "revB") throw new UnsupportedDisplayError();
    let warning: string | null = null;
    if (finding.kind === "otherDevice") {
      warning = `${path} is not the Turing display.`;
      if (finding.panel && !finding.panel.nodeExists) {
        warning += ` The display is visible as ${finding.panel.path}, which this container cannot open: map that device, or restart the container if it was renamed.`;
      } else if (finding.panel) {
        warning += ` The display is ${finding.panel.path}: set DISPLAY_PATH to it.`;
      }
    }
    if (warning !== null && warning !== lastIdentityWarning) options.log.warn(`Display: ${warning}`);
    lastIdentityWarning = warning;
  };

  return {
    openLink: async (onLost) => {
      const path = target.kind === "auto" ? findTuringPath(options.sysfs) : target.path;
      if (path === null) throw new DeviceMissingError(new Error("No Turing display found in sysfs."));
      if (target.kind === "serial") checkPath(path);
      lastTty = ttyOfPath(options.sysfs, path);
      const link = await NodeSerialLink.open(options.portFactory, { path, rtscts: options.rtscts, onLost });
      const lock = await lockTtyExclusively(options.runProgram, path);
      const warning = lock.ok ? null : lock.reason;
      if (warning !== null && warning !== lastLockWarning) {
        options.log.warn(
          `Display: the port could not be reserved (${warning}); another program could open it too.`,
        );
      }
      lastLockWarning = warning;
      return link;
    },
    watchReset: async () => {
      const tty = lastTty;
      // Without a known tty there is nothing to watch: the reset is trusted.
      if (tty === null) return true;
      for (let waited = 0; waited < RESET_WATCH_MS; waited += RESET_WATCH_INTERVAL_MS) {
        if (!isTtyPresent(options.sysfs, tty)) return true;
        await sleep(RESET_WATCH_INTERVAL_MS);
      }
      return !isTtyPresent(options.sysfs, tty);
    },
    resetOnStartup: options.resetOnStartup,
    description: target.kind === "auto" ? "auto (found in sysfs)" : target.path,
    start: () => undefined,
    close: async () => undefined,
  };
}
