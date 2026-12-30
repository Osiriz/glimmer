/**
 * Renders the Beszel card into the static template page. The page receives a validated card from the main process; the
 * texts and bars come from view.ts, the shared page of the sensor cards puts them in place.
 */

import { runMeterPage } from "../../../sourcekit/card/meterCard";
import { el } from "../../../sourcekit/card/runtime";
import { BESZEL_HISTORY_POINTS } from "../intervals";
import type { BeszelCard, BeszelStatusCard } from "../model";
import { buildBeszelRound, buildBeszelStatusView } from "../view";

runMeterPage<BeszelCard>(BESZEL_HISTORY_POINTS, ({ body, layout }) => {
  const { title, ...view } = buildBeszelStatusView(body as BeszelStatusCard);
  el("name").textContent = title;
  return { ...view, layout, round: buildBeszelRound(body as BeszelStatusCard) };
});
