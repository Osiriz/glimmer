/**
 * Sends what changed in the settings to the main process, which owns them (D118). Only the difference goes out, one call after the
 * other: what changes meanwhile goes along with the next one, and so does what could not be saved.
 */

import type { AppSettings } from "../shared/settings";
import type { OwnCardOutcome } from "../sources/customapi/cardChange";
import type { OwnCard, OwnCardLook } from "../sources/customapi/ownCards";

/** The settings of the window without the own cards: those are changed one at a time. */
export type SettingsPatch = Partial<Omit<AppSettings, "customapiCards">>;

/** How the changes reach the main process. */
export interface SettingsSaverDeps {
  /** Save some settings; false when they could not be written. */
  readonly save: (patch: SettingsPatch) => Promise<boolean>;
  /** Save the colours of an own card. */
  readonly saveLook: (card: Pick<OwnCard, "id"> & OwnCardLook) => Promise<OwnCardOutcome>;
  /** Told after every try whether everything is saved now; a call that fails unexpectedly counts as not saved. */
  readonly onSaved: (saved: boolean, error?: unknown) => void;
}

/**
 * Whether two values of a setting are the same.
 * @param a one value
 * @param b the other value
 * @returns true when they are written alike
 */
const isSame = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * The look of a card.
 * @param card the card
 * @returns its id, its colours and its section for the round display
 */
function lookOf(card: OwnCard): Pick<OwnCard, "id"> & OwnCardLook {
  const { id, hue, hue2, theme, useAppColors, roundSection } = card;
  return { id, hue, hue2, theme, useAppColors, roundSection };
}

/** Saves the settings of the window. */
export class SettingsSaver {
  private readonly deps: SettingsSaverDeps;
  /** What the main process has, null until it is known. */
  private known: AppSettings | null = null;
  /** What the window shows and nobody has sent yet. */
  private wanted: AppSettings | null = null;
  private wasAskedEarly = false;
  private running: Promise<void> | null = null;

  /** @param deps the way to the main process */
  constructor(deps: SettingsSaverDeps) {
    this.deps = deps;
  }

  /**
   * Start from the settings the main process gave out. Before that nothing is saved: the window does not show them yet.
   * @param settings all settings
   * @returns whether something was to be saved before
   */
  start(settings: AppSettings): boolean {
    this.known = settings;
    return this.wasAskedEarly;
  }

  /**
   * Take over what the main process has now: what was sent, or what it changed with an own card.
   * @param changes the settings that are different
   */
  took(changes: Partial<AppSettings>): void {
    if (this.known !== null) this.known = { ...this.known, ...changes };
  }

  /**
   * Save what is different from what the main process has.
   * @param settings what the window shows
   */
  save(settings: AppSettings): void {
    if (this.known === null) {
      this.wasAskedEarly = true;
      return;
    }
    this.wanted = settings;
    this.running ??= this.run().finally(() => {
      this.running = null;
    });
  }

  /**
   * Wait for the changes made so far.
   * @returns resolves when each of them is saved or was refused
   */
  async idle(): Promise<void> {
    await this.running;
  }

  /** Send the changes until there are none left. */
  private async run(): Promise<void> {
    while (this.wanted !== null) {
      const { wanted } = this;
      this.wanted = null;
      try {
        this.deps.onSaved(await this.send(wanted));
      } catch (error) {
        this.deps.onSaved(false, error);
      }
    }
  }

  /**
   * Send one state of the window.
   * @param wanted what the window shows
   * @returns whether all of it is saved now
   */
  private async send(wanted: AppSettings): Promise<boolean> {
    let isSaved = true;
    for (const card of wanted.customapiCards) {
      const before = this.known?.customapiCards.find(({ id }) => id === card.id);
      // The window adds and deletes cards on their own way: one that is not known here is being changed right now.
      if (before === undefined || isSame(lookOf(card), lookOf(before))) continue;
      const outcome = await this.deps.saveLook(lookOf(card));
      if (outcome.ok) this.took(outcome.settings);
      else isSaved = false;
    }
    // Last, because saving the colours of a card selects it: what the window shows counts.
    const known: Readonly<Record<string, unknown>> = { ...this.known };
    const changed = Object.entries(wanted).filter(
      ([key, value]) => key !== "customapiCards" && !isSame(value, known[key]),
    );
    if (changed.length === 0) return isSaved;
    const patch: SettingsPatch = Object.fromEntries(changed);
    if (!(await this.deps.save(patch))) return false;
    this.took(patch);
    return isSaved;
  }
}
