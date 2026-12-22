/**
 * Content Source Switcher section of the settings dialog: the checkbox, the interval select and
 * the two badge boxes (rotation order on top, all sources below). The badge boxes are the generic
 * badge list control (controls/badgeList.ts); this file connects them to the switcher settings.
 */

import { t } from "../../shared/i18n/translate";
import {
  logger,
  switcherEnabledCheckbox,
  switcherIntervalSelect,
  switcherOptions,
  switcherOrderZone,
  switcherPool,
} from "../elements";
import { SwitcherIntervalSchema, SwitcherSourceSchema } from "../../shared/settings";
import { sourceLabel, SWITCHER_SOURCES } from "../../shared/content/sourceSwitcher";
import { saveSettings } from "../settings";
import { restartSourceSwitcher } from "../sourceSwitcher";
import { state } from "../state";
import { mountBadgeList } from "./badgeList";
import type { BadgeList } from "./badgeList";
import type { SwitcherSource } from "../../shared/settings";

let badges: BadgeList<SwitcherSource> | null = null;

/** Show the saved switcher settings in the dialog (call after the settings were restored). */
export function showSwitcherSettings(): void {
  switcherEnabledCheckbox.checked = state.switcherEnabled;
  switcherOptions.disabled = !state.switcherEnabled;
  switcherIntervalSelect.value = String(state.switcherIntervalMin);
  badges?.render();
}

/** Wire the checkbox, the interval select and the badge boxes. */
export function wireSwitcherSettings(): void {
  switcherEnabledCheckbox.addEventListener("change", () => {
    state.switcherEnabled = switcherEnabledCheckbox.checked;
    switcherOptions.disabled = !state.switcherEnabled;
    saveSettings();
    restartSourceSwitcher();
    logger.info(`Content Source Switcher turned ${state.switcherEnabled ? "on" : "off"}.`);
  });

  switcherIntervalSelect.addEventListener("change", () => {
    state.switcherIntervalMin = SwitcherIntervalSchema.catch(1).parse(Number(switcherIntervalSelect.value));
    saveSettings();
    restartSourceSwitcher();
    logger.info(`Content Source Switcher interval set to ${state.switcherIntervalMin} min.`);
  });

  badges = mountBadgeList<SwitcherSource>({
    orderZone: switcherOrderZone,
    pool: switcherPool,
    items: SWITCHER_SOURCES,
    parse: (value) => {
      const parsed = SwitcherSourceSchema.safeParse(value);
      return parsed.success ? parsed.data : null;
    },
    label: sourceLabel,
    removeLabel: (source) => t("switcher.remove", { name: sourceLabel(source) }),
    emptyText: t("switcher.empty"),
    min: 0,
    max: SWITCHER_SOURCES.length,
    getOrder: () => state.switcherOrder,
    onChange: (order) => {
      state.switcherOrder = order;
      saveSettings();
      restartSourceSwitcher();
      logger.info(`Content Source Switcher: ${order.length} source(s) in the rotation.`);
    },
  });
}
