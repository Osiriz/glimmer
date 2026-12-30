/**
 * Renders the Weather forecast card into the static template page.
 *
 * The page receives a validated card from the main process and writes every
 * value with textContent / dataset / style properties — never as HTML. The
 * view model (texts, icon names, bar heights) comes from the pure
 * buildWeatherView; the page re-evaluates it once a minute because it depends
 * on the current time (next hours, radar window, day names). The main process
 * captures the page only when this page reports that it changed.
 */

import { buildWeatherView } from "../view";
import type { DayView, HourView, IconName, WeatherView } from "../view";
import type { WeatherCard } from "../model";
import { drawStrokes } from "../../../sourcekit/card/roundDraw";
import {
  createRenderNotifier,
  el,
  fitToDisplay,
  mountTickingCard,
  setRoundMessage,
} from "../../../sourcekit/card/runtime";

/** How often the view is re-evaluated (its texts change at most once a minute). */
const TICK_MS = 60_000;
/** Smallest bar height (percent): an empty slot stays visible as a muted stub. */
const MIN_BAR_PERCENT = 14;
/** From this rain chance (percent) on, a probability is highlighted. */
const RAIN_CHANCE_PERCENT = 10;
/** Hour slots and day rows of the template; the style sheet shows as many as the layout holds. */
const HOUR_SLOTS = 8;
const DAY_ROWS = 7;
/** Separator between the low and the high of a day range (as built by buildWeatherView). */
const RANGE_SEPARATOR = " / ";

/**
 * Look up a required field inside a repeated block of the static template.
 * @param root the block (hour slot or day row)
 * @param name the data-field value
 * @returns the element
 * @throws Error when the block lacks the field
 */
function field(root: HTMLElement, name: string): HTMLElement {
  const found = root.querySelector<HTMLElement>(`[data-field="${name}"]`);
  if (!found) throw new Error(`Template field ${name} is missing in #${root.id}.`);
  return found;
}

/**
 * Point an icon at a sprite symbol.
 * @param icon the `<svg class="icon">` element (holds one `<use>`)
 * @param name the icon name (symbol id is "i-" + name)
 * @throws Error when the svg has no `<use>` child
 */
function setIcon(icon: Element, name: IconName): void {
  const use = icon.querySelector("use");
  if (!use) throw new Error("Template icon without <use>.");
  use.setAttribute("href", `#i-${name}`);
}

/**
 * The icon element of a block.
 * @param root the block (hour slot or day row)
 * @returns its `<svg class="icon">`
 * @throws Error when the block has no icon
 */
function iconOf(root: HTMLElement): Element {
  const icon = root.querySelector(".icon");
  if (!icon) throw new Error(`Template icon is missing in #${root.id}.`);
  return icon;
}

/**
 * Write a rain chance and highlight it when rain is likely.
 * @param target the probability element
 * @param text the probability text (the placeholder parses to NaN: no chance known)
 */
function showProb(target: HTMLElement, text: string): void {
  target.textContent = text;
  target.dataset["rain"] = String(Number.parseInt(text, 10) >= RAIN_CHANCE_PERCENT);
}

/**
 * Write the "low / high" range of a day, with a muted separator.
 * @param target the range element
 * @param text the range text ("2° / 7°")
 */
function showRange(target: HTMLElement, text: string): void {
  const parts = text.split(RANGE_SEPARATOR);
  const [low, high] = parts;
  if (parts.length !== 2 || low === undefined || high === undefined) {
    target.textContent = text;
    return;
  }
  const sep = document.createElement("span");
  sep.className = "sep";
  sep.textContent = "/";
  target.replaceChildren(`${low} `, sep, ` ${high}`);
}

/**
 * Write one slot of the hourly strip (an absent view hides the slot).
 * @param index the slot index
 * @param view the slot's texts and icon, or undefined when the data ran out
 */
function showHour(index: number, view: HourView | undefined): void {
  const slot = el(`hour-${index}`);
  slot.hidden = view === undefined;
  if (!view) return;
  field(slot, "time").textContent = view.timeText;
  showProb(field(slot, "prob"), view.probText);
  field(slot, "temp").textContent = view.tempText;
  setIcon(iconOf(slot), view.icon);
}

/**
 * Write one row of the daily outlook (an absent view hides the row).
 * @param index the row index
 * @param view the row's texts and icon, or undefined when the data ran out
 */
function showDay(index: number, view: DayView | undefined): void {
  const row = el(`day-${index}`);
  row.hidden = view === undefined;
  if (!view) return;
  field(row, "name").textContent = view.nameText;
  showProb(field(row, "prob"), view.probText);
  showRange(field(row, "range"), view.rangeText);
  setIcon(iconOf(row), view.icon);
}

/**
 * Write the rain radar: eight bars, or a sentence when no rain is expected.
 * @param view the radar view
 */
function showRadar(view: WeatherView["radar"]): void {
  el("radar-max").textContent = view.maxText;
  const bars = el("bars");
  const empty = view.bars.length === 0;
  // Without data a larger display makes this panel small (card.css).
  el("forecast").dataset["radar"] = empty ? "none" : "known";
  el("graph").hidden = empty || view.dryUntilText !== null;
  el("radar-dry").hidden = !empty && view.dryUntilText === null;
  el("radar-dry-text").textContent =
    view.dryUntilText === null ? "No radar data" : `No rain until ${view.dryUntilText}`;
  // The check mark belongs to "no rain", not to a missing forecast (an svg has no `hidden` property).
  el("radar-ok").toggleAttribute("hidden", view.dryUntilText === null);
  const peak = Math.max(0, ...view.bars);
  [...bars.children].forEach((bar, index) => {
    if (!(bar instanceof HTMLElement)) return;
    const value = view.bars[index] ?? 0;
    bar.dataset["rain"] = String(value > 0);
    bar.dataset["peak"] = String(value > 0 && value === peak);
    bar.style.height = `${Math.max(MIN_BAR_PERCENT, Math.round(value * 100))}%`;
  });
}

/**
 * Write one hourly forecast in the round strip.
 * @param index the slot index
 * @param view the forecast slot, or undefined to hide it
 */
function showRoundHour(index: number, view: HourView | undefined): void {
  const slot = el(`round-hour-${index}`);
  slot.hidden = view === undefined;
  if (!view) return;
  field(slot, "time").textContent = view.timeText;
  field(slot, "temp").textContent = view.tempText;
  setIcon(iconOf(slot), view.icon);
}

/**
 * Write the round weather view using the shared round drawing helper.
 * @param view the full forecast view
 */
function showRoundForecast(view: WeatherView): void {
  const round = view.round;
  const section = el("round");
  section.hidden = false;
  section.dataset["sky"] = view.sky;
  drawStrokes(el("round-sunpath"), round.sunStrokes);
  el("round-place").textContent = round.titleText;
  el("round-temp").textContent = round.tempText;
  el("round-condition").textContent = round.conditionText;
  const range = el("round-range");
  range.hidden = round.dailyRangeText === null;
  range.textContent = round.dailyRangeText ?? "";
  el("round-temp").style.fontSize = `${Math.max(22, Math.min(112, 216 / (round.tempText.length * 0.62)))}px`;
  setIcon(el("round-icon"), round.icon);
  for (let index = 0; index < 3; index += 1) showRoundHour(index, round.hours[index]);
  const sun = el("round-sun");
  sun.hidden = round.sunPosition === null;
  if (round.sunPosition !== null) {
    sun.style.left = `${round.sunPosition.x}px`;
    sun.style.top = `${round.sunPosition.y}px`;
  }
  const stale = el("round-stale");
  stale.textContent = round.stale ? "STALE" : "";
  stale.hidden = !round.stale;
}

/**
 * Write the whole forecast card.
 * @param view the view model
 */
function showForecast(view: WeatherView): void {
  setRoundMessage(false);
  el("message").hidden = true;
  el("forecast").hidden = false;
  const card = el("card");
  card.dataset["sky"] = view.sky;

  el("title").textContent = view.titleText;
  const status = el("status");
  status.dataset["stale"] = String(view.stale);
  el("status-text").textContent = view.stale ? "Stale" : "Live";
  const gust = el("gust");
  gust.hidden = view.hero.gustText === null;
  gust.textContent = view.hero.gustText ?? "";
  el("sunrise").textContent = view.hero.sunriseText;
  el("sunset").textContent = view.sunsetText;
  el("temp").textContent = view.hero.tempText;
  // A two-digit minus ("-23°") is wider than the label next to it has room for (portrait): the figure gets smaller.
  el("temp").dataset["long"] = String(view.hero.tempText.length > 3);
  const feels = el("feels");
  feels.textContent = view.hero.feelsText ?? "";
  feels.hidden = view.hero.feelsText === null;
  el("label").textContent = view.hero.labelText;
  const heroIcon = document.querySelector(".icon-hero");
  if (!heroIcon) throw new Error("Template element .icon-hero is missing.");
  setIcon(heroIcon, view.hero.icon);

  for (let index = 0; index < HOUR_SLOTS; index++) showHour(index, view.hourly[index]);
  showRadar(view.radar);
  for (let index = 0; index < DAY_ROWS; index++) showDay(index, view.days[index]);
  showRoundForecast(view);
}

/**
 * Show a status/error card.
 * @param card the message card
 */
function showMessage(card: Extract<WeatherCard, { kind: "message" }>): void {
  setRoundMessage(true);
  el("message-title").textContent = card.title;
  el("message-detail").textContent = card.detail;
  el("message").hidden = false;
  el("forecast").hidden = true;
  el("round").hidden = true;
  const root = el("card");
  root.dataset["sky"] = "overcast";
}

fitToDisplay();
const notifyRendered = createRenderNotifier(400);

mountTickingCard<WeatherCard, Extract<WeatherCard, { kind: "message" }>, WeatherView>({
  tickMs: TICK_MS,
  notify: notifyRendered,
  isMessage: (card): card is Extract<WeatherCard, { kind: "message" }> => card.kind === "message",
  showMessage,
  buildView: buildWeatherView,
  showView: showForecast,
});
