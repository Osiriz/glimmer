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
import {
  screenModeTitle,
  SWITCHER_ORDER_MAX,
  SwitcherIntervalSchema,
  SwitcherSourceSchema,
} from "../../shared/settings";
import { switcherSources } from "../../shared/content/sourceSwitcher";
import { ownNames } from "../../sources/customapi/ownCards";
import { switcherState } from "../switcherState";
import { customapiState } from "../../sources/customapi/options/state";
import { saveSettings } from "../settings";
import { restartSourceSwitcher } from "../sourceSwitcher";
import { mountBadgeList } from "./badgeList";
import type { BadgeList } from "./badgeList";
import type { SwitcherSource } from "../../shared/settings";

let badges: BadgeList<SwitcherSource> | null = null;

/**
 * The text of a badge.
 * @param source the content source
 * @returns its title
 */
function sourceLabel(source: SwitcherSource): string {
  return screenModeTitle(source, ownNames(customapiState.cards));
}

/** Show the saved switcher settings in the dialog (after they were restored, and when the own cards changed). */
export function showSwitcherSettings(): void {
  switcherEnabledCheckbox.checked = switcherState.enabled;
  switcherOptions.disabled = !switcherState.enabled;
  switcherIntervalSelect.value = String(switcherState.intervalMin);
  badges?.render();
}

/** Wire the checkbox, the interval select and the badge boxes. */
export function wireSwitcherSettings(): void {
  switcherEnabledCheckbox.addEventListener("change", () => {
    switcherState.enabled = switcherEnabledCheckbox.checked;
    switcherOptions.disabled = !switcherState.enabled;
    saveSettings();
    restartSourceSwitcher();
    logger.info(`Content Source Switcher turned ${switcherState.enabled ? "on" : "off"}.`);
  });

  switcherIntervalSelect.addEventListener("change", () => {
    switcherState.intervalMin = SwitcherIntervalSchema.catch(1).parse(Number(switcherIntervalSelect.value));
    saveSettings();
    restartSourceSwitcher();
    logger.info(`Content Source Switcher interval set to ${switcherState.intervalMin} min.`);
  });

  badges = mountBadgeList<SwitcherSource>({
    orderZone: switcherOrderZone,
    pool: switcherPool,
    items: () => switcherSources(customapiState.cards),
    parse: (value) => {
      const parsed = SwitcherSourceSchema.safeParse(value);
      return parsed.success ? parsed.data : null;
    },
    label: sourceLabel,
    removeLabel: (source) => t("switcher.remove", { name: sourceLabel(source) }),
    emptyText: t("switcher.empty"),
    min: 0,
    max: SWITCHER_ORDER_MAX,
    getOrder: () => switcherState.order,
    onChange: (order) => {
      switcherState.order = order;
      saveSettings();
      restartSourceSwitcher();
      logger.info(`Content Source Switcher: ${order.length} source(s) in the rotation.`);
    },
  });
}
