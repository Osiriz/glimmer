/**
 * What a change of the settings or of a secret does to the running server: the
 * brightness goes to the panel, a new orientation reconnects it, a changed switcher setting restarts the rotation, and
 * the source on the display is put there again when something it is made of changed. The one place that knows which
 * setting belongs to which source.
 */

import { redactPaths } from "../../../src/shared/diagnostics/redactPaths";
import { sourceOf, TEMPLATE_MODES } from "../../../src/shared/settings";
import type { AppSettings, TemplateMode } from "../../../src/shared/settings";
import { SOURCES } from "../../../src/sources/registry";
import type { SourceControl } from "./sourceManager";
import type { ServerScreenMode, ServerSource } from "./sourceTable";
import { errorMessage } from "../../../src/shared/diagnostics/errorMessage";

/** The names of the settings. */
type SettingKey = keyof AppSettings;

/**
 * The colours of the app, which the cards that follow them depend on. The start of the colour cycle is one of them:
 * a card that starts again when it is turned on or off has the colours of the moment, and the own ones after it.
 */
const APP_COLOURS: readonly SettingKey[] = ["appHuePrimary", "appHueSecondary", "appColorCycleSince"];

/** The settings each source is made of: a change of one of them starts that source again. */
export const MODE_SETTING_KEYS: Readonly<Record<ServerSource, readonly SettingKey[]>> = {
  website: ["websiteUrl", "websiteScroll"],
  gallery: ["galleryFolder", "galleryDurationSec", "galleryCover"],
  ...(Object.fromEntries(
    TEMPLATE_MODES.map((mode): [TemplateMode, readonly SettingKey[]] => {
      const { settingKeys, followsAppColors } = SOURCES[mode];
      return [mode, followsAppColors ? [...settingKeys, ...APP_COLOURS] : settingKeys];
    }),
  ) as Record<TemplateMode, readonly SettingKey[]>),
};

/** The settings of the Content Source Switcher: a change restarts the rotation. */
const SWITCHER_KEYS: ReadonlySet<SettingKey> = new Set([
  "switcherEnabled",
  "switcherIntervalMin",
  "switcherOrder",
]);

/** The settings the colour of the LEDs of the display is made of. */
const LED_KEYS: ReadonlySet<SettingKey> = new Set(["ledBrightness", "appHuePrimary", "appColorCycleSince"]);

/** What the controller needs from the display. */
export interface DisplayControl {
  /** Send the brightness of the settings to the panel. */
  applyBrightness(): Promise<void>;
  /** Give the LEDs on the back of the panel the colour of the settings. */
  applyLeds(): Promise<void>;
  /** Connect again with the orientation of the settings. */
  applyOrientation(): void;
  /** Connect again as the display model of the settings. */
  applyModel(): void;
}

/** What the controller needs. */
export interface ContentControllerOptions {
  readonly sources: SourceControl;
  readonly display: DisplayControl;
  /** The settings now. */
  readonly settings: () => AppSettings;
  /** Stop the Content Source Switcher until it is started again. */
  readonly stopSwitcher: () => void;
  /** Start the Content Source Switcher again with the new settings. */
  readonly restartSwitcher: () => void;
  /** Start the colour cycle again with the new settings (its start time changed). */
  readonly restartColorCycle: () => void;
  readonly log: { info(message: string): void; warn(message: string): void };
}

/** What a change did to the display. */
export interface ApplyOutcome {
  /** The source that was put on the display, null when none had to be. */
  readonly shown: ServerScreenMode | null;
  /** Why that source could not be started; the one shown before stays. */
  readonly error?: string;
}

/**
 * A short description of an error, for the log and for the page: a system error quotes a path, which is masked.
 * @param error the thrown value
 * @returns its message
 */
function describeError(error: unknown): string {
  return redactPaths(errorMessage(error));
}

/** Applies changes to the running server, one after the other. */
export class ContentController {
  private readonly options: ContentControllerOptions;
  private queue: Promise<unknown> = Promise.resolve();

  /** @param options the sources, the display and the settings */
  constructor(options: ContentControllerOptions) {
    this.options = options;
  }

  /**
   * Apply saved settings.
   * @param changed the settings that changed
   * @returns what was put on the display
   */
  applyChange(changed: readonly SettingKey[]): Promise<ApplyOutcome> {
    return this.enqueue(async () => {
      const { sources, display } = this.options;
      const orientation = changed.includes("orientation");
      if (orientation) display.applyOrientation();
      // Also with a new orientation: that alone does not reach a connection that is just being made.
      if (changed.includes("displayModel")) display.applyModel();
      else if (!orientation && changed.includes("brightness")) await display.applyBrightness();
      if (changed.includes("appColorCycleSince")) this.options.restartColorCycle();
      if (changed.some((key) => LED_KEYS.has(key))) await display.applyLeds();
      const current = sources.current;
      let target: ServerScreenMode | null = null;
      if (changed.includes("screenMode")) target = this.options.settings().screenMode as ServerScreenMode;
      else if (
        current !== null &&
        (orientation || MODE_SETTING_KEYS[sourceOf(current)].some((key) => changed.includes(key)))
      ) {
        target = current;
      }
      // A turn of the rotation while the picked source starts would queue behind it and replace it.
      if (changed.includes("screenMode")) this.options.stopSwitcher();
      const outcome = await this.show(target);
      // Also after a source was picked by hand: it stays for a whole interval, counted from when it is shown.
      if (changed.includes("screenMode") || changed.some((key) => SWITCHER_KEYS.has(key))) {
        this.options.restartSwitcher();
      }
      return outcome;
    });
  }

  /**
   * Something a source depends on changed beside the settings (its secret, the login of the webpage): it starts again
   * when it is on the display, or when it is the one the settings ask for and the display shows something else only
   * because it could not start before.
   * @param mode the source
   * @returns what was put on the display
   */
  startAgain(mode: ServerScreenMode): Promise<ApplyOutcome> {
    return this.enqueue(async () => {
      const settings = this.options.settings();
      const current = this.options.sources.current;
      const wanted = settings.screenMode === mode && !settings.switcherEnabled;
      return this.show(current === mode || wanted ? mode : null);
    });
  }

  /**
   * Put a source on the display; a failure is logged and returned, never thrown.
   * @param mode the source, null for none
   * @returns what happened
   */
  private async show(mode: ServerScreenMode | null): Promise<ApplyOutcome> {
    if (mode === null) return { shown: null };
    try {
      await this.options.sources.show(mode);
      return { shown: mode };
    } catch (error) {
      this.options.log.warn(`The ${mode} source could not be started (${describeError(error)}).`);
      return { shown: null, error: describeError(error) };
    }
  }

  /**
   * Run a change after the ones before it.
   * @param change the change
   * @returns its result
   */
  private enqueue<T>(change: () => Promise<T>): Promise<T> {
    const result = this.queue.then(change);
    this.queue = result.catch(() => undefined);
    return result;
  }
}
