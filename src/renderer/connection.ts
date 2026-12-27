/**
 * Connection lifecycle for the smart screen renderer (Web Serial and WebUSB): port
 * enumeration, connect/disconnect, automatic reconnect with exponential
 * backoff, and display initialization (orientation, brightness). In which phase
 * the connection is, and what may happen in it, is decided in connectionMachine.ts.
 */

import type { Orientation, PanelDriver } from "../shared/display/panelDriver";
import { t } from "../shared/i18n/translate";
import { describePort, portKey } from "../shared/display/deviceMatcher";
import { nextReconnectDelayMs } from "../shared/display/reconnectPolicy";
import { connectFailureOf, FatalSerialError, isPortChooserDismissed } from "../shared/display/serialErrors";
import type { PanelMatch } from "../shared/display/panelModels";
import { simulatedDisplayOf } from "../shared/display/simulatedDisplay";
import {
  orientationFromString,
  buildPortOptions,
  portOptionsEqual,
  pickReappearedPort,
} from "../shared/display/connectionLogic";
import { isViewOpen } from "./activeView";
import { connection, type ConnectAttempt } from "./connectionMachine";
import { outage } from "./connectionOutage";
import { awakePort, grantedPanels, panelOf, requestPanel, UsbPort, type DisplayPort } from "./displayPorts";
import { BAUDRATE } from "./constants";
import { presentConnection, type ConnectionView } from "./connectionView";
import { runInitSequence } from "../shared/display/initSequence";
import { BRIGHTNESS_MAX, cardSource, screenModeTitle } from "../shared/settings";
import {
  brightnessFixedNote,
  brightnessRange,
  btnConnect,
  btnOrient,
  connectBtnLabel,
  connectionBadge,
  connectionText,
  liveBadge,
  logger,
  orientationSelect,
  portSelect,
  retentionBtn,
  screenViewport,
  telemetryLink,
  websiteUrlInput,
} from "./elements";
import {
  drawClock,
  ensureScene,
  frameSize,
  prepareWebsiteScene,
  renderDiff,
  resetPixelDiff,
  resetScene,
} from "./scene";
import { drawGalleryImage, prepareGallery } from "./gallery";
import { applyMediaplayerPriority } from "../sources/mediaplayer/options/priority";
import { simulatedPorts } from "./simulatedPort";
import { state } from "./state";
import { captureWebsiteFrame, loadWebsiteUrl, parseWebsiteUrl } from "./website";
import { TEMPLATE_SOURCES } from "./templateSources";
import { attachDisconnectListener, closeSession, openSession } from "./serialSession";
import { isViewMode } from "./screenModeView";
import { startAnimation } from "./loop";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Pause between `screenOff` and closing the port (the server waits as long). */
const SCREEN_OFF_WAIT_MS = 50;

/** How long to wait for the panel to re-enumerate after a RESET (on top of
 *  the 5 s reboot pause). */
const REAPPEAR_TIMEOUT_MS = 10_000;

/** Render a connection view into the badge, buttons and preview dimming, and
 *  start/stop port polling to match (polling only runs while not connected).
 *  @param view the connection view to show */
function showConnection(view: ConnectionView): void {
  const p = presentConnection(view);
  connectionBadge.dataset.state = p.badgeState;
  connectionBadge.title = p.hint;
  connectionText.textContent = p.statusText;
  connectBtnLabel.textContent = p.buttonLabel;
  btnConnect.disabled = p.buttonDisabled;
  liveBadge.textContent = p.liveText;
  btnOrient.disabled = !p.orientationEnabled;
  retentionBtn.disabled = !p.orientationEnabled;
  screenViewport.dataset.live = String(p.previewLive);
  if (view.kind === "connected") stopPortPolling();
  else if (view.kind === "idle") startPortPolling();
}

/** The simulated displays the dropdown offers (D50): none in a packaged build.
 *  @returns the simulated ports, which come after the granted ones in the dropdown */
function offeredSimulatedPorts(): readonly SerialPort[] {
  return state.simulatedDisplaysEnabled ? simulatedPorts() : [];
}

/** Look for connected displays and refresh the port dropdown. Auto-connects
 *  when settings are restored and a previously granted port is present. The
 *  simulated displays of a development build are listed after the granted
 *  ports and never count for the automatic connect. */
export async function refreshPorts(): Promise<void> {
  if (state.isRefreshingPorts || state.lcd) return;
  if (!isSerialAvailable()) return;

  state.isRefreshingPorts = true;
  try {
    const granted = await grantedPanels();
    const simulated = offeredSimulatedPorts();
    const ports: DisplayPort[] = [...granted, ...simulated];
    const previousIndex = portSelect.value === "" ? -1 : Number(portSelect.value);
    const previousPort =
      Number.isInteger(previousIndex) && previousIndex >= 0 ? state.availablePorts[previousIndex] : undefined;
    const previousKey = previousPort ? portKey(previousPort) : undefined;
    const selectedIndex = previousKey ? ports.findIndex((port) => portKey(port) === previousKey) : -1;

    state.availablePorts = ports;
    const options = buildPortOptions(granted, simulated);

    const unchanged = portOptionsEqual(options, portSelect.options);
    if (!unchanged) {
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
    if (selectedIndex >= 0) {
      portSelect.value = String(selectedIndex);
    } else if (granted.length > 0) {
      portSelect.value = "0";
    }

    // Auto-start: once settings are restored and a granted port exists, connect
    // without any user click (needed for the autostart use case). getPorts()
    // only returns previously-granted ports, so no chooser dialog appears.
    if (granted.length > 0 && state.settingsApplied && connection.claimAutoStart()) {
      stopPortPolling();
      logger.info(
        `Display found (${describePort(ports[selectedIndex >= 0 ? selectedIndex : 0]!)}) — connecting automatically.`,
      );
      void connect();
    } else if (granted.length > 0 && connection.shouldReconnect) {
      // An automatic retry after a USB loss found no device and gave up (the port poll keeps
      // running): the device is back, so reconnect now (connect() cancels any pending retry timer).
      logger.info("The display is back — reconnecting automatically.");
      void connect();
    }
  } catch (e) {
    // The poll repeats every 3 s.
    outage.once("error", `Port query failed: ${e}`);
  } finally {
    state.isRefreshingPorts = false;
  }
}

/** Poll for connected displays every 3 s while not connected. */
export function startPortPolling(): void {
  if (state.portPollTimer || state.lcd) return;
  void refreshPorts();
  state.portPollTimer = setInterval(() => {
    if (state.lcd) {
      stopPortPolling();
      return;
    }
    void refreshPorts();
  }, 3000);
}

function stopPortPolling(): void {
  if (state.portPollTimer) {
    clearInterval(state.portPollTimer);
    state.portPollTimer = null;
  }
}

/** Next reconnect delay (ms) with jitter — see shared/display/reconnectPolicy.ts.
 *  @returns the jittered backoff delay for the current attempt count */
function nextReconnectDelay(): number {
  return nextReconnectDelayMs(connection.reconnectAttempts);
}

/** Schedule the next automatic connect attempt with exponential backoff.
 *  @param label log prefix describing the attempt kind */
function scheduleReconnect(label: string): void {
  if (state.reconnectTimer) clearTimeout(state.reconnectTimer);
  const delay = nextReconnectDelay();
  connection.retryScheduled();
  logger.info(`${label} in ${Math.round(delay / 1000)} s (attempt ${connection.reconnectAttempts}).`);
  state.reconnectTimer = setTimeout(() => {
    state.reconnectTimer = null;
    if (connection.shouldReconnect) void connect();
  }, delay);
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
  outage.lost(reason);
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

/** Wait until the panel's port is present again after a RESET (the USB device
 *  re-enumerates, the SerialPort object may change). Another display that is connected too is not taken for it.
 *  @param previousKey the portKey of the port used before the RESET
 *  @param protocol the protocol of that panel
 *  @returns the reappeared port
 *  @throws FatalSerialError when the panel does not reappear within the timeout */
async function waitForReappearedPort(
  previousKey: string,
  protocol: PanelMatch["protocol"],
): Promise<DisplayPort> {
  const deadline = performance.now() + REAPPEAR_TIMEOUT_MS;
  for (;;) {
    const sameKind = (await grantedPanels()).filter((port) => panelOf(port).protocol === protocol);
    const port = pickReappearedPort(sameKind, previousKey);
    if (port) return port;
    if (performance.now() >= deadline) {
      throw new FatalSerialError(
        new Error(`Display did not reappear after the reset (${REAPPEAR_TIMEOUT_MS / 1000} s).`),
      );
    }
    await sleep(500);
  }
}

/** @returns true when the Web Serial API exists (the missing API is logged once) */
function isSerialAvailable(): boolean {
  if ("serial" in navigator) return true;
  if (!state.serialUnavailableLogged) {
    state.serialUnavailableLogged = true;
    logger.error("Web Serial API unavailable.");
  }
  return false;
}

/** USB "disconnect" listener for the connected port. */
function onPortDisconnect(): void {
  handleConnectionLoss("USB disconnected (disconnect event)");
}

/** A connect attempt is running: cancel a pending retry and the port polling. */
function enterConnectingState(): void {
  if (state.reconnectTimer) {
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = null;
  }
  stopPortPolling();
  showConnection({ kind: "connecting" });
}

/** Use the selected, previously granted device or — only from a real user
 *  gesture — let the user grant a port through the Web Serial chooser.
 *  @param viaUserGesture true when the chooser may be opened
 *  @returns the port, or null when none is available
 *  @throws UnsupportedDisplayError when the only display is one that is not supported */
async function choosePort(viaUserGesture: boolean): Promise<DisplayPort | null> {
  const ports = [...(await grantedPanels()), ...offeredSimulatedPorts()];
  const selectedIndex = portSelect.value === "" ? -1 : Number(portSelect.value);
  const selected = Number.isInteger(selectedIndex) ? (ports[selectedIndex] ?? null) : null;
  return selected || !viaUserGesture ? selected : requestPanel();
}

/** An automatic attempt found no granted port. The chooser must never open
 *  from such a path (no user gesture, and it would pop a dialog from a
 *  background attempt): wait for a previously granted device to reappear. */
function waitForDevice(): void {
  outage.noDevice();
  connection.ended();
  showConnection({ kind: "reconnecting" });
  startPortPolling();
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
  let port = await awakePort(chosenPort, sleepWhileOwned);
  const openOwned = async (): Promise<PanelDriver> => {
    try {
      return await openSession(port, handleConnectionLoss);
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
  const lcd = await runInitSequence(
    firstLcd,
    { resetFirst, brightness: Math.min(Number(brightnessRange.value), BRIGHTNESS_MAX) },
    {
      closeSession: () => closeSession(noteCloseFailure),
      reopenSession: async () => {
        port = await waitForReappearedPort(previousKey, protocol);
        // A disconnect ended this attempt meanwhile: it must not open the port again.
        if (!connection.owns(attempt)) throw new Error("The connection was closed during the reset.");
        return openOwned();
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

/** Show how the display is connected, lock the brightness slider when it cannot be dimmed, and say why.
 *  @param port the port of the display */
function showCapabilities(port: DisplayPort): void {
  telemetryLink.textContent =
    port instanceof UsbPort ? t("telemetry.usb") : t("telemetry.baud", { baud: BAUDRATE });
  const { dimming } = state.capabilities;
  brightnessRange.disabled = !dimming;
  brightnessFixedNote.hidden = dimming;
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
  resetPixelDiff();
  renderDiff();
  outage.connected();
  logger.info(
    `Connected (${portDesc}), display initialized. Starting ${screenModeTitle(state.screenMode, [])}.`,
  );
  void startAnimation();
}

/** Start the content of the saved mode once the display is connected: the
 *  website (needs a valid URL) or a template card (needs its stored key and
 *  settings; each source checks that itself). */
async function startSavedContent(): Promise<void> {
  const mode = state.screenMode;
  if (mode === "website") {
    if (isViewOpen() || !websiteUrlInput.value.trim()) return;
    const url = parseWebsiteUrl();
    if (url) {
      logger.info("Loading the webpage from the settings automatically.");
      await loadWebsiteUrl(url);
    }
    return;
  }
  const source = cardSource(mode);
  if (source !== null && !isViewOpen()) {
    logger.info(`Starting the ${screenModeTitle(mode, [])} card from the settings automatically.`);
    await TEMPLATE_SOURCES[source].autoLoad();
  }
}

/** A connect attempt failed: clean up and decide between giving up, retrying
 *  with backoff and waiting for the device.
 *  @param error what went wrong
 *  @param attempt the attempt that failed */
async function handleConnectFailure(error: unknown, attempt: ConnectAttempt): Promise<void> {
  // A disconnect (suspend) or a connection loss took over: it closes the session and decides what comes next.
  if (!connection.owns(attempt)) {
    logger.info(`Connect attempt ended: ${error}`);
    return;
  }
  // The user dismissed the Web Serial chooser (NotFoundError: "No port
  // selected by the user") or the attempt had no user gesture (SecurityError).
  // That is NOT a transient link problem — the user decided not to connect.
  const dismissed = isPortChooserDismissed(error);
  if (!dismissed) outage.failed(error);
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
    startPortPolling();
    return;
  }

  const failure = connectFailureOf(error);
  showConnection({ kind: "error", failure });

  // Another attempt would find the same panel. The port poll still notices a supported one.
  if (failure === "unsupported") {
    connection.dismissed();
    outage.clear();
    startPortPolling();
    return;
  }

  // Auto-reconnect: keep trying while the user wants a connection and the
  // device is absent (e.g. not yet re-enumerated after unplug). The
  // retry counter of the connection drives the exponential backoff; it is only
  // reset on a successful connection.
  if (!state.reconnectTimer) {
    scheduleReconnect("Next connection attempt");
  } else {
    startPortPolling();
  }
}

/** Open and initialize the serial session to the selected Turing port.
 *  @param options options controlling the connect attempt
 *  @param options.viaUserGesture when true, allow the Web Serial chooser
 *  @returns a promise that resolves once the session is up or the attempt ends */
export async function connect(options: { viaUserGesture?: boolean } = {}): Promise<void> {
  if (!isSerialAvailable()) return;
  // Auto-reconnect after an unplanned loss (USB pulled, error): the panel may
  // hold garbage or be in an undefined state, so the init sequence starts
  // with a hardware RESET — but only once per loss episode, because the RESET
  // itself drops the USB link (see shouldResetOnConnect). A fresh user
  // connect skips it.
  const attempt = connection.beginConnect();
  if (!attempt) return;
  enterConnectingState();
  const model = state.displayModel;
  try {
    const port = await choosePort(options.viaUserGesture ?? false);
    if (!port) return waitForDevice();
    enterConnectedState(await establishSession(port, attempt), attempt);
    // Another model was picked before the display was open: this connection still speaks the old one.
    if (state.displayModel !== model) return await reconnectWithModel();
    await startSavedContent();
    // Media may be playing already: the Media Player priority waits for a display.
    applyMediaplayerPriority();
  } catch (error) {
    await handleConnectFailure(error, attempt);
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
    if (state.reconnectTimer) {
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = null;
    }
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
  stopPortPolling();

  // Turn the screen off before the USB link drops (the init sequence of the next connect turns it on again).
  // New render submissions are blocked while closing.
  connection.beginDisconnect();
  // Local references: a concurrent connection loss may clear state.* while
  // this function awaits.
  const sendLoop = state.sendLoop;
  if (sendLoop) {
    // Let the in-flight transfer finish first, so that no frame follows the command.
    await sendLoop.flush();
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
    sendLoop.stop();
    if (state.sendLoop === sendLoop) state.sendLoop = null;
  }

  // Release reader/writer, detach the disconnect listener, close the port.
  await closeSession((what, error) => logger.warn(`${what} failed: ${error}`));
  connection.ended();
  showConnection({ kind: "idle" });
  logger.info("Disconnected.");
}

/** Connect again with the model of the settings, at once when a retry is waiting: another model is picked just when the
 *  connection fails. An attempt that is running looks for a new model itself, and nothing connects against the wish of the user. */
export async function reconnectWithModel(): Promise<void> {
  if (state.lcd) await disconnect();
  else if (!connection.shouldReconnect) return;
  await connect();
}

function orientationFromSelect(): Orientation {
  return orientationFromString(orientationSelect.value);
}

/** Send the selected orientation to the display and re-prime the scene.
 *  @param sync when true, also submit a diff frame after the change */
export async function applyOrientation(sync = true): Promise<void> {
  const lcd = state.lcd;
  if (!lcd) return;
  const previousSize = frameSize(state.currentOrientation);
  state.currentOrientation = orientationFromSelect();
  await lcd.setOrientation(state.currentOrientation);
  // A view mode keeps its captured frame when only the direction flips (same size): resizing the canvas
  // would clear it, and an unchanged page is not captured again. Otherwise the new frame replaces it
  // as soon as it is captured; until then nothing is sent (see renderDiff).
  const keepViewFrame =
    isViewMode(state.screenMode) &&
    state.viewFrameDrawn &&
    frameSize(state.currentOrientation).w === previousSize.w;
  if (!keepViewFrame) resetScene();
  // Before the capture below: it sends its frame at once, and the old baseline has the old width and height.
  resetPixelDiff();

  if (isViewMode(state.screenMode)) {
    if (!keepViewFrame) prepareWebsiteScene();
    if (isViewOpen()) {
      // The page follows the new size (announced by prepareWebsiteScene) within a few frames.
      await sleep(250);
      await captureWebsiteFrame();
    }
  } else if (state.screenMode === "gallery") {
    await prepareGallery();
    drawGalleryImage();
  } else {
    ensureScene();
    drawClock();
  }

  if (sync) renderDiff();
}
