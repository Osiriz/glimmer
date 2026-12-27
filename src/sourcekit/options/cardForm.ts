/**
 * The form of a card source in the app window. The fields come from `form/form.ts` of the source and are the same as on
 * the page of the server; this puts them into the window and keeps the settings that were last loaded or saved. What the
 * buttons do is in cardFormActions.ts, which saves the settings: the two are apart to avoid an import cycle.
 */

import type { SourceSettings } from "../../shared/settings";
import type { FormCheck } from "../form/check";
import { type FormFrame, formFrame } from "../form/formFrame";
import { FormParts, type SourceForm } from "../form/formParts";

/** What differs between the sources. */
export interface CardFormSpec<K extends keyof SourceSettings> {
  /** The block of the Content Source card the form goes into. */
  readonly section: HTMLElement;
  /** The settings of the source. */
  readonly keys: readonly K[];
  /** Builds the fields. */
  readonly build: (parts: FormParts, saved: Pick<SourceSettings, K>) => SourceForm;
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
  // Both are set by cardFormActions.ts: the form was sent, the button that removes the secret was pressed.
  onSubmit: () => void = () => undefined;
  onRemoveSecret: () => Promise<void> = () => Promise.resolve();
  readonly #spec: CardFormSpec<K>;
  #saved: Partial<Pick<SourceSettings, K>> = {};
  #stored = false;
  #built: Built | null = null;

  /** @param spec what differs for this source */
  constructor(spec: CardFormSpec<K>) {
    this.#spec = spec;
    this.section = spec.section;
  }

  /** @returns the settings to save: those last shown or kept, never what is only typed */
  read(): Partial<Pick<SourceSettings, K>> {
    return this.#saved;
  }

  /**
   * Build the form with the saved settings.
   * @param settings the saved settings
   */
  show(settings: Pick<SourceSettings, K>): void {
    const saved = Object.fromEntries(this.#spec.keys.map((key) => [key, settings[key]])) as Pick<
      SourceSettings,
      K
    >;
    this.#saved = saved;
    const parts = new FormParts({
      hasSecret: () => this.#stored,
      storesOnThisPc: true,
      removeSecret: async () => {
        // It shows how it went below the buttons.
        await this.onRemoveSecret();
        return null;
      },
    });
    const { nodes, check } = this.#spec.build(parts, saved);
    const frame = formFrame(nodes, parts.removers, () => this.onSubmit());
    this.#built = { parts, frame, check };
    this.section.replaceChildren(frame.root);
  }

  /**
   * Take over checked settings, so that the next save has them.
   * @param patch the settings of the form
   */
  keep(patch: Partial<SourceSettings>): void {
    this.#saved = { ...this.#saved, ...patch };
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
    this.#stored = stored;
    this.#shown().parts.secretChanged();
  }

  /** Forget the typed secret (it was stored). */
  clearSecret(): void {
    this.#shown().parts.clearSecret();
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
