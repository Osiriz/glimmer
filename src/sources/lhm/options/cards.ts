/**
 * The "Cards" badge boxes of the LibreHardwareMonitor form: which cards the screen shows and in
 * which order, at most LHM_MAX_CARDS and at least one. The boxes are the generic badge list
 * control (controls/badgeList.ts); this file connects them to the layout setting and sends every
 * change to the running card (no new request, like the colours).
 */

import { t } from "../../../shared/i18n/translate";
import { logger } from "../../../renderer/elements";
import { lhm } from "./bridge";
import { lhmCardsOrderZone, lhmCardsPool } from "./elements";
import { LHM_CARD_IDS, LHM_CARD_TITLE_KEYS, LHM_MAX_CARDS, LhmCardIdSchema } from "../model";
import type { LhmCardId } from "../model";
import { saveSettings } from "../../../renderer/settings";
import { mountBadgeList } from "../../../renderer/controls/badgeList";
import type { BadgeList } from "../../../renderer/controls/badgeList";
import { lhmState } from "./state";

let badges: BadgeList<LhmCardId> | null = null;

/** Draw the boxes from the saved layout (call after the settings were restored). */
export function showLhmCards(): void {
  badges?.render();
}

/** Wire the badge boxes of the LibreHardwareMonitor cards. */
export function wireLhmCards(): void {
  badges = mountBadgeList<LhmCardId>({
    orderZone: lhmCardsOrderZone,
    pool: lhmCardsPool,
    items: () => LHM_CARD_IDS,
    parse: (value) => {
      const parsed = LhmCardIdSchema.safeParse(value);
      return parsed.success ? parsed.data : null;
    },
    label: (card) => t(LHM_CARD_TITLE_KEYS[card]),
    removeLabel: (card) => t("lhm.cardRemove", { name: t(LHM_CARD_TITLE_KEYS[card]) }),
    emptyText: t("lhm.cardsEmpty"),
    min: 1,
    max: LHM_MAX_CARDS,
    getOrder: () => lhmState.layout,
    onChange: (order) => {
      lhmState.layout = order;
      lhm.setLayout(order);
      saveSettings();
      logger.info(`LibreHardwareMonitor: ${order.length} card(s) on the screen.`);
    },
  });
}
