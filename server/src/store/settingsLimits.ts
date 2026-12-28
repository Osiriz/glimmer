/** What the server cannot offer, for the shared settings store (`src/core/settingsStore.ts`). */

import type { SettingsLimits } from "../../../src/core/settingsFile";
import { sourceOf } from "../../../src/shared/settings";
import { availableSources } from "../sources/sourceTable";
import type { ServerScreenMode } from "../sources/sourceTable";
import { UNAVAILABLE_OPTIONS, withUnavailableOptions } from "../sources/unavailableOptions";
import type { UnavailableOptionName } from "../sources/unavailableOptions";

export const SERVER_LIMITS: SettingsLimits = {
  accepts: (key, value) => {
    if (key === "screenMode") return availableSources().includes(sourceOf(value as ServerScreenMode));
    if (key in UNAVAILABLE_OPTIONS) return value === UNAVAILABLE_OPTIONS[key as UnavailableOptionName].value;
    return true;
  },
  adjust: withUnavailableOptions,
};
