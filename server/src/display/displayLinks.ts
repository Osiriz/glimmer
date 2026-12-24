/**
 * The transport of the configured display, ready for the connection lifecycle:
 *
 * - a device path: node-serialport with lock and flow control; before every open the identity in sysfs tells the protocol,
 *   and a warning says when the path is no display (or when the display is visible under a name the container cannot open);
 * - `auto`: the display is looked up before every open, among the serial devices in sysfs and the USB devices (variant B).
 *   Only this finds the USB displays and the ones that become another device when they wake up (Rev C);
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
import type { DisplayLink } from "../engine/connectionLifecycle";
import { describePort, type PortLike } from "../../../src/shared/display/deviceMatcher";
import type { DisplayModel } from "../../../src/shared/display/displayModels";
import type { DisplaySize } from "../../../src/shared/display/panelDriver";
import { createSerialDriver, type SerialPanel } from "../../../src/shared/display/panelDrivers";
import {
  isAwakeRevC,
  isUnsupportedPanel,
  matchPanel,
  supportedPanels,
  withWokenSize,
} from "../../../src/shared/display/panelModels";
import { wakePanel } from "../../../src/shared/display/panelWakeUp";
import { openUsbPanel, scanUsbDevices } from "./usbPanel";
import type { UsbDeviceLister, UsbPortEntry } from "./usbPanel";
import { NodeSerialLink } from "./nodeSerialLink";
import type { NodePortFactory } from "./nodeSerialLink";
import { PngFileLink } from "./pngFileLink";
import type { PngFileFs } from "./pngFileLink";
import { lockTtyExclusively } from "./exclusiveLock";
import type { RunProgram } from "./exclusiveLock";
import { DeviceMissingError } from "./serialErrorMap";
import { UnsupportedDisplayError, type FatalSerialError } from "../../../src/shared/display/serialErrors";
import { checkIdentity, isTtyPresent, portOf, scanSerialPorts, ttyOfPath } from "./sysfsPorts";
import type { IdentityFinding, SysfsReader } from "./sysfsPorts";
import { errorMessage } from "../../../src/shared/diagnostics/errorMessage";

/** How long the panel may take to leave sysfs after a reset, and how often it is looked at. */
const RESET_WATCH_MS = 3000;
const RESET_WATCH_INTERVAL_MS = 100;

/** The transport, as the lifecycle and the status page need it. */
export interface DisplayLinks {
  readonly openLink: (
    onLost: (error: FatalSerialError) => void,
    wait?: (ms: number) => Promise<void>,
  ) => Promise<DisplayLink>;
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
  /** Lists the USB devices, for `auto`. */
  readonly usbDevices: UsbDeviceLister;
  /** The display model of the settings. */
  readonly model: () => DisplayModel;
  /** File access and path of the simulated display's PNG. */
  readonly pngFs: PngFileFs;
  readonly simulatedFile: string;
  readonly log: { info(message: string): void; warn(message: string): void };
  readonly sleep?: (ms: number) => Promise<void>;
}

/** A display the container can open: a serial device or a USB device. */
type FoundPanel = (PortLike & { readonly path: string }) | UsbPortEntry;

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
      createDriver: () => createSerialDriver({ protocol: "revA", size: target.size }, png),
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
  let lastLockWarning: string | null = null;
  /** The size a sleeping Rev C panel named: awake it does not name it any more. */
  let wokenSize: DisplaySize | undefined;
  const once = { shown: "", warned: "" };

  // Log which display was found, once for each.
  const announce = (port: PortLike): void => {
    const text = describePort(port);
    if (text !== once.shown) options.log.info(`Display: found ${text}.`);
    once.shown = text;
  };

  // Warn when the configured path is no display, once for each reason.
  const warnIdentity = (finding: IdentityFinding, path: string): void => {
    let warning = "";
    if (finding.kind === "otherDevice") {
      warning = `${path} is not a supported display.`;
      if (finding.panel && !finding.panel.nodeExists) {
        warning += ` The display is visible as ${finding.panel.path}, which this container cannot open: map that device, or restart the container if it was renamed.`;
      } else if (finding.panel) {
        warning += ` The display is ${finding.panel.path}: set DISPLAY_PATH to it.`;
      }
    }
    if (warning !== "" && warning !== once.warned) options.log.warn(`Display: ${warning}`);
    once.warned = warning;
  };

  // The displays the container can open: serial and USB, the sure matches first.
  const findPanels = async (): Promise<FoundPanel[]> => {
    const serial = scanSerialPorts(options.sysfs)
      .filter((entry) => entry.nodeExists)
      .map((entry) => ({ path: entry.path, getInfo: portOf(entry).getInfo }));
    return supportedPanels<FoundPanel>([...serial, ...(await scanUsbDevices(options.usbDevices))]);
  };

  // Where the display is now: the configured path, or what the search finds.
  const locate = async (): Promise<FoundPanel> => {
    if (target.kind === "auto") {
      const [found] = await findPanels();
      if (!found) throw new DeviceMissingError(new Error("No supported display found in sysfs or on USB."));
      announce(found);
      return found;
    }
    const { path } = target;
    const finding = checkIdentity(options.sysfs, path);
    warnIdentity(finding, path);
    if (finding.kind === "unknown") return { path, getInfo: () => ({}) };
    const { getInfo } = portOf(finding.entry);
    if (isUnsupportedPanel(getInfo())) throw new UnsupportedDisplayError();
    if (finding.kind === "panel") announce({ getInfo });
    return { path, getInfo };
  };

  const awakePanels = async () =>
    (await findPanels()).flatMap((panel) =>
      "path" in panel && isAwakeRevC(matchPanel(panel)) ? [panel] : [],
    );

  // Wake a panel that sleeps; it comes back under another name.
  const wake = async (path: string, wait: (ms: number) => Promise<void>): Promise<FoundPanel> => {
    options.log.info("Display: it sleeps, waking it up.");
    // Another device that looks like an awake panel is not the one that is being woken up.
    const before = new Set((await awakePanels()).map((panel) => panel.path));
    const awake = await wakePanel<FoundPanel>({
      knock: async () => {
        const link = await NodeSerialLink.open(options.portFactory, {
          path,
          rtscts: false,
          onLost: () => undefined,
        });
        await link.close();
      },
      findAwake: async () => (await awakePanels()).find((panel) => !before.has(panel.path)) ?? null,
      sleep: wait,
    });
    if (awake) return awake;
    throw new DeviceMissingError(
      new Error(
        "The display did not wake up. Awake it is another device: it needs DISPLAY_PATH=auto and /dev in the container.",
      ),
    );
  };

  // Open the serial port of a panel and reserve it.
  const openSerial = async (
    path: string,
    panel: SerialPanel,
    onLost: (error: FatalSerialError) => void,
  ): Promise<DisplayLink> => {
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
    return { createDriver: () => createSerialDriver(panel, link), close: () => link.close() };
  };

  return {
    openLink: async (onLost, wait = sleep) => {
      let found = await locate();
      let panel = matchPanel(found, options.model());
      if (panel?.protocol === "revC" && panel.asleep && "path" in found) {
        wokenSize = panel.size;
        found = await wake(found.path, wait);
        panel = matchPanel(found, options.model());
      }
      if ("device" in found) {
        return openUsbPanel({ device: found.device, model: found.model, list: options.usbDevices, onLost });
      }
      // A device sysfs does not know is tried as the 3.5" panel, which it was before there were others.
      if (!panel) return openSerial(found.path, { protocol: "revA" }, onLost);
      if (panel.protocol === "turingUsb") throw new UnsupportedDisplayError();
      const { size } = withWokenSize(panel, wokenSize);
      return openSerial(found.path, { protocol: panel.protocol, ...(size ? { size } : {}) }, onLost);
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
    description: target.kind === "auto" ? "auto" : target.path,
    start: () => undefined,
    close: async () => undefined,
  };
}
