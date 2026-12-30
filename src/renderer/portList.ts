/**
 * The dropdown with the displays: finds the connected ones, asks again every 3 s while nothing is connected, and connects
 * by itself when a display is there that the user has allowed before.
 */

import { buildPortOptions, portOptionsEqual } from "../shared/display/connectionLogic";
import { describePort, portKey } from "../shared/display/deviceMatcher";
import { connection } from "./connectionMachine";
import { outage } from "./connectionOutage";
import { grantedPanels, HidPort, requestPanel, type DisplayPort } from "./displayPorts";
import { logger, portSelect } from "./elements";
import { handshakeGate } from "./handshakeGate";
import { TROFEO_KEY } from "../shared/display/usb/trofeo";
import { simulatedPorts } from "./simulatedPort";
import { state } from "./state";

/** How often the displays are looked for while none is connected. */
const POLL_INTERVAL_MS = 3000;

/** The simulated displays the dropdown offers (D50): none in a packaged build.
 *  @returns the simulated ports, which come after the granted ones in the dropdown */
function offeredSimulatedPorts(): readonly SerialPort[] {
  return state.simulatedDisplaysEnabled ? simulatedPorts() : [];
}

/** @returns the index that is picked in the dropdown, -1 for the hint */
function pickedIndex(): number {
  const index = portSelect.value === "" ? -1 : Number(portSelect.value);
  return Number.isInteger(index) ? index : -1;
}

/** Whether an attempt the user did not start may go to the display: else it counts as not there.
 *  @param port the display
 *  @returns false for the Trofeo Vision while the gate holds it back: its IDs belong to other devices that a greeting
 *  could restart. AIGO is recognised by its name and greeted safely; the other HID displays are sure matches. */
function mayTryByItself(port: DisplayPort): boolean {
  return (
    !(port instanceof HidPort && port.panel.protocol === "trofeo") || handshakeGate.mayAutoTry(TROFEO_KEY)
  );
}

/** The displays of the dropdown. */
export class PortList {
  /** In the order of the dropdown: the connected displays, then (development builds) the simulated ones. */
  private available: readonly DisplayPort[] = [];
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private refreshing = false;
  private missingApiLogged = false;
  private readonly connect: () => void;

  /** @param connect connects to the picked display, without a click of the user */
  constructor(connect: () => void) {
    this.connect = connect;
  }

  /** @returns true while the displays are looked for again and again */
  get isPolling(): boolean {
    return this.pollTimer !== null;
  }

  /** @returns true when the Web Serial API exists (the missing API is logged once) */
  isSerialAvailable(): boolean {
    if ("serial" in navigator) return true;
    if (!this.missingApiLogged) {
      this.missingApiLogged = true;
      logger.error("Web Serial API unavailable.");
    }
    return false;
  }

  /** Look for connected displays and refresh the port dropdown. Auto-connects
   *  when settings are restored and a previously granted port is present. The
   *  simulated displays of a development build are listed after the granted
   *  ports and never count for the automatic connect. */
  async refresh(): Promise<void> {
    if (this.refreshing || state.lcd) return;
    if (!this.isSerialAvailable()) return;

    this.refreshing = true;
    try {
      const granted = await grantedPanels();
      const picked = this.show(granted);
      const shown = granted.length > 0 ? this.available[Math.max(picked, 0)] : undefined;
      this.connectIfWanted(shown && !mayTryByItself(shown) ? granted.find(mayTryByItself) : shown);
    } catch (e) {
      // The poll repeats every 3 s.
      outage.once("error", `Port query failed: ${e}`);
    } finally {
      this.refreshing = false;
    }
  }

  /** Poll for connected displays every 3 s while not connected. */
  startPolling(): void {
    if (this.pollTimer || state.lcd) return;
    void this.refresh();
    this.pollTimer = setInterval(() => {
      if (state.lcd) this.stopPolling();
      else void this.refresh();
    }, POLL_INTERVAL_MS);
  }

  /** End {@link startPolling}. */
  stopPolling(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
  }

  /** Use the selected, previously granted device or — only from a real user
   *  gesture — let the user grant a port through the Web Serial chooser. Without
   *  a gesture a display the gate holds back counts as not there.
   *  @param viaUserGesture true when the chooser may be opened
   *  @returns the port, or null when none is available
   *  @throws UnsupportedDisplayError when the only display is one that is not supported */
  async choose(viaUserGesture: boolean): Promise<DisplayPort | null> {
    const granted = await grantedPanels();
    const selected = [...granted, ...offeredSimulatedPorts()][pickedIndex()] ?? null;
    if (viaUserGesture) return selected ?? requestPanel();
    if (!selected || mayTryByItself(selected)) return selected;
    const other = granted.find(mayTryByItself) ?? null;
    // The dropdown names the display that is used.
    if (other) {
      this.show(granted);
      portSelect.value = String(granted.indexOf(other));
    }
    return other;
  }

  /** Fill the dropdown and keep the display the user picked, also when it moved to another place in the list.
   *  @param granted the connected displays
   *  @returns the new index of the picked display, -1 when none was picked or it is gone */
  private show(granted: readonly DisplayPort[]): number {
    const simulated = offeredSimulatedPorts();
    const previous = this.available[pickedIndex()];
    const previousKey = previous && portKey(previous);
    this.available = [...granted, ...simulated];
    const picked = previousKey ? this.available.findIndex((port) => portKey(port) === previousKey) : -1;

    const options = buildPortOptions(granted, simulated);
    if (!portOptionsEqual(options, portSelect.options)) {
      portSelect.replaceChildren(
        ...options.map(({ value, text }) => {
          const option = document.createElement("option");
          option.value = value;
          option.textContent = text;
          return option;
        }),
      );
    }

    // Keep the user's pick (a simulated display too); otherwise the first granted port. Without a granted
    // port the hint stays selected, so Connect still opens the chooser.
    if (picked >= 0) portSelect.value = String(picked);
    else if (granted.length > 0) portSelect.value = "0";
    return picked;
  }

  /** Connect without a click: once after the start (needed for the autostart use case), and when a lost display is back.
   *  Only previously granted ports are listed, so no chooser dialog appears.
   *  @param port the display that would be used, undefined without a granted one */
  private connectIfWanted(port: DisplayPort | undefined): void {
    if (port === undefined) return;
    if (state.settingsApplied && connection.claimAutoStart()) {
      this.stopPolling();
      logger.info(`Display found (${describePort(port)}) — connecting automatically.`);
      this.connect();
    } else if (connection.shouldReconnect) {
      // An automatic retry after a USB loss found no device and gave up (the port poll keeps
      // running): the device is back, so reconnect now (connect() cancels any pending retry timer).
      logger.info("The display is back — reconnecting automatically.");
      this.connect();
    }
  }
}
