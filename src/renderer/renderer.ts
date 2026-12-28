/**
 * Renderer entry point: wires the UI events and initializes the scene, the
 * settings and the serial connection. All feature logic lives in the modules
 * under src/renderer/ (elements, state, scene, settings, website, gallery,
 * connection, loop).
 */

import { t } from "../shared/i18n/translate";
import { redactPaths } from "../shared/diagnostics/redactPaths";
import { activeLanguage } from "./language";
import { BAUDRATE, RESUME_SETTLE_MS } from "./constants";
import { connect, disconnect, portList } from "./connection";
import { wireAboutDialog } from "./controls/aboutDialog";
import { wireReportButton } from "./controls/reportButton";
import { wireDisplayControls } from "./controls/display";
import { wireGalleryControls } from "./controls/gallery";
import { wireInfoHints } from "./controls/infoHints";
import { wireLanguageSelect } from "./controls/languageSelect";
import { redrawPreview, wirePreviewControls } from "./controls/preview";
import { wireScreenModeControls } from "./controls/screenMode";
import { wireRenderingMode } from "./controls/renderingMode";
import { wireSettingsDialog } from "./controls/settingsDialog";
import { wireUpdateCheck } from "./controls/updateCheck";
import { wireTransferChart } from "./controls/transferChart";
import { showSwitcherSettings, wireSwitcherSettings } from "./controls/switcherSettings";
import { restartSourceSwitcher } from "./sourceSwitcher";
import {
  appInfo,
  appVersionLabel,
  btnConnect,
  logger,
  screenModeSelect,
  startup,
  systemBridge,
  telemetryLink,
} from "./elements";
import { maskedStack } from "./errorStack";
import { startAnimation } from "./loop";
import { beginHwTest, endHwTest, hwTestInfo, listHwTestSteps, runHwTestStep } from "./hwTest";
import { drawClock, ensureScene, renderDiff, resetScene } from "./scene";
import { applySettings, settingsSaved } from "./settings";
import { connection } from "./connectionMachine";
import { selectScreenMode } from "./contentSwitch";
import { sceneState } from "./sceneState";
import { state } from "./state";
import { TEMPLATE_SOURCES } from "./templateSources";
import { wireWindowAccent } from "./windowAccent";

// --- Last-resort error reporting ---------------------------------------------

// Forward errors nobody handled to the logger (and thus to the main-process
// log file); otherwise they only reach DevTools, which packaged users never see.
window.addEventListener("unhandledrejection", (event) => {
  logger.error(`Unhandled promise rejection (renderer): ${maskedStack(event.reason)}`);
});
// Stacks and script URLs of a packaged build hold the install folder, which includes the Windows user name: the
// log keeps only the script's file name.
window.addEventListener("error", (event) => {
  const error: unknown = event.error;
  const place = `${event.filename.split("/").pop()}:${event.lineno}:${event.colno}`;
  logger.error(
    `Unhandled error (renderer): ${error instanceof Error ? maskedStack(error) : redactPaths(event.message)} @ ${place}`,
  );
});

logger.info(`Language: ${activeLanguage}.`);

// --- Event wiring -------------------------------------------------------------

wireScreenModeControls();
wireGalleryControls();
wireDisplayControls();
wirePreviewControls();
wireSettingsDialog();
wireRenderingMode();
wireUpdateCheck();
wireLanguageSelect();
wireAboutDialog();
wireReportButton();
wireSwitcherSettings();
wireInfoHints();
wireTransferChart();

// The button is locked from the click until the action is over, so the same action cannot run twice (a double
// click). A connect attempt locks it by itself (view "connecting"); a disconnect has no such phase. Afterwards the
// button follows the state again: locked only while a connect attempt is in flight (also when the action ended
// without a new view, e.g. no Web Serial).
btnConnect.addEventListener("click", () => {
  if (btnConnect.disabled) return;
  const action = state.lcd || state.serialPort ? disconnect() : connect({ viaUserGesture: true });
  btnConnect.disabled = true;
  void action.finally(() => {
    btnConnect.disabled = connection.isConnecting;
  });
});

// --- Init ---------------------------------------------------------------------

// Show the same initial scene in the desktop preview and enumerate known ports.
resetScene();
ensureScene();
drawClock();
// The configured baud rate; the measured throughput and the last transfer come from the transfer chart.
telemetryLink.textContent = t("telemetry.baud", { baud: BAUDRATE });
// Keep the capture/preview loop running even before the serial device connects,
// so a loaded website's paint patches are drained and the preview stays live.
void startAnimation();
// Restore settings first, then start polling so the auto-connect runs with the
// restored configuration (mode, URL, folder) and triggers immediately.
void (async () => {
  try {
    await applySettings();
    showSwitcherSettings();
    for (const { onSettingsShown } of Object.values(TEMPLATE_SOURCES)) onSettingsShown?.();
    restartSourceSwitcher();
  } finally {
    state.settingsApplied = true;
  }
  // The Clock needs no key, network or display: show it in the preview right away instead of the test
  // pattern that the scene starts with. Once the display connects, the running card is simply sent.
  if (state.screenMode === "clock") void TEMPLATE_SOURCES.clock.autoLoad();
  // Which credentials exist decides which sources the tray menu offers.
  for (const { refreshStatus } of Object.values(TEMPLATE_SOURCES)) void refreshStatus?.();
  portList.startPolling();
  await portList.refresh();
  // The page is complete: the main process fits the window to it, and an autostart
  // launch decides whether it stays hidden in the tray (window only shows on first run).
  startup.reportReady();
})();

// Diagnostics hook for the CDP test scripts (cdp-*.mjs). Exposed only in dev
// (unpackaged) builds; packaged builds do not get a scriptable window hook.
if (appInfo) {
  void appInfo.getVersion().then(
    (version) => {
      appVersionLabel.textContent = t("settings.version", { version });
    },
    (error: unknown) => logger.warn(`Could not read the app version: ${error}`),
  );
  void appInfo.isPackaged().then((packaged) => {
    if (packaged) return;
    // Development builds only (D50): the port dropdown also offers simulated displays of other sizes.
    state.simulatedDisplaysEnabled = true;
    void portList.refresh();
    window.__turing = {
      connect,
      refreshPorts: () => portList.refresh(),
      getLcd: () => state.lcd,
      getScene: () => sceneState.canvas,
      renderDiff,
      getConnected: () => state.lcd !== null,
      // The test pattern is not offered in the dropdown; the hardware test switches to it here.
      showTestPattern: () => {
        screenModeSelect.value = "test";
        return selectScreenMode();
      },
      hwTest: {
        info: hwTestInfo,
        steps: listHwTestSteps,
        begin: beginHwTest,
        run: runHwTestStep,
        end: endHwTest,
      },
    };
  });
}

// OS power events: on suspend drop the serial session cleanly (the USB link
// may be torn down while asleep); on resume reconnect when a connection was
// wanted before sleep. Nothing connects by itself in between: the port poll would
// otherwise open the port again before the computer sleeps (D94).
if (systemBridge) {
  let wakeTimer: ReturnType<typeof setTimeout> | undefined;
  systemBridge.onSuspend(() => {
    clearTimeout(wakeTimer);
    connection.fellAsleep();
    if (!state.lcd && !state.serialPort && !connection.isConnecting) return;
    logger.info("System suspend — closing the serial connection.");
    // Keep the connection wanted, so resume reconnects automatically.
    void disconnect({ keepWantConnected: true });
  });
  systemBridge.onResume(() => {
    logger.info("System resume — checking the connection shortly.");
    clearTimeout(wakeTimer);
    wakeTimer = setTimeout(() => {
      connection.wokeUp();
      if (connection.shouldReconnect) {
        void connect();
      } else if (!state.lcd) {
        portList.startPolling();
      }
    }, RESUME_SETTLE_MS);
  });
  // The app is quitting: turn the display off and send the last changes first. The main process waits for the answer.
  systemBridge.onQuit(() => {
    void Promise.allSettled([disconnect(), settingsSaved()]).then(() => systemBridge.displayReleased());
  });
  // After an exclusive-fullscreen game switched the display mode back, the
  // main process may have stalled the compositor. Re-prime the capture/render
  // pipeline so the preview and the device update again without any user
  // interaction.
  systemBridge.onDisplayChanged(() => {
    redrawPreview();
  });
  // The accent colour of Windows changed: the window and the cards that use it follow.
  wireWindowAccent();
}
