/**
 * Central DOM element references and preload bridge access for the renderer.
 * Split out of the (formerly 1700-line) renderer.ts so UI wiring is not mixed
 * with connection, drawing and capture logic.
 */

import { LOG_MESSAGE_MAX_CHARS } from "../shared/ipc";
import { mustGet } from "./dom";
import { logger } from "./logger";

export const canvas = mustGet("preview", HTMLCanvasElement);
export const previewWrapper = mustGet("preview-wrapper", HTMLDivElement);
// willReadFrequently: we repeatedly call getImageData() on this canvas for
// every frame — this hints Chromium to keep the backing store CPU-accessible,
// which is significantly faster for readback-heavy rendering loops.
const previewCtx = canvas.getContext("2d", { willReadFrequently: true });
if (!previewCtx) throw new Error("2D context for #preview unavailable.");
export const ctx = previewCtx;
export const portSelect = mustGet("port-select", HTMLSelectElement);
export const btnConnect = mustGet("btn-connect", HTMLButtonElement);
export const screenModeSelect = mustGet("screen-mode", HTMLSelectElement);
export const websiteForm = mustGet("website-form", HTMLFormElement);
/** Why the page of the website form is not shown. */
export const websiteStatus = mustGet("website-status", HTMLParagraphElement);
export const websiteUrlInput = mustGet("website-url", HTMLInputElement);
/** "Connected" badge next to Sync: shown while a template card shows real data. */
export const connectedBadge = mustGet("connected-badge", HTMLSpanElement);
export const galleryRow = mustGet("gallery-row", HTMLDivElement);
export const btnGalleryPick = mustGet("gallery-pick", HTMLButtonElement);
export const galleryFolderLabel = mustGet("gallery-folder", HTMLSpanElement);
export const galleryStatus = mustGet("gallery-status", HTMLParagraphElement);
export const galleryDurationSelect = mustGet("gallery-duration", HTMLSelectElement);
export const refreshLabel = mustGet("refresh-label", HTMLSpanElement);
export const refreshValue = mustGet("refresh-value", HTMLSpanElement);
export const galleryCoverCheckbox = mustGet("gallery-cover", HTMLInputElement);
export const brightnessRange = mustGet("brightness", HTMLInputElement);
export const brightnessFixedNote = mustGet("brightness-fixed", HTMLParagraphElement);
export const brightnessReadout = mustGet("brightness-readout", HTMLSpanElement);
export const ledRow = mustGet("led-row", HTMLDivElement);
export const ledRange = mustGet("led-brightness", HTMLInputElement);
export const ledReadout = mustGet("led-brightness-readout", HTMLSpanElement);
/** The notes for the user that only some displays get (D137). */
export const deviceNotesElement = mustGet("device-notes", HTMLParagraphElement);
export const screenViewport = mustGet("screen-viewport", HTMLDivElement);
export const telemetryRes = mustGet("telemetry-res", HTMLElement);
export const telemetryLink = mustGet("telemetry-link", HTMLElement);
export const telemetryRate = mustGet("telemetry-rate", HTMLElement);
export const transferHistoryBox = mustGet("transfer-history", HTMLDivElement);
export const transferCountRegion = mustGet("transfer-count-region", HTMLSpanElement);
export const transferCountFull = mustGet("transfer-count-full", HTMLSpanElement);
export const transferCountFailed = mustGet("transfer-count-failed", HTMLSpanElement);
export const transferAxis = mustGet("transfer-axis", HTMLDivElement);
export const transferBars = mustGet("transfer-bars", HTMLDivElement);
export const transferSaved = mustGet("transfer-saved", HTMLSpanElement);
export const transferOverlaySwitch = mustGet("transfer-overlay-switch", HTMLInputElement);
export const transferOverlay = mustGet("transfer-overlay", HTMLDivElement);
export const transferTip = mustGet("transfer-tip", HTMLDivElement);
/** Version of the app, shown in the footer of the settings dialog. */
export const appVersionLabel = mustGet("app-version", HTMLElement);
/** Update check: the buttons in the top bar and in the settings (hidden until a newer version is known), the on/off box, "Check now" and its result. */
export const updateOpenBtn = mustGet("update-open", HTMLButtonElement);
export const updateOpenDialogBtn = mustGet("update-open-dialog", HTMLButtonElement);
export const updateCheckbox = mustGet("update-automatic", HTMLInputElement);
export const updateCheckBtn = mustGet("update-check", HTMLButtonElement);
export const updateCheckStatus = mustGet("update-check-status", HTMLElement);
export const connectBtnLabel = mustGet("connect-btn-label", HTMLSpanElement);
export const connectionBadge = mustGet("connection-badge", HTMLDivElement);
export const connectionText = mustGet("connection-text", HTMLSpanElement);
export const liveBadge = mustGet("live-badge", HTMLSpanElement);
export const previewTitle = mustGet("preview-title", HTMLSpanElement);
export const previewTime = mustGet("preview-time", HTMLSpanElement);
export const previewUrlLabel = mustGet("preview-url-label", HTMLSpanElement);
export const refreshPreviewBtn = mustGet("refresh-preview-btn", HTMLButtonElement);
export const displayModelSelect = mustGet("display-model", HTMLSelectElement);
export const orientationSelect = mustGet("orientation", HTMLSelectElement);
export const btnOrient = mustGet("btn-orient", HTMLButtonElement);
/** Starts and ends the white and black pictures against image retention; shows the countdown. */
export const retentionBtn = mustGet("retention-btn", HTMLButtonElement);
export const websiteLoadBtn = mustGet("website-load", HTMLButtonElement);
export const websiteSetupBtn = mustGet("website-setup", HTMLButtonElement);
export const aboutDialog = mustGet("about-dialog", HTMLDialogElement);
export const aboutOpenBtn = mustGet("about-open", HTMLButtonElement);
/** "Report a problem" button in the top bar and its popover: what happened, and the button that opens the issue form. */
export const reportBtn = mustGet("report-open", HTMLButtonElement);
export const reportStatus = mustGet("report-status", HTMLElement);
export const reportPanel = mustGet("report-panel", HTMLElement);
export const reportPaste = mustGet("report-paste", HTMLElement);
export const reportIssueBtn = mustGet("report-issue", HTMLButtonElement);
export const aboutCloseBtn = mustGet("about-close", HTMLButtonElement);
export const settingsDialog = mustGet("settings-dialog", HTMLDialogElement);
/** What went wrong with the last change in the settings dialog. */
export const settingsStatus = mustGet("settings-status", HTMLParagraphElement);
export const settingsOpenBtn = mustGet("settings-open", HTMLButtonElement);
export const settingsCloseBtn = mustGet("settings-close", HTMLButtonElement);
/** The root element: the window colours are custom properties on it. */
export const appRoot = document.documentElement;
/** "Use Windows colors" box and the button that restores the default colors. */
export const appWindowColorsCheckbox = mustGet("app-windows-colors", HTMLInputElement);
/** "Color cycle" box: the primary color moves one step along the colour wheel every second. */
export const appColorCycleCheckbox = mustGet("app-color-cycle", HTMLInputElement);
export const appColorsResetBtn = mustGet("app-colors-reset", HTMLButtonElement);
/** Dark mode: the switch, the two times of the day and the group of them that is disabled while it is off. */
export const darkModeCheckbox = mustGet("dark-mode-enabled", HTMLInputElement);
export const darkModeFromInput = mustGet("dark-mode-from", HTMLInputElement);
export const darkModeToInput = mustGet("dark-mode-to", HTMLInputElement);
export const darkModeTimes = mustGet("dark-mode-times", HTMLFieldSetElement);
export const languageSelect = mustGet("language-select", HTMLSelectElement);
export const softwareRenderingCheckbox = mustGet("software-rendering", HTMLInputElement);
export const softwareRenderingRestartRow = mustGet("software-rendering-restart", HTMLElement);
export const softwareRenderingRestartBtn = mustGet("software-rendering-restart-btn", HTMLButtonElement);
export const appPrimaryRange = mustGet("app-hue-primary", HTMLInputElement);
export const appPrimarySwatch = mustGet("app-swatch-primary", HTMLSpanElement);
export const appSecondaryRange = mustGet("app-hue-secondary", HTMLInputElement);
export const appSecondarySwatch = mustGet("app-swatch-secondary", HTMLSpanElement);
export const switcherEnabledCheckbox = mustGet("switcher-enabled", HTMLInputElement);
export const switcherIntervalSelect = mustGet("switcher-interval", HTMLSelectElement);
export const switcherOptions = mustGet("switcher-options", HTMLFieldSetElement);
export const switcherOrderZone = mustGet("switcher-order", HTMLDivElement);
export const switcherPool = mustGet("switcher-pool", HTMLDivElement);

/**
 * Preload bridges (exposed by preload.ts via contextBridge; typed in
 * globals.d.ts).
 */
export const websiteCapture = window.websiteCapture;
export const viewLayout = window.viewLayout;
/** Gallery bridge: folder picking + image reads via IPC. */
export const gallery = window.gallery;
/** Startup bridge: reports that the page shows the saved settings. */
export const startup = window.startup;
/** Settings bridge: the saved settings, and saving what changes. */
export const settingsBridge = window.settings;
/** Tray bridge: reports usable content modes, receives tray menu picks. */
export const trayBridge = window.tray;
/** Logger bridge: forwards renderer log records to the main process. */
export const loggerBridge = window.logger;
/** System bridge: suspend/resume/display-changed events from the main process. */
export const systemBridge = window.system;
/** App-info bridge: whether the app runs from a packaged build. */
export const appInfo = window.appInfo;
/** Updates bridge: the check for a newer release. */
export const updates = window.updates;
/** Language bridge: the language of this run and saving the user's choice. */
export const appLanguage = window.appLanguage;

/**
 * Level-based logger; records are forwarded to the main process, which writes
 * warn/error entries to a log file and mirrors everything to the console in dev.
 */
logger.addSink((record) => {
  // The main process drops a longer message entirely: cut it to fit instead.
  loggerBridge.append(record.level, record.message.slice(0, LOG_MESSAGE_MAX_CHARS));
});
export { logger };
