/**
 * Renders the calendar card into the static template page.
 *
 * The page receives a validated card from the main process and writes every value with
 * textContent / style properties — never as HTML (titles and locations are third-party data). The
 * colours come with every card (accent sliders and theme) and are set as CSS custom properties.
 * The next event is the large panel, the others are rows. How many rows a display holds and how large the texts are
 * is measured here (`listLayout`); an event without room is left out as a whole. The pages are not turned: every
 * repaint takes about two seconds on the 3.5".
 */

import { cardPalette } from "../../../sourcekit/cardPalette";
import type { CardStyle } from "../../../shared/appearance/cardStyle";
import { drawStrokes } from "../../../sourcekit/card/roundDraw";
import { createRenderNotifier, el, fitToDisplay, setRoundMessage } from "../../../sourcekit/card/runtime";
import type { CalendarAgenda, CalendarCard } from "../model";
import { agendaView, buildRoundCalendar, listHeight, listLayout } from "../view";
import type { AgendaView, ListLayout, RoundCalendarRow, RowView } from "../view";

/** The sizes of the title of the next event in layout pixels, largest first. */
const HERO_SIZES = [96, 80, 64, 56, 48, 42, 36, 32, 28, 25, 22, 20, 18] as const;
/** The most lines of that title. */
const HERO_LINES = 3;
/** The largest size of a title that is too long to be shown whole. */
const HERO_SHORTENED = 25;
/** The share of the height the large panel has at least above the list, and its limits in layout pixels. */
const HERO_SHARE = 0.32;
const HERO_MIN = 128;
const HERO_MAX = 260;

/**
 * Apply the accent colours and the theme.
 * @param style the slider positions and theme of the card
 */
function applyStyle(style: CardStyle): void {
  const root = document.documentElement;
  root.dataset["theme"] = style.theme;
  for (const [name, value] of Object.entries(cardPalette(style))) root.style.setProperty(name, value);
}

/**
 * A length of a computed style.
 * @param value the value, for example "12px" or "normal"
 * @returns the number of pixels, 0 for anything else
 */
function pixels(value: string): number {
  return Number.parseFloat(value) || 0;
}

/**
 * One row from the template.
 * @param view the texts of the event
 * @returns the row element
 */
function eventRow(view: RowView): HTMLElement {
  const row = el<HTMLTemplateElement>("row").content.firstElementChild?.cloneNode(true);
  if (!(row instanceof HTMLElement)) throw new Error("Template #row is empty.");
  const above = row.querySelector<HTMLElement>(".row-above");
  const day = row.querySelector<HTMLElement>(".row-number");
  const title = row.querySelector<HTMLElement>(".row-title");
  const meta = row.querySelector<HTMLElement>(".row-meta");
  const when = row.querySelector<HTMLElement>(".row-when");
  if (!above || !day || !title || !meta || !when) throw new Error("Template #row is incomplete.");
  row.dataset["near"] = String(view.near);
  above.textContent = view.above;
  day.textContent = view.day;
  title.textContent = view.title;
  meta.textContent = view.meta;
  meta.hidden = view.meta === "";
  when.textContent = view.when;
  return row;
}

/**
 * Draw the rows of a division.
 * @param rows the texts of all events of the list
 * @param layout how the list is divided
 */
function drawRows(rows: readonly RowView[], layout: ListLayout): void {
  const list = el("rows");
  list.style.setProperty("--columns", String(layout.columns));
  list.style.setProperty("--rows", String(layout.rows));
  list.style.setProperty("--row-scale", String(layout.scale));
  list.replaceChildren(...rows.slice(0, layout.shown).map(eventRow));
  const first = list.firstElementChild;
  if (first instanceof HTMLElement) first.style.gridColumn = `span ${layout.span}`;
  for (const row of list.querySelectorAll<HTMLElement>(".row")) {
    const title = row.querySelector<HTMLElement>(".row-title");
    const meta = row.querySelector<HTMLElement>(".row-meta");
    if (!title || !meta) continue;
    const style = getComputedStyle(row);
    // A high row gives its title more lines instead of an ellipsis.
    const free =
      row.clientHeight -
      pixels(style.paddingTop) -
      pixels(style.paddingBottom) -
      (meta.hidden ? 0 : meta.offsetHeight);
    const lines = Math.floor(free / pixels(getComputedStyle(title).lineHeight));
    title.style.setProperty("-webkit-line-clamp", String(Math.max(1, Math.min(HERO_LINES, lines))));
  }
}

/**
 * Give the title of the next event the largest size with which the whole text of the panel fits. A title that is too
 * long for that ends in an ellipsis.
 */
function fitHero(): void {
  const hero = el("hero");
  const title = el("hero-title");
  title.style.removeProperty("-webkit-line-clamp");
  const style = getComputedStyle(hero);
  // The heights are read as whole pixels, so a little room stays free.
  const room = hero.clientHeight - pixels(style.paddingTop) - pixels(style.paddingBottom) - 3;
  const parts = [...hero.children].filter((part): part is HTMLElement => part instanceof HTMLElement);
  const height = (): number =>
    parts.reduce((sum, part) => sum + part.offsetHeight + pixels(getComputedStyle(part).marginTop), 0);
  const lineHeight = (): number => pixels(getComputedStyle(title).lineHeight);
  hero.dataset["title"] = "whole";
  const whole = HERO_SIZES.some((size) => {
    hero.style.setProperty("--hero-size", `${size}px`);
    const lines = Math.round(title.offsetHeight / lineHeight());
    // No part may be wider than the panel: a long word would be broken and a time cut off.
    const narrow = parts.every((part) => part.scrollWidth <= part.clientWidth);
    return height() <= room && lines <= HERO_LINES && narrow;
  });
  if (whole) return;
  hero.dataset["title"] = "shortened";
  for (const size of HERO_SIZES) {
    if (size > HERO_SHORTENED) continue;
    hero.style.setProperty("--hero-size", `${size}px`);
    if (height() <= room) return;
  }
  const lines = Math.floor((room - height() + title.offsetHeight) / lineHeight());
  title.style.setProperty("-webkit-line-clamp", String(Math.max(1, Math.min(HERO_LINES, lines))));
}

/**
 * Render one compact event under the hero.
 * @param view the event
 * @returns the round row
 */
function roundEventRow(view: RoundCalendarRow): HTMLElement {
  const row = el<HTMLTemplateElement>("round-row").content.firstElementChild?.cloneNode(true);
  if (!(row instanceof HTMLElement)) throw new Error("Template #round-row is empty.");
  const weekday = row.querySelector<HTMLElement>(".round-weekday");
  const title = row.querySelector<HTMLElement>(".round-row-title");
  const when = row.querySelector<HTMLElement>(".round-row-when");
  if (!weekday || !title || !when) throw new Error("Template #round-row is incomplete.");
  weekday.textContent = view.weekday;
  title.textContent = view.title;
  when.textContent = view.when;
  return row;
}

/**
 * Write the compact round calendar without measuring the normal card.
 * @param agenda the upcoming events
 */
function drawRound(agenda: CalendarAgenda): void {
  const view = buildRoundCalendar(agenda);
  drawStrokes(
    el("round-ring"),
    view.days.map(({ stroke }) => stroke),
  );
  el("round-date").textContent = view.date;
  el("round-label").textContent = view.label;
  const title = el("round-title");
  title.textContent = view.title;
  title.style.setProperty("-webkit-line-clamp", "none");
  const range = document.createRange();
  range.selectNodeContents(title);
  const lineTops = new Set([...range.getClientRects()].map(({ top }) => top));
  title.dataset["twoLines"] = String(lineTops.size > 1);
  title.style.setProperty("-webkit-line-clamp", "2");
  el("round-when").textContent = view.when;
  const rows = view.rows.map(roundEventRow);
  const stale = el("round-stale");
  stale.hidden = true;
  if (view.stale && rows.length > 1) {
    rows.pop();
    stale.hidden = false;
  } else if (view.stale && rows.length === 1) {
    const when = rows[0]?.querySelector<HTMLElement>(".round-row-when");
    if (when) {
      when.textContent = "STALE";
      when.dataset["tone"] = "warn";
    }
  } else if (view.stale) stale.hidden = false;
  el("round-rows").replaceChildren(...rows);
  el("round-divider").hidden = rows.length === 0;
}

/**
 * Write the agenda and divide the display between the next event and the others.
 * @param view the texts
 */
function draw(view: AgendaView): void {
  el("badge-text").textContent = view.date;
  el("hero").dataset["near"] = String(view.hero.near);
  el("hero-label").textContent = view.hero.label;
  el("hero-title").textContent = view.hero.title;
  el("hero-when").textContent = view.hero.when;
  el("hero-meta").textContent = view.hero.meta;
  el("hero-meta").hidden = view.hero.meta === "";
  const agenda = el("agenda");
  const list = el("rows");
  list.hidden = view.rows.length === 0;
  list.style.removeProperty("height");
  if (view.rows.length > 0) {
    const style = getComputedStyle(agenda);
    const gap = pixels(style.rowGap);
    if (style.flexDirection === "row") {
      drawRows(view.rows, listLayout(list.clientWidth, list.clientHeight, gap, view.rows.length));
    } else {
      const height = agenda.clientHeight;
      const most = height - gap - Math.min(HERO_MAX, Math.max(HERO_MIN, height * HERO_SHARE));
      const layout = listLayout(list.clientWidth, most, gap, view.rows.length);
      list.style.height = `${listHeight(layout, height, most, gap)}px`;
      drawRows(view.rows, layout);
    }
  }
  fitHero();
}

fitToDisplay();
const notifyRendered = createRenderNotifier(400);

/** The agenda on the screen, null while a message is shown. */
let current: AgendaView | null = null;
let currentAgenda: CalendarAgenda | null = null;

/**
 * Show an agenda. One with the same texts (new colours, sent every second by the colour cycle) is not drawn again.
 * @param agenda the events
 */
function showAgenda(agenda: CalendarAgenda): void {
  setRoundMessage(false);
  currentAgenda = agenda;
  if (document.documentElement.hasAttribute("data-round")) {
    current = null;
    drawRound(agenda);
    return;
  }
  el("message").hidden = true;
  el("status").hidden = false;
  el("badge").dataset["state"] = agenda.stale ? "stale" : "live";
  const view = agendaView(agenda);
  if (view === null || JSON.stringify(view) === JSON.stringify(current)) return;
  current = view;
  draw(view);
}

/**
 * Show a waiting/status/error card.
 * @param card the message card
 */
function showMessage(card: Extract<CalendarCard["body"], { kind: "message" }>): void {
  current = null;
  currentAgenda = null;
  setRoundMessage(true);
  el("message").dataset["reason"] = card.reason;
  el("message-title").textContent = card.title;
  el("message-detail").textContent = card.detail;
  // The dots say "still trying": only while there is no connection.
  el("message-dots").hidden = card.reason !== "offline";
  el("message").hidden = false;
  el("status").hidden = true;
}

window.templateBridge.onCard((raw) => {
  const card = raw as CalendarCard;
  applyStyle(card.style);
  if (card.body.kind === "message") showMessage(card.body);
  else showAgenda(card.body);
  notifyRendered();
});

// A resize (orientation change) divides the page anew and is captured.
window.addEventListener("resize", () => {
  if (document.documentElement.hasAttribute("data-round")) {
    if (currentAgenda !== null) drawRound(currentAgenda);
  } else if (currentAgenda !== null) {
    // The texts are the same, but the room is not: draw them again.
    current = null;
    showAgenda(currentAgenda);
  }
  notifyRendered();
});
