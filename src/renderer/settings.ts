/**
 * Renderer-side settings persistence and application. The schema lives in
 * src/shared/settings.ts; this module reads/writes localStorage and applies
 * the validated values to the UI controls and runtime state.
 */

import { t } from "../shared/i18n/translate";
import {
  DEFAULT_SETTINGS,
  hasCompleteSettings,
  invalidSettings,
  parseOrientationSetting,
  parseScreenMode,
  parseSettings,
  cardSource,
  SETTINGS_KEY,
} from "../shared/settings";
import type { AppSettings, BuiltInMode, TemplateMode } from "../shared/settings";
import { ownNames } from "../sources/customapi/ownCards";
import { showOwnCard } from "../sources/customapi/options/form";
import { galleryState } from "./galleryState";
import { switcherState } from "./switcherState";
import { websiteState } from "./websiteState";
import { customapiState } from "../sources/customapi/options/state";
import { GalleryFolderSchema } from "../shared/ipc";
import { describeRefresh } from "../shared/content/refreshRate";
import {
  brightnessRange,
  brightnessReadout,
  displayModelSelect,
  gallery,
  galleryCoverCheckbox,
  galleryDurationSelect,
  galleryFolderLabel,
  galleryRow,
  logger,
  orientationSelect,
  previewTitle,
  previewUrlLabel,
  refreshLabel,
  refreshValue,
  screenModeSelect,
  startup,
  telemetryRes,
  websiteForm,
  websiteUrlInput,
} from "./elements";
import { clampBrightness, describeOrientation, formatBrightnessReadout } from "./format";
import {
  readAppSavedStyle,
  readAppStyle,
  readColorCycleSince,
  readUseWindowColors,
  showAppTheme,
} from "./appThemeForm";
import { showDarkMode } from "./darkModeForm";
import { ipcErrorMessage } from "./ipcErrors";
import { drawGalleryImage, prepareGallery, showGalleryError, showGalleryFolder } from "./gallery";
import { presentScreenMode } from "./screenModeView";
import { state } from "./state";
import { syncTrayModes } from "./trayModes";
import { readSourceSettings, showSourceSettings, SOURCE_FORMS } from "./sourceForms";
import { loadWindowAccent } from "./windowAccent";

/** The parts of the Content Source card that belong to the app's own modes; those of the card sources are in SOURCE_FORMS. */
const APP_SECTIONS: Readonly<Record<Exclude<BuiltInMode, TemplateMode | "test">, HTMLElement>> = {
  website: websiteForm,
  gallery: galleryRow,
};

/** Read the raw persisted settings (unvalidated).
 *  @returns the parsed localStorage payload, or null when absent/corrupt */
export function loadSettingsRaw(): unknown {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    // Only the kind: the message of a JSON error quotes the text, which holds addresses.
    reportLoad(
      `they cannot be read (${error instanceof Error ? error.name : "unknown error"}), all defaults are used`,
    );
    return null;
  }
}

/** Whether the saved settings were found to be damaged: they are read more than once per start. */
let loadReported = false;

/** Whether the last try to save the settings failed. */
let saveFailed = false;

/** Log what is wrong with the saved settings, once per start.
 *  @param problem what is wrong and what happens now, without any value */
function reportLoad(problem: string): void {
  if (loadReported) return;
  loadReported = true;
  logger.warn(`Saved settings: ${problem}.`);
}

/** Persist the current UI/runtime state to localStorage (best effort). */
export function saveSettings(): void {
  const settings: AppSettings = {
    brightness: Number(brightnessRange.value),
    orientation: parseOrientationSetting(orientationSelect.value),
    screenMode: state.screenMode,
    websiteUrl: websiteUrlInput.value.trim(),
    galleryFolder: galleryFolderLabel.dataset.path ?? "",
    galleryDurationSec: Number(galleryDurationSelect.value),
    galleryCover: galleryCoverCheckbox.checked,
    ...readSourceSettings(),
    switcherEnabled: switcherState.enabled,
    switcherIntervalMin: switcherState.intervalMin,
    switcherOrder: switcherState.order,
    websiteScroll: websiteState.scroll,
    appHuePrimary: readAppSavedStyle().primary,
    appHueSecondary: readAppSavedStyle().secondary,
    appUseWindowColors: readUseWindowColors(),
    appColorCycleSince: readColorCycleSince(),
    darkModeEnabled: state.darkMode.enabled,
    darkModeFrom: state.darkMode.from,
    darkModeTo: state.darkMode.to,
    displayModel: state.displayModel,
  };
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    startup.settingsSaved();
    saveFailed = false;
  } catch (error) {
    // Best effort (quota, a broken profile): the app goes on with what it shows.
    if (!saveFailed) logger.warn(`The settings could not be saved: ${error}`);
    saveFailed = true;
  }
  // URL / folder / SteamID / server / place may have changed: keep the tray shortcuts current.
  syncTrayModes();
}

/** Read and validate persisted settings; missing keys fall back to defaults.
 *  @returns the validated settings */
export function loadSettings(): AppSettings {
  const raw = loadSettingsRaw();
  const settings = parseSettings(raw);
  if (settings === null) {
    if (raw !== null) reportLoad("they are no object, all defaults are used");
    return DEFAULT_SETTINGS;
  }
  const invalid = invalidSettings(raw as object);
  if (invalid.length > 0) reportLoad(`defaults are used for ${invalid.join(", ")}`);
  return settings;
}

/** Recompute the resolution telemetry from the current orientation. */
export function updateMeta(): void {
  telemetryRes.textContent = describeOrientation(orientationSelect.value, state.displaySize).resolution;
}

/** Show how often the active content source refreshes (the Refresh Rate box of the Content Source card). */
export function showRefreshRate(): void {
  const info = describeRefresh(state.screenMode, customapiState.cards, galleryState.durationMs / 1000);
  refreshLabel.textContent = info.label;
  refreshValue.textContent = info.value;
}

/** Read the content mode from its <select> into state and update the
 *  dependent UI (form/row visibility, preview title, footer label and refresh rate). */
export function applyScreenModeUi(): void {
  state.screenMode = parseScreenMode(screenModeSelect.value);
  showOwnCard(state.screenMode);
  const view = presentScreenMode(
    state.screenMode,
    ownNames(customapiState.cards),
    websiteUrlInput.value,
    galleryFolderLabel.dataset.path ?? "",
  );
  for (const [name, section] of Object.entries(APP_SECTIONS)) section.hidden = name !== state.screenMode;
  const source = cardSource(state.screenMode);
  for (const [name, { section }] of Object.entries(SOURCE_FORMS)) section.hidden = name !== source;
  previewTitle.textContent = view.title;
  previewUrlLabel.textContent = view.footerLabel;
  showRefreshRate();
  syncTrayModes();
}

/** Restore persisted settings into the UI controls and state, then load the
 *  saved gallery folder (if any) so the gallery works right after startup. */
export async function applySettings(): Promise<void> {
  const saved = loadSettings();
  // The colours of the app first: the cards that follow them take them over below.
  showAppTheme(
    { primary: saved.appHuePrimary, secondary: saved.appHueSecondary },
    saved.appUseWindowColors,
    await loadWindowAccent(),
    saved.appColorCycleSince,
  );
  const appStyle = readAppStyle();
  showDarkMode({ enabled: saved.darkModeEnabled, from: saved.darkModeFrom, to: saved.darkModeTo });

  const level = clampBrightness(saved.brightness);
  brightnessRange.value = String(level);
  brightnessReadout.textContent = formatBrightnessReadout(level);

  if ([...orientationSelect.options].some((o) => o.value === saved.orientation)) {
    orientationSelect.value = saved.orientation;
  }

  state.displayModel = saved.displayModel;
  displayModelSelect.value = saved.displayModel;

  websiteUrlInput.value = saved.websiteUrl;
  showSourceSettings(saved, appStyle);
  // After the own cards are in the dropdown.
  screenModeSelect.value = saved.screenMode;

  switcherState.enabled = saved.switcherEnabled;
  switcherState.intervalMin = saved.switcherIntervalMin;
  switcherState.order = saved.switcherOrder;
  websiteState.scroll = saved.websiteScroll;

  galleryDurationSelect.value = String(saved.galleryDurationSec);
  galleryState.durationMs = saved.galleryDurationSec * 1000;

  galleryCoverCheckbox.checked = saved.galleryCover;
  galleryState.cover = saved.galleryCover;

  // Restore the gallery folder (rescans it so galleryRoot is set again).
  const folder = saved.galleryFolder;
  if (folder) {
    try {
      const result = GalleryFolderSchema.parse(await gallery.useFolder(folder));
      galleryState.files = result.files;
      showGalleryFolder(result.folder, result.files);
    } catch (error) {
      galleryState.files = [];
      // Keep showing (and saving) the path so it is not lost, and tell the user what to do.
      showGalleryFolder(folder);
      showGalleryError(t("gallery.unavailable"));
      logger.warn(`Saved gallery folder unavailable: ${ipcErrorMessage(error)}`);
    }
  }

  // Apply the restored screen mode to the UI (row visibility), without sending
  // anything to the device yet (not connected at boot).
  applyScreenModeUi();

  // If the gallery mode was restored, prepare its scene so the preview shows
  // the first image right away (startAnimation's drawFrame relies on it).
  if (state.screenMode === "gallery") {
    await prepareGallery();
    drawGalleryImage();
  }
  updateMeta();
}

export { hasCompleteSettings };
