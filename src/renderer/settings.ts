/**
 * Renderer-side settings persistence and application. The schema lives in
 * src/shared/settings.ts, the settings themselves in the main process (D118);
 * this module applies them to the UI controls and runtime state and sends back
 * what changed (settingsSaver.ts).
 */

import { t } from "../shared/i18n/translate";
import {
  DEFAULT_SETTINGS,
  parseOrientationSetting,
  parseScreenMode,
  parseSettings,
  cardSource,
} from "../shared/settings";
import type { AppSettings, BuiltInMode, TemplateMode } from "../shared/settings";
import { ownNames } from "../sources/customapi/ownCards";
import { OwnCardOutcomeSchema } from "../sources/customapi/cardChange";
import type { CardList } from "../sources/customapi/cardChange";
import { customapi } from "../sources/customapi/options/bridge";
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
  ledRange,
  ledReadout,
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
  settingsBridge,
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
import { showSettingsProblem } from "./controls/settingsStatus";
import { SettingsSaver } from "./settingsSaver";
import { state } from "./state";
import { syncTrayModes } from "./trayModes";
import { readSourceSettings, showSourceSettings, SOURCE_FORMS } from "./sourceForms";
import { loadWindowAccent } from "./windowAccent";

/** The parts of the Content Source card that belong to the app's own modes; those of the card sources are in SOURCE_FORMS. */
const APP_SECTIONS: Readonly<Record<Exclude<BuiltInMode, TemplateMode | "test">, HTMLElement>> = {
  website: websiteForm,
  gallery: galleryRow,
};

/** Whether the last try to save the settings failed. */
let saveFailed = false;

/** Sends what changed to the main process. */
const saver = new SettingsSaver({
  save: async (patch) => (await settingsBridge.save(patch)) === true,
  saveLook: async (card) => OwnCardOutcomeSchema.parse(await customapi.change({ action: "look", ...card })),
  onSaved: (saved, error) => {
    // The app goes on with what it shows, and what is not saved goes along with the next change.
    if (saved !== saveFailed) return;
    saveFailed = !saved;
    showSettingsProblem(saved ? null : "saveFailed");
    // A file that could not be written is in the log already.
    if (error !== undefined) logger.warn(`The settings could not be saved: ${ipcErrorMessage(error)}`);
  },
});

/**
 * Take over what the main process saved with an own card.
 * @param list the cards, the selection and the rotation
 */
export function tookOwnCards(list: CardList): void {
  saver.took(list);
}

/**
 * Wait for the changes made so far.
 * @returns resolves when each of them is saved or was refused
 */
export function settingsSaved(): Promise<void> {
  return saver.idle();
}

/** Save what changed in the current UI/runtime state (best effort). */
export function saveSettings(): void {
  const settings: AppSettings = {
    brightness: Number(brightnessRange.value),
    orientation: parseOrientationSetting(orientationSelect.value),
    ledBrightness: Number(ledRange.value),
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
  saver.save(settings);
  // URL / folder / SteamID / server / place may have changed: keep the tray shortcuts current.
  syncTrayModes();
}

/** Ask the main process for the saved settings.
 *  @returns the validated settings, the defaults when they cannot be read */
async function loadSettings(): Promise<AppSettings> {
  try {
    const settings = parseSettings(await settingsBridge.load());
    if (settings !== null) return settings;
    logger.warn("The saved settings are no object, all defaults are used.");
  } catch (error) {
    logger.warn(`The saved settings cannot be read: ${ipcErrorMessage(error)}`);
  }
  return DEFAULT_SETTINGS;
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

/** Restore the saved settings into the UI controls and state. Only then changes are saved: before, the controls do not
 *  show what the user has set. */
export async function applySettings(): Promise<void> {
  const saved = await loadSettings();
  try {
    await showSettings(saved);
  } finally {
    // Loading the folder of the gallery can take a while: a control the user changed meanwhile is saved now.
    if (saver.start(saved)) saveSettings();
  }
}

/** Show settings in the UI controls and state, then load the
 *  saved gallery folder (if any) so the gallery works right after startup.
 *  @param saved the settings */
async function showSettings(saved: AppSettings): Promise<void> {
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
  ledRange.value = String(saved.ledBrightness);
  ledReadout.textContent = `${saved.ledBrightness}%`;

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
