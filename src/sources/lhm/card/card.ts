/**
 * Renders the LibreHardwareMonitor card into the static template page. The page receives a validated card from the main
 * process; the texts and bars come from view.ts, the shared page of the sensor cards puts them in place.
 */

import { runMeterPage } from "../../../sourcekit/card/meterCard";
import { LHM_HISTORY_POINTS } from "../intervals";
import type { LhmCard, LhmStatusCard } from "../model";
import { buildLhmRound, buildLhmStatusView } from "../view";

runMeterPage<LhmCard>(LHM_HISTORY_POINTS, ({ body, layout }) => {
  const { badge, badgeText, cpu, gpu, ram, network, drives } = buildLhmStatusView(
    body as LhmStatusCard,
    layout,
  );
  return {
    badge,
    badgeText,
    layout,
    meters: { cpu, gpu, ram, network },
    lists: { drives },
    round: buildLhmRound(body as LhmStatusCard, layout),
  };
});
