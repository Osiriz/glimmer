/**
 * Renders the Clock card into the static template page.
 *
 * The page receives a validated card (the two accent colours) from the main process and reads the
 * time of this PC itself. Every value is written with textContent / style properties — never as
 * HTML. The time is evaluated twice per second; the page is reported as painted only when the
 * visible content really changed (once per second), and the main process captures it only then.
 */

import { CLOCK_TICK_MS } from "../intervals";
import { accentPalette } from "../../../shared/appearance/accentPalette";
import { buildClockView, buildRoundClock } from "../view";
import type { ClockView } from "../view";
import type { ClockCard } from "../model";
import { drawStrokes } from "../../../sourcekit/card/roundDraw";
import { createRenderNotifier, el, fitToDisplay, mountTickingCard } from "../../../sourcekit/card/runtime";

/**
 * Apply the two accent colours.
 * @param view the view model (carries the slider positions)
 */
function applyStyle(view: ClockView): void {
  const root = document.documentElement;
  for (const [name, value] of Object.entries(accentPalette(view.style))) root.style.setProperty(name, value);
}

/**
 * Write the round view; the page shows it on a round display only.
 * @param view the view model
 */
function showRound(view: ClockView): void {
  const round = buildRoundClock(view);
  drawStrokes(el("round-ticks"), round.ticks);
  el("round-date").textContent = round.dateText;
  el("round-hm").textContent = view.hoursMinutes;
  el("round-sec").textContent = view.seconds;
}

/**
 * Write the whole clock.
 * @param view the view model
 */
function showClock(view: ClockView): void {
  applyStyle(view);
  showRound(view);
  el("card").classList.toggle("minimal", view.minimal);
  el("date").textContent = view.dateText;
  el("week").textContent = view.weekText;
  el("hm").textContent = view.hoursMinutes;
  const [hours = "", minutes = ""] = view.hoursMinutes.split(":");
  el("hours").textContent = hours;
  el("minutes").textContent = minutes;
  el("sec").textContent = view.seconds;
  el("sec-bar").style.width = view.secondsPercent;
  el("day-pct").textContent = view.dayPercent;
  el("day-bar").style.width = view.dayPercent;
  el("year-day").textContent = view.yearDayText;
  el("year-pct").textContent = view.yearPercent;
  el("year-bar").style.width = view.yearPercent;
  el("utc").textContent = view.utcText;
  el("unix").textContent = view.unixText;
}

fitToDisplay();

mountTickingCard<ClockCard, never, ClockView>({
  tickMs: CLOCK_TICK_MS,
  notify: createRenderNotifier(400),
  // The clock has no status or error card: every card is the clock.
  isMessage: (_card): _card is never => false,
  showMessage: () => undefined,
  buildView: buildClockView,
  showView: showClock,
});
