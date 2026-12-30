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
import { OTHER_DISPLAY, type HandshakeGate } from "../../../src/shared/display/handshakeGate";
import { TROFEO_KEY } from "../../../src/shared/display/usb/trofeo";
import { createSerialDriver, type SerialPanel } from "../../../src/shared/display/panelDrivers";
import {
  isAwakeRevC,
  isHidPanel,
  isUnsupportedPanel,
  isUsbPanel,
  matchPanel,
  supportedPanels,
  withKnownSize,
} from "../../../src/shared/display/panelModels";
import { wakePanel } from "../../../src/shared/display/panelWakeUp";
import type { ConnectionFacts, FoundDisplay } from "../../../src/shared/diagnostics/connectionFacts";
import type { UsbDeviceLike } from "../../../src/shared/display/usb/usbBulkLink";
import { seenDevices, type UsedDevice } from "./seenDevices";
import { openUsbPanel, scanUsbDevices } from "./usbPanel";
import type { UsbDeviceLister, UsbPortEntry } from "./usbPanel";
import { NodeSerialLink } from "./nodeSerialLink";
import type { NodePortFactory } from "./nodeSerialLink";
import { PngFileLink } from "./pngFileLink";
import type { PngFileFs } from "./pngFileLink";
import { lockTtyExclusively } from "./exclusiveLock";
import type { RunProgram } from "./exclusiveLock";
import { DeviceMissingError } from "./serialErrorMap";
import {
  UnrecognisedDisplayError,
  UnsupportedDisplayError,
  type FatalSerialError,
} from "../../../src/shared/display/serialErrors";
import { checkIdentity, isTtyPresent, portOf, scanSerialPorts, ttyOfPath } from "./sysfsPorts";
import type { IdentityFinding, SerialPortEntry, SysfsReader } from "./sysfsPorts";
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
  /** Remembers displays that did not identify themselves; nothing more is sent to them. */
  readonly gate: HandshakeGate;
  /** File access and path of the simulated display's PNG. */
  readonly pngFs: PngFileFs;
  readonly simulatedFile: string;
  readonly log: { info(message: string): void; warn(message: string): void };
  /** Records what was found, for the problem report. */
  readonly facts?: ConnectionFacts;
  readonly sleep?: (ms: number) => Promise<void>;
}

/** A display the container can open: a serial device or a USB device. */
type FoundPanel = (PortLike & { readonly path: string }) | UsbPortEntry;

/**
 * What the problem report says about a display that is about to be opened.
 * @param found the display
 * @param protocol the protocol it is opened with
 * @returns the facts
 */
function foundDisplay(found: FoundPanel, protocol: FoundDisplay["protocol"]): FoundDisplay {
  const { usbVendorId: vendor, usbProductId: product } = found.getInfo();
  return {
    ids: vendor === undefined || product === undefined ? null : { vendor, product },
    way: "device" in found ? (isHidPanel(found.panel) ? "hid" : "usb") : "serial",
    protocol,
  };
}

/**
 * Whether a display that was found is the Trofeo Vision, the only HID display whose greeting is held back by the
 * handshake gate: its IDs belong to other devices that a greeting could restart. AIGO is recognised by its name and
 * greeted safely; the other HID displays are sure matches.
 * @param found the display
 * @returns true for it
 */
function isTrofeo(found: FoundPanel): boolean {
  return "device" in found && isHidPanel(found.panel) && found.panel.protocol === "trofeo";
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
    const found: FoundDisplay = { ids: null, way: "simulated", protocol: "revA" };
    // The same panel for every connection: it keeps its picture over a reconnect, like a real one.
    const link: DisplayLink = {
      createDriver: () => createSerialDriver({ protocol: "revA", size: target.size }, png),
      close: async () => undefined,
    };
    return {
      openLink: async () => {
        options.facts?.found(found);
        return link;
      },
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

  // Note the devices for the problem report. It must not get in the way of connecting.
  const record = (
    serial: readonly SerialPortEntry[],
    usb: readonly UsbDeviceLike[],
    used: UsedDevice | undefined,
  ): void => {
    try {
      options.facts?.seen(seenDevices(serial, usb, used));
    } catch (error) {
      options.log.info(`Display: the devices could not be noted (${errorMessage(error)}).`);
    }
  };

  // The Trofeo Vision is the only HID display that is not opened again after it did not identify itself, and the only
  // one that does not take the place of another display that was in use: both count as not there.
  const mayTry = (found: FoundPanel): boolean => !isTrofeo(found) || options.gate.mayAutoTry(TROFEO_KEY);
  let skipLogged = false;

  // The displays the container can open: serial and USB, the sure matches first.
  const findPanels = async (): Promise<FoundPanel[]> => {
    const entries = scanSerialPorts(options.sysfs);
    const serial = entries
      .filter((entry) => entry.nodeExists)
      .map((entry) => ({ path: entry.path, getInfo: portOf(entry).getInfo }));
    // One list for the displays and for the report; without USB in the container it is empty.
    const usb = await options.usbDevices().catch((): readonly UsbDeviceLike[] => []);
    const panels = supportedPanels<FoundPanel>([...serial, ...(await scanUsbDevices(async () => usb))]);
    record(entries, usb, panels.find(mayTry));
    return panels;
  };

  // Where the display is now: the configured path, or what the search finds.
  const locate = async (): Promise<FoundPanel> => {
    if (target.kind === "auto") {
      const panels = await findPanels();
      const found = panels.find(mayTry);
      const [held] = panels;
      if (!found && held) {
        if (isTrofeo(held) && options.gate.isBlocked(TROFEO_KEY)) {
          options.facts?.found(foundDisplay(held, "trofeo"));
          throw new UnrecognisedDisplayError();
        }
        if (!skipLogged) {
          skipLogged = true;
          options.log.warn(
            `Display: a device with the IDs ${TROFEO_KEY} was skipped, because another display was in use. ` +
              "To use it, change the display model or restart Glimmer.",
          );
        }
      }
      if (!found) throw new DeviceMissingError(new Error("No supported display found in sysfs or on USB."));
      announce(found);
      return found;
    }
    const { path } = target;
    const entries = scanSerialPorts(options.sysfs);
    const finding = checkIdentity(options.sysfs, path, entries);
    record(entries, [], finding.kind === "unknown" ? undefined : { path: finding.entry.path });
    warnIdentity(finding, path);
    if (finding.kind === "unknown") return { path, getInfo: () => ({}) };
    const { getInfo } = portOf(finding.entry);
    if (isUnsupportedPanel(getInfo())) {
      options.facts?.found(foundDisplay({ path, getInfo }, null));
      throw new UnsupportedDisplayError();
    }
    if (finding.kind === "panel") announce({ getInfo });
    return { path, getInfo };
  };

  // Wake a panel that sleeps; it comes back under another name.
  const wake = async (path: string, wait: (ms: number) => Promise<void>): Promise<FoundPanel> => {
    options.log.info("Display: it sleeps, waking it up.");
    // The device that sleeps can stay visible while the panel is awake: one that is there already is the right one.
    const awake = await wakePanel<FoundPanel>({
      knock: async () => {
        const link = await NodeSerialLink.open(options.portFactory, {
          path,
          rtscts: false,
          onLost: () => undefined,
        });
        await link.close();
      },
      findAwake: async () => (await findPanels()).find((panel) => isAwakeRevC(matchPanel(panel))) ?? null,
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

  // What the gate is told once the display answered: the Trofeo Vision by its own key, every other display as the one in use.
  const identifying = (link: DisplayLink, trofeo: boolean): DisplayLink => ({
    ...link,
    identified: () => options.gate.connected(trofeo ? TROFEO_KEY : OTHER_DISPLAY),
  });

  return {
    openLink: async (onLost, wait = sleep) => {
      let found = await locate();
      let panel = matchPanel(found, options.model());
      if (panel?.protocol === "revC" && panel.asleep && "path" in found) {
        wokenSize = panel.size;
        // Before waking too: that takes seconds and may fail.
        options.facts?.found(foundDisplay(found, panel.protocol));
        found = await wake(found.path, wait);
        panel = matchPanel(found, options.model());
      }
      // Not for a device sysfs does not know: it must not replace the display of before while that one is gone.
      if (panel) options.facts?.found(foundDisplay(found, panel.protocol));
      if ("device" in found) {
        const { device, panel: usbPanel } = found;
        const { gate, usbDevices: list } = options;
        return identifying(
          await openUsbPanel({ device, panel: usbPanel, list, gate, onLost }),
          isTrofeo(found),
        );
      }
      // A device sysfs does not know is tried as the 3.5" panel, which it was before there were others.
      if (!panel) {
        const link = await openSerial(found.path, { protocol: "revA" }, onLost);
        options.facts?.found(foundDisplay(found, "revA"));
        return identifying(link, false);
      }
      if (isUsbPanel(panel)) throw new UnsupportedDisplayError();
      const { size } = withKnownSize(panel, wokenSize);
      const serialPanel = { protocol: panel.protocol, ...(size ? { size } : {}) };
      return identifying(await openSerial(found.path, serialPanel, onLost), false);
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
