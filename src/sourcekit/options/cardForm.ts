/**
 * The form of a card source in the app window. The fields come from `form/form.ts` of the source and are the same as on
 * the page of the server; this puts them into the window and keeps the settings that were last loaded or saved. What the
 * buttons do is in cardFormActions.ts, which saves the settings: the two are apart to avoid an import cycle.
 */

import { APP_DEFAULT_STYLE, type AppStyle } from "../../shared/appearance/appTheme";
import type { IpcChannel } from "../../shared/ipc";
import type { AppSettings, SourceSettings } from "../../shared/settings";
import { type FormCheck, pick } from "../form/check";
import { type FormFrame, formFrame } from "../form/formFrame";
import { type Asked, FormParts, type SourceForm } from "../form/formParts";

/** What differs between the sources. */
export interface CardFormSpec<K extends keyof SourceSettings> {
  /** The block of the Content Source card the form goes into. */
  readonly section: HTMLElement;
  /** The settings of the source, from its settings.ts. */
  readonly settings: Readonly<Record<K, unknown>>;
  /** Builds the fields. */
  readonly build: (parts: FormParts) => SourceForm;
}

/** The form on the screen. */
interface Built {
  readonly parts: FormParts;
  readonly frame: FormFrame;
  readonly check: () => FormCheck;
}

/** The form of one source in the app window. */
export class CardForm<K extends keyof SourceSettings = keyof SourceSettings> {
  readonly section: HTMLElement;
  // They are set by cardFormActions.ts: the form was sent, a control changed settings, a field asks the source something,
  // the button that removes the secret was pressed.
  onSubmit: () => void = () => undefined;
  onChange: (patch: Readonly<Partial<AppSettings>>) => void = () => undefined;
  onAsk: (channel: IpcChannel, args: readonly unknown[]) => Promise<Asked<unknown>> = () =>
    Promise.resolve({ ok: false, text: "" });
  onRemoveSecret: () => Promise<void> = () => Promise.resolve();
  readonly #spec: CardFormSpec<K>;
  readonly #keys: readonly K[];
  #appColors: AppStyle = APP_DEFAULT_STYLE;
  #stored = false;
  #built: Built | null = null;

  /** @param spec what differs for this source */
  constructor(spec: CardFormSpec<K>) {
    this.#spec = spec;
    this.section = spec.section;
    this.#keys = Object.keys(spec.settings) as K[];
  }

  /** @returns the settings to save, none before the saved ones were shown; never what is only typed */
  read(): Partial<Pick<SourceSettings, K>> {
    return this.#built === null ? {} : this.settings;
  }

  /** @returns the settings of the source as they are saved */
  get settings(): Pick<SourceSettings, K> {
    return pick(this.#shown().parts.draft, this.#keys);
  }

  /** @returns all settings the form works on, with those of the source as they are saved */
  get draft(): AppSettings {
    return this.#shown().parts.draft;
  }

  /** @returns the colours of the app */
  get appColors(): AppStyle {
    return this.#appColors;
  }

  /**
   * Build the form with the saved settings.
   * @param settings the saved settings
   * @param appColors the colours of the app
   */
  show(settings: AppSettings, appColors: AppStyle): void {
    this.#appColors = appColors;
    const parts = new FormParts({
      hasSecret: () => this.#stored,
      settings: structuredClone(settings),
      settingChanged: (patch) => this.onChange(patch),
      ask: (channel, args) => this.onAsk(channel, args),
      appColors: () => this.#appColors,
      onThisPc: true,
      removeSecret: async () => {
        // It shows how it went below the buttons.
        await this.onRemoveSecret();
        return null;
      },
    });
    const { nodes, check } = this.#spec.build(parts);
    const frame = formFrame(nodes, parts.removers, () => this.onSubmit());
    this.#built = { parts, frame, check };
    this.section.replaceChildren(frame.root);
  }

  /**
   * Take over checked settings, so that the next save has them.
   * @param patch the settings of the form
   */
  keep(patch: Partial<SourceSettings>): void {
    Object.assign(this.#shown().parts.draft, patch);
  }

  /**
   * The colours of the app changed: move the sliders that show them.
   * @param appColors the colours of the app
   */
  showAppColors(appColors: AppStyle): void {
    this.#appColors = appColors;
    this.#built?.parts.appColorsChanged();
  }

  /**
   * Check what was entered and show the errors at the fields.
   * @returns the outcome
   */
  check(): FormCheck {
    const { parts, check } = this.#shown();
    const result = check();
    parts.showErrors(result.ok ? {} : result.errors);
    return result;
  }

  /**
   * Show whether a secret is stored.
   * @param stored whether one is
   */
  setStored(stored: boolean): void {
    if (stored === this.#stored) return;
    this.#stored = stored;
    this.#shown().parts.secretChanged();
  }

  /** The typed secret was stored: forget it. */
  secretStored(): void {
    this.#shown().parts.secretStored();
  }

  /** @returns the button that loads the form */
  get loadButton(): HTMLButtonElement {
    return this.#shown().frame.loadButton;
  }

  /**
   * Show the line below the buttons.
   * @param text the text, "" clears the line
   * @param failed whether it tells about a failure
   */
  say(text: string, failed = false): void {
    this.#shown().frame.say(text, failed);
  }

  /** @returns the form on the screen */
  #shown(): Built {
    if (this.#built === null) throw new Error("The form was used before the settings were shown.");
    return this.#built;
  }
}
