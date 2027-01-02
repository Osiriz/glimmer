/**
 * The lifecycle of the connection to the display (Web Serial and WebUSB): connect, disconnect, automatic reconnect with
 * exponential backoff and the display initialization. In which phase the connection is, and what may happen in it, is
 * decided in connectionMachine.ts; the dropdown with the displays is portList.ts, the display in the window
 * connectionPanel.ts, and the session on the wire serialSession.ts.
 */

import type { PanelDriver } from "../shared/display/panelDriver";
import { describePort, portKey } from "../shared/display/deviceMatcher";
import { nextReconnectDelayMs } from "../shared/display/reconnectPolicy";
import { connectFailureOf, isPortChooserDismissed } from "../shared/display/serialErrors";
import { simulatedDisplayOf } from "../shared/display/simulatedDisplay";
import { applyOrientation } from "./applyOrientation";
import { connectionFacts } from "./connectionFacts";
import { connection, type ConnectAttempt } from "./connectionMachine";
import { outage } from "./connectionOutage";
import { handshakeGate } from "./handshakeGate";
import { OTHER_DISPLAY } from "../shared/display/handshakeGate";
import { TROFEO_KEY } from "../shared/display/usb/trofeo";
import { drawConnection, showCapabilities } from "./connectionPanel";
import type { ConnectionView } from "./connectionView";
import {
  awakePort,
  foundDisplayOf,
  HidPort,
  panelOf,
  seenDevices,
  waitForReappearedPort,
  type DisplayPort,
} from "./displayPorts";
import { runInitSequence } from "../shared/display/initSequence";
import { BRIGHTNESS_MAX, screenModeTitle } from "../shared/settings";
import { brightnessRange, logger } from "./elements";
import { applyLeds } from "./leds";
import { PortList } from "./portList";
import { reconnectTimer } from "./reconnectTimer";
import { startSavedContent } from "./savedContent";
import { renderDiff, resetPixelDiff } from "./scene";
import { applyMediaplayerPriority } from "../sources/mediaplayer/options/priority";
import { state } from "./state";
import { attachDisconnectListener, closeSession, openSession } from "./serialSession";
import { startAnimation } from "./loop";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Pause between `screenOff` and closing the port (the server waits as long). */
const SCREEN_OFF_WAIT_MS = 50;

/** The displays the window can connect to; it connects by itself through here. */
export const portList = new PortList(() => void connect());

/** The last attempt met a display that did not identify itself; picking its model tries again. */
let unrecognised = false;

/** Show the state of the connection. The displays are only looked for while none is connected.
 *  @param view the connection view to show */
function showConnection(view: ConnectionView): void {
  drawConnection(view);
  if (view.kind === "connected") portList.stopPolling();
  else if (view.kind === "idle") portList.startPolling();
}

/** Schedule the next automatic connect attempt with exponential backoff.
 *  @param label log prefix describing the attempt kind */
function scheduleReconnect(label: string): void {
  const delay = nextReconnectDelayMs(connection.reconnectAttempts);
  connection.retryScheduled();
  logger.info(`${label} in ${Math.round(delay / 1000)} s (attempt ${connection.reconnectAttempts}).`);
  reconnectTimer.start(delay, () => {
    if (connection.shouldReconnect) void connect();
  });
}

/**
 * The USB link dropped unexpectedly (unplug, reset, driver restart). If the
 * user still wants a connection, tear down the serial session and schedule an
 * automatic reconnect with exponential backoff.
 *
 * While a connect attempt is in flight it owns the session: a loss during the
 * attempt surfaces there as a failed write/open, and its catch path cleans up
 * and schedules the retry. Tearing down concurrently would pull the session
 * out from under the running init sequence.
 * @param reason human-readable cause of the connection loss
 */
function handleConnectionLoss(reason: string): void {
  if (!connection.beginLoss()) return;
  connectionFacts.lost();
  outage.lost(reason, connectionFacts.label());
  // Schedule only after the teardown: a retry timer that fires earlier would find the connection still
  // closing and silently drop the reconnect.
  lossTeardown = teardownSerial().finally(() => {
    lossTeardown = null;
  });
  void lossTeardown.then(() => {
    if (!connection.wanted) return;
    scheduleReconnect("Next reconnect attempt");
    // Not when the port poll has started an attempt already, or the computer goes to sleep.
    if (connection.shouldReconnect) showConnection({ kind: "reconnecting" });
  });
}

/** The teardown after a connection loss that is running right now, if any (disconnect() waits for it). */
let lossTeardown: Promise<void> | null = null;

/** Log a step of closing the session that failed, once per outage: a panel that is gone fails with every retry.
 *  @param what the step
 *  @param error why it failed */
function noteCloseFailure(what: string, error: unknown): void {
  outage.once("warn", `${what} failed: ${error}`);
}

/** Tear down the serial session without changing the connected UI state yet
 *  (used by handleConnectionLoss; disconnect() covers the UI transition). */
async function teardownSerial(): Promise<void> {
  await closeSession(noteCloseFailure);
  connection.ended();
  showConnection({ kind: "idle" });
  logger.info("Disconnected (waiting for the device).");
}

/** USB "disconnect" listener for the connected port. */
function onPortDisconnect(): void {
  handleConnectionLoss("USB disconnected (disconnect event)");
}

/** Whether a port is the Trofeo Vision, the only HID display whose greeting is held back by the handshake gate: its IDs
 *  belong to other devices that a greeting could restart. AIGO is recognised by its name and greeted safely.
 *  @param port the display
 *  @returns true for it */
function isTrofeo(port: DisplayPort): port is HidPort {
  return port instanceof HidPort && port.panel.protocol === "trofeo";
}

/** A connect attempt is running: cancel a pending retry and the port polling. */
function enterConnectingState(): void {
  reconnectTimer.cancel();
  portList.stopPolling();
  showConnection({ kind: "connecting" });
}

/** An automatic attempt found no granted port. The chooser must never open
 *  from such a path (no user gesture, and it would pop a dialog from a
 *  background attempt): wait for a previously granted device to reappear. */
function waitForDevice(): void {
  outage.noDevice();
  connection.ended();
  showConnection({ kind: "reconnecting" });
  portList.startPolling();
}

/** Open the session on `chosenPort` and run the display init sequence (which may
 *  RESET the panel and reopen the session on the port that reappears).
 *  @param chosenPort the port to start with; a panel that sleeps there is woken up and used where it comes back
 *  @param attempt the running attempt; it may ask for a hardware RESET first (never done for a simulated display)
 *  @returns the port the session finally runs on
 *  @throws Error when the init fails or the session ended meanwhile */
async function establishSession(chosenPort: DisplayPort, attempt: ConnectAttempt): Promise<DisplayPort> {
  // Waking takes seconds: a disconnect or a suspend may end this attempt meanwhile, which stops it at the next wait.
  const sleepWhileOwned = async (ms: number): Promise<void> => {
    await sleep(ms);
    if (!connection.owns(attempt)) throw new Error("The connection was closed while the display woke up.");
  };
  connectionFacts.step("open");
  connectionFacts.found(foundDisplayOf(chosenPort));
  let port = await awakePort(chosenPort, sleepWhileOwned);
  // Awake it is another device.
  if (port !== chosenPort) connectionFacts.found(foundDisplayOf(port));
  const openOwned = async (): Promise<PanelDriver> => {
    try {
      const opened = await openSession(port, handleConnectionLoss);
      // From now on no attempt goes by itself to a HID display that never answered.
      if (!simulatedDisplayOf(port)) handshakeGate.connected(isTrofeo(port) ? TROFEO_KEY : OTHER_DISPLAY);
      return opened;
    } finally {
      // The port may have opened only after a disconnect had closed everything: nobody else would close it.
      if (!connection.owns(attempt) && connection.phase.kind !== "connected")
        await closeSession(noteCloseFailure);
    }
  };
  const firstLcd = await openOwned();
  if (!connection.owns(attempt)) throw new Error("The connection was closed while the display was opened.");
  // A simulated display has nothing to reset (and no real port that could reappear), some panels have no such command.
  const resetFirst = attempt.resetFirst && simulatedDisplayOf(port) === null && firstLcd.capabilities.reset;
  if (resetFirst) {
    connection.resetSent();
    outage.resetSent();
  }
  const previousKey = portKey(port);
  const { protocol } = panelOf(port);
  connectionFacts.step("init");
  const lcd = await runInitSequence(
    firstLcd,
    { resetFirst, brightness: () => Math.min(Number(brightnessRange.value), BRIGHTNESS_MAX) },
    {
      closeSession: () => closeSession(noteCloseFailure),
      reopenSession: async () => {
        connectionFacts.step("open");
        port = await waitForReappearedPort(previousKey, protocol, sleep);
        // A disconnect ended this attempt meanwhile: it must not open the port again.
        if (!connection.owns(attempt)) throw new Error("The connection was closed during the reset.");
        const reopened = await openOwned();
        connectionFacts.step("init");
        return reopened;
      },
      applyOrientation: () => applyOrientation(false),
      sleep,
      log: (message) => logger.info(message),
    },
  );
  // A user disconnect during the init closes the session; do not report a
  // connection that no longer exists.
  if (state.lcd !== lcd || !state.serialPort) {
    throw new Error("The session ended during initialization.");
  }
  attachDisconnectListener(state.serialPort, onPortDisconnect);
  return port;
}

/** Switch the UI and state to "connected" and start the preview/send pipeline.
 *  @param port the port the session runs on
 *  @param attempt the attempt that opened it
 *  @throws Error when a disconnect ended the attempt meanwhile */
function enterConnectedState(port: DisplayPort, attempt: ConnectAttempt): void {
  const portDesc = describePort(port);
  connection.established(attempt, portDesc);
  showConnection({ kind: "connected", portDesc });
  showCapabilities(port);
  void applyLeds();
  connectionFacts.connected();
  resetPixelDiff();
  renderDiff();
  outage.connected();
  logger.info(
    `Connected (${portDesc}), display initialized. Starting ${screenModeTitle(state.screenMode, [])}.`,
  );
  void startAnimation();
}

/** Record the display that is there but not supported, for the problem report. */
async function noteUnsupportedDisplay(): Promise<void> {
  const seen = await seenDevices().catch(() => []);
  const device = seen.find(({ verdict }) => verdict === "unsupported");
  if (device) connectionFacts.found({ ids: device.ids, way: device.way, protocol: null });
}

/** A connect attempt failed: clean up and decide between giving up, retrying
 *  with backoff and waiting for the device.
 *  @param error what went wrong
 *  @param attempt the attempt that failed
 *  @param model the display model the attempt started with */
async function handleConnectFailure(error: unknown, attempt: ConnectAttempt, model: string): Promise<void> {
  // A disconnect (suspend) or a connection loss took over: it closes the session and decides what comes next.
  if (!connection.owns(attempt)) {
    logger.info(`Connect attempt ended: ${error}`);
    // The disconnect that took over has ended the record, this attempt may have written into it since.
    // The record of a newer attempt stays.
    const left = connectionFacts.snapshot().connection.state === "connecting" && !connection.isConnecting;
    if (!connection.wanted || left) connectionFacts.closed();
    return;
  }
  // The user dismissed the Web Serial chooser (NotFoundError: "No port
  // selected by the user") or the attempt had no user gesture (SecurityError).
  // That is NOT a transient link problem — the user decided not to connect.
  const dismissed = isPortChooserDismissed(error);
  if (!dismissed) {
    connectionFacts.failed(connectFailureOf(error));
    outage.failed(error, connectionFacts.label());
  }
  // Clean up any partially established session (open port, writer, send
  // loop) so a retry does not run with stale state or a locked port.
  await closeSession(noteCloseFailure);
  if (!connection.owns(attempt)) return;
  connection.ended();

  // Do not auto-reconnect in a loop; hand control back to the user.
  if (dismissed) {
    connection.dismissed();
    outage.clear();
    showConnection({ kind: "idle" });
    logger.info(`Connection aborted, no automatic reconnect: ${error}`);
    return;
  }

  const failure = connectFailureOf(error);
  // A model picked while the greeting ran: that was the user trying again, so the block does not count.
  if (failure === "unrecognised" && state.displayModel !== model) {
    handshakeGate.allowAgain();
    await connect();
    return;
  }
  showConnection({ kind: "error", failure });

  // Another attempt would find the same panel. The port poll still notices a supported one.
  // And a display that did not identify itself must not be greeted again without the user.
  unrecognised = failure === "unrecognised";
  if (failure === "unsupported" || unrecognised) {
    // With another display in use before, the wish stays: that one connects when it is back, this one is left out.
    if (!(unrecognised && handshakeGate.otherInUse(TROFEO_KEY))) connection.dismissed();
    outage.clear();
    portList.startPolling();
    return;
  }

  // Auto-reconnect: keep trying while the user wants a connection and the
  // device is absent (e.g. not yet re-enumerated after unplug). The
  // retry counter of the connection drives the exponential backoff; it is only
  // reset on a successful connection.
  if (!reconnectTimer.isPending) {
    scheduleReconnect("Next connection attempt");
  } else {
    portList.startPolling();
  }
}

/** Open and initialize the serial session to the selected Turing port.
 *  @param options options controlling the connect attempt
 *  @param options.viaUserGesture when true, allow the Web Serial chooser
 *  @returns a promise that resolves once the session is up or the attempt ends */
export async function connect(options: { viaUserGesture?: boolean } = {}): Promise<void> {
  if (!portList.isSerialAvailable()) return;
  // The user tries again.
  if (options.viaUserGesture) handshakeGate.allowAgain();
  // Auto-reconnect after an unplanned loss (USB pulled, error): the panel may
  // hold garbage or be in an undefined state, so the init sequence starts
  // with a hardware RESET — but only once per loss episode, because the RESET
  // itself drops the USB link (see shouldResetOnConnect). A fresh user
  // connect skips it.
  const attempt = connection.beginConnect();
  if (!attempt) return;
  enterConnectingState();
  unrecognised = false;
  const model = state.displayModel;
  try {
    const port = await portList.choose(options.viaUserGesture ?? false).catch(async (error: unknown) => {
      // Nothing was found, so the failure is not one of the step an earlier connection reached.
      if (!isPortChooserDismissed(error)) connectionFacts.step("open");
      if (connectFailureOf(error) === "unsupported") await noteUnsupportedDisplay();
      throw error;
    });
    if (!port) return waitForDevice();
    enterConnectedState(await establishSession(port, attempt), attempt);
    // Another model was picked before the display was open: this connection still speaks the old one.
    if (state.displayModel !== model) return await reconnectWithModel();
    await startSavedContent();
    // Media may be playing already: the Media Player priority waits for a display.
    applyMediaplayerPriority();
  } catch (error) {
    await handleConnectFailure(error, attempt, model);
  }
}

/** Close the serial session: release the writer, close the port and return
 *  the UI to the disconnected state. The preview keeps running (startAnimation
 *  is independent of the connection), only the device transfer stops.
 *  A user-initiated disconnect cancels any pending auto-reconnect. With
 *  keepWantConnected (used on suspend) the reconnect intent survives.
 *  @param options options controlling the disconnect
 *  @param options.keepWantConnected keep the reconnect intent alive (suspend)
 *  @returns a promise that resolves once the session is closed */
export async function disconnect(options: { keepWantConnected?: boolean } = {}): Promise<void> {
  // An attempt that is still waking the display or waits for its reset has no session yet, but has to end, too.
  if (!teardown && !lossTeardown && !state.lcd && !state.serialPort && !connection.isConnecting) return;
  if (!options.keepWantConnected) {
    connection.stopWanting();
    outage.clear();
    reconnectTimer.cancel();
  }
  // The session is being torn down after a connection loss: wait for that instead of closing it a second time
  // (both would release the same writer and close the same port). A user's disconnect has already cleared the wish
  // for a connection, so the loss schedules no reconnect.
  if (lossTeardown) {
    await lossTeardown;
    if (!teardown && !state.lcd && !state.serialPort) return;
  }
  // A second call while a teardown runs (double click, port change plus Disconnect) joins it. A second teardown
  // would send a second command whose drain closes the writer while the first one releases it: the port
  // then stays open and every later connect fails with "already open".
  teardown ??= tearDownSession().finally(() => {
    teardown = null;
  });
  await teardown;
}

/** The teardown a disconnect() is running right now, if any. */
let teardown: Promise<void> | null = null;

async function tearDownSession(): Promise<void> {
  portList.stopPolling();

  // Turn the screen off before the USB link drops (the init sequence of the next connect turns it on again).
  // New render submissions are blocked while closing.
  connection.beginDisconnect();
  // Local references: a concurrent connection loss may clear state.* while
  // this function awaits.
  const sendLoop = state.sendLoop;
  if (sendLoop) {
    // Let the in-flight transfer finish first, then stop: no frame and no repeat may follow the command or be cut off
    // by the close.
    await sendLoop.flush();
    sendLoop.stop();
    const lcd = state.lcd;
    if (lcd) {
      try {
        await lcd.screenOff();
        await sleep(SCREEN_OFF_WAIT_MS);
        logger.info("Screen turned off.");
      } catch (error) {
        logger.warn(`Screen could not be turned off: ${error}`);
      }
    }
    if (state.sendLoop === sendLoop) state.sendLoop = null;
  }

  // Release reader/writer, detach the disconnect listener, close the port.
  await closeSession((what, error) => logger.warn(`${what} failed: ${error}`));
  connection.ended();
  connectionFacts.closed();
  showConnection({ kind: "idle" });
  logger.info("Disconnected.");
}

/** Connect again with the model of the settings, at once when a retry is waiting: another model is picked just when the
 *  connection fails. An attempt that is running looks for a new model itself, and nothing connects against the wish of the user. */
export async function reconnectWithModel(): Promise<void> {
  if (state.lcd) await disconnect();
  // Picking its model is the way to try a display again that did not identify itself.
  else if (!connection.shouldReconnect && !(unrecognised && state.displayModel === "trofeo-6.86")) return;
  await connect();
}
