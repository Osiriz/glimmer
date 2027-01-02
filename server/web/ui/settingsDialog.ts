/**
 * The settings dialog, as in the Windows app: the language of the page, the Content Source Switcher, the display (its
 * model, orientation and brightness, and the button against image retention), the colours of the app (the two sliders and the colour cycle) and the dark mode. Everything saves at
 * once, as in the app. Thin DOM code: the dialog itself is in `index.html`.
 */

import { mountBadgeList } from "../../../src/renderer/controls/badgeList";
import { wireModalDialog } from "../../../src/renderer/controls/modalDialog";
import { APP_DEFAULT_STYLE } from "../../../src/shared/appearance/appTheme";
import { DARK_MODE_DEFAULT, darkModeFromFields, formatDayMinute } from "../../../src/shared/display/darkMode";
import type { DarkModeSetting } from "../../../src/shared/display/darkMode";
import { buildLanguageChoices } from "../../../src/shared/i18n/languageChoices";
import { type Language, LanguagePreferenceSchema } from "../../../src/shared/i18n/languages";
import { t } from "../../../src/shared/i18n/translate";
import {
  BRIGHTNESS_MAX,
  screenModeTitle,
  SWITCHER_ORDER_MAX,
  SwitcherIntervalSchema,
} from "../../../src/shared/settings";
import { ownNames } from "../../../src/sources/customapi/ownCards";
import type { PageMode } from "../formModes";
import { LANGUAGE_STORAGE_KEY, readLanguagePreference } from "../pageLanguage";
import type { PageState } from "../state";
import { swatchColor } from "../../../src/sourcekit/form/controls";
import { byId } from "./dom";
import { appColorsNow, applyAppColors, onAppColorStep } from "./theme";

/** What the dialog needs from the page. */
export interface SettingsDialogOptions {
  /** Save settings on the server. */
  readonly save: (patch: Record<string, unknown>) => void;
  /** Start or end a run against image retention. */
  readonly setRetention: (running: boolean) => void;
  /** @returns the sources and own cards the rotation may show */
  readonly rotatable: () => readonly PageMode[];
  /** The language "system" stands for in this browser. */
  readonly systemLanguage: Language;
  /** Called after the language was changed (the page reloads to draw every text again). */
  readonly onLanguage: () => void;
}

/** The dialog. */
export interface SettingsDialog {
  /**
   * Show the saved settings in the dialog.
   * @param state the state of the page
   */
  readonly show: (state: PageState) => void;
}

/**
 * Wire the settings dialog of the shell.
 * @param options the page's callbacks
 * @returns the dialog
 */
export function mountSettingsDialog(options: SettingsDialogOptions): SettingsDialog {
  wireModalDialog(
    byId<HTMLDialogElement>("settings-dialog"),
    byId<HTMLButtonElement>("settings-open"),
    byId<HTMLButtonElement>("settings-close"),
  );
  let order: PageMode[] = [];
  let cards: PageState["settings"]["customapiCards"] = [];
  const titleOf = (mode: PageMode): string => screenModeTitle(mode, ownNames(cards));

  // Language: a choice of this browser.
  const language = byId<HTMLSelectElement>("language-select");
  language.replaceChildren(
    ...buildLanguageChoices(options.systemLanguage).map((choice) => new Option(choice.label, choice.value)),
  );
  language.value = readLanguagePreference(window.localStorage.getItem(LANGUAGE_STORAGE_KEY));
  language.addEventListener("change", () => {
    const choice = LanguagePreferenceSchema.safeParse(language.value);
    if (!choice.success) return;
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, choice.data);
    options.onLanguage();
  });

  // The Content Source Switcher.
  const enabled = byId<HTMLInputElement>("switcher-enabled");
  const interval = byId<HTMLSelectElement>("switcher-interval");
  const group = byId<HTMLFieldSetElement>("switcher-options");
  enabled.addEventListener("change", () => {
    group.disabled = !enabled.checked;
    options.save({ switcherEnabled: enabled.checked });
  });
  interval.addEventListener("change", () => {
    options.save({ switcherIntervalMin: SwitcherIntervalSchema.catch(1).parse(Number(interval.value)) });
  });
  const badges = mountBadgeList<PageMode>({
    orderZone: byId("switcher-order"),
    pool: byId("switcher-pool"),
    items: options.rotatable,
    parse: (value) => options.rotatable().find((mode) => mode === value) ?? null,
    label: titleOf,
    removeLabel: (mode) => t("switcher.remove", { name: titleOf(mode) }),
    emptyText: t("switcher.empty"),
    min: 0,
    max: SWITCHER_ORDER_MAX,
    getOrder: () => order,
    onChange: (next) => {
      order = next;
      options.save({ switcherOrder: next });
    },
  });

  // Display.
  const model = byId<HTMLSelectElement>("display-model");
  model.addEventListener("change", () => options.save({ displayModel: model.value }));
  const orientation = byId<HTMLSelectElement>("orientation");
  orientation.addEventListener("change", () => options.save({ orientation: orientation.value }));
  const brightness = byId<HTMLInputElement>("brightness");
  const readout = byId("brightness-readout");
  brightness.max = String(BRIGHTNESS_MAX);
  const say = (): void => {
    readout.textContent = t("settings.brightnessReadout", { level: brightness.value, max: BRIGHTNESS_MAX });
  };
  brightness.addEventListener("input", say);
  brightness.addEventListener("change", () => options.save({ brightness: Number(brightness.value) }));
  const led = byId<HTMLInputElement>("led-brightness");
  const sayLed = (): void => {
    byId("led-brightness-readout").textContent = `${led.value}%`;
  };
  led.addEventListener("input", sayLed);
  led.addEventListener("change", () => options.save({ ledBrightness: Number(led.value) }));

  // Against image retention: the server runs it, the page only counts down between two states.
  const retention = byId<HTMLButtonElement>("retention-btn");
  let retentionEndsAt: number | null = null;
  let countdown: ReturnType<typeof setInterval> | undefined;
  const sayRetention = (): void => {
    retention.textContent =
      retentionEndsAt === null
        ? t("settings.retentionStart")
        : t("settings.retentionStop", {
            n: Math.max(1, Math.ceil((retentionEndsAt - performance.now()) / 1000)),
          });
  };
  retention.addEventListener("click", () => options.setRetention(retentionEndsAt === null));

  // Colours of the app.
  const primary = byId<HTMLInputElement>("app-hue-primary");
  const secondary = byId<HTMLInputElement>("app-hue-secondary");
  const cycle = byId<HTMLInputElement>("app-color-cycle");
  const paintSwatches = (): void => {
    byId("app-swatch-primary").style.background = swatchColor(Number(primary.value), false);
    byId("app-swatch-secondary").style.background = swatchColor(Number(secondary.value), true);
  };
  const paint = (): void => {
    applyAppColors(Number(primary.value), Number(secondary.value));
    paintSwatches();
  };
  // While the colour cycle runs the sliders show its colours and cannot be moved; the page paints itself (`theme.ts`).
  const lock = (locked: boolean): void => {
    primary.disabled = locked;
    secondary.disabled = locked;
  };
  onAppColorStep((style) => {
    if (!cycle.checked) return;
    primary.value = String(style.primary);
    secondary.value = String(style.secondary);
    paintSwatches();
  });
  // The start time is the server's: it replaces what the page sends (a browser's clock may be wrong).
  cycle.addEventListener("change", () => {
    lock(cycle.checked);
    options.save({ appColorCycleSince: cycle.checked ? Date.now() : null });
  });
  for (const [slider, key] of [
    [primary, "appHuePrimary"],
    [secondary, "appHueSecondary"],
  ] as const) {
    slider.addEventListener("input", paint);
    slider.addEventListener("change", () => options.save({ [key]: Number(slider.value) }));
  }
  byId("app-colors-reset").addEventListener("click", () => {
    primary.value = String(APP_DEFAULT_STYLE.primary);
    secondary.value = String(APP_DEFAULT_STYLE.secondary);
    cycle.checked = false;
    lock(false);
    paint();
    options.save({
      appHuePrimary: APP_DEFAULT_STYLE.primary,
      appHueSecondary: APP_DEFAULT_STYLE.secondary,
      appColorCycleSince: null,
    });
  });

  // Dark mode: on or off and the daily period; the server applies it to every picture it sends to the display.
  const darkEnabled = byId<HTMLInputElement>("dark-mode-enabled");
  const darkFrom = byId<HTMLInputElement>("dark-mode-from");
  const darkTo = byId<HTMLInputElement>("dark-mode-to");
  const darkTimes = byId<HTMLFieldSetElement>("dark-mode-times");
  let darkMode: DarkModeSetting = DARK_MODE_DEFAULT;
  const showDark = (setting: DarkModeSetting): void => {
    darkMode = setting;
    darkEnabled.checked = setting.enabled;
    darkFrom.value = formatDayMinute(setting.from);
    darkTo.value = formatDayMinute(setting.to);
    darkTimes.disabled = !setting.enabled;
  };
  for (const control of [darkEnabled, darkFrom, darkTo]) {
    control.addEventListener("change", () => {
      showDark(darkModeFromFields(darkEnabled.checked, darkFrom.value, darkTo.value, darkMode));
      options.save({
        darkModeEnabled: darkMode.enabled,
        darkModeFrom: darkMode.from,
        darkModeTo: darkMode.to,
      });
    });
  }

  return {
    show: (state) => {
      const { settings } = state;
      cards = settings.customapiCards;
      order = settings.switcherOrder.filter((source): source is PageMode =>
        options.rotatable().some((mode) => mode === source),
      );
      enabled.checked = settings.switcherEnabled;
      group.disabled = !settings.switcherEnabled;
      interval.value = String(settings.switcherIntervalMin);
      badges.render();
      model.value = settings.displayModel;
      orientation.value = settings.orientation;
      brightness.value = String(settings.brightness);
      say();
      const { state: connection, retentionRemainingMs, dimming } = state.display;
      brightness.disabled = !dimming;
      byId("brightness-fixed").hidden = dimming;
      byId("led-row").hidden = !state.display.leds;
      led.value = String(settings.ledBrightness);
      sayLed();
      retentionEndsAt = retentionRemainingMs === null ? null : performance.now() + retentionRemainingMs;
      retention.disabled = connection !== "connected";
      clearInterval(countdown);
      if (retentionEndsAt !== null) countdown = setInterval(sayRetention, 500);
      sayRetention();
      const cycling = settings.appColorCycleSince !== null;
      const own = { primary: settings.appHuePrimary, secondary: settings.appHueSecondary };
      const colours = cycling ? appColorsNow(own) : own;
      cycle.checked = cycling;
      lock(cycling);
      primary.value = String(colours.primary);
      secondary.value = String(colours.secondary);
      paint();
      showDark({
        enabled: settings.darkModeEnabled,
        from: settings.darkModeFrom,
        to: settings.darkModeTo,
      });
      byId("app-version").textContent = t("settings.version", { version: state.version });
    },
  };
}
