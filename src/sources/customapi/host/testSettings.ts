/** A settings store for the tests of what changes the own cards. */

import type { UpdateResult } from "../../../core/settingsStore";
import { AppSettingsSchema, DEFAULT_SETTINGS, withoutGoneCards } from "../../../shared/settings";
import type { AppSettings } from "../../../shared/settings";
import type { KeptCard } from "../keptCards";
import type { OwnCard } from "../ownCards";

/**
 * A settings store in memory that a test can let fail.
 * @param cards the saved cards
 * @param changes what differs from the default settings
 * @param kept the saved cards this version cannot read
 * @returns the store and its state
 */
export function memorySettings(
  cards: OwnCard[] = [],
  changes: Partial<AppSettings> = {},
  kept: KeptCard[] = [],
) {
  const world = {
    settings: { ...DEFAULT_SETTINGS, customapiCards: cards, ...changes },
    kept,
    failWrite: false,
    /** How often something was saved. */
    writes: 0,
  };
  const update = (patch: unknown): Promise<UpdateResult> => {
    if (world.failWrite) return Promise.resolve({ ok: false, reason: "writeFailed" });
    world.writes++;
    const previous = world.settings;
    world.settings = withoutGoneCards({ ...previous, ...(patch as Partial<AppSettings>) });
    const { settings } = world;
    const changed = AppSettingsSchema.keyof().options.filter(
      (key) => JSON.stringify(previous[key]) !== JSON.stringify(settings[key]),
    );
    return Promise.resolve({ ok: true, settings, previous, changed });
  };
  const dropKept = (id: string): Promise<boolean> => {
    if (world.failWrite) return Promise.resolve(false);
    world.writes++;
    world.kept = world.kept.filter((card) => card.id !== id);
    return Promise.resolve(true);
  };
  return { world, get: (): AppSettings => world.settings, kept: () => world.kept, update, dropKept };
}
