/**
 * Renders the RSS card into the static template page.
 *
 * The page receives a validated card from the main process and writes every value with
 * textContent / style properties — never as HTML (titles and texts are third-party data). The
 * colours come with every card (accent slider and theme) and are set as CSS custom properties.
 * The screen shows one page of entries: three rows of equal height on the 3.5", on a larger display more
 * rows or columns (pageLayout), each as high as its text needs (rowHeights), with larger text when there are
 * only few or short entries. The title takes up to three lines, the text
 * as many as are left in the row, and what is cut off ends in an ellipsis. With
 * more than one page the pages turn on a timer (the card says how often) and a footer reads
 * "Page n of N".
 */

import { cardPalette } from "../../../sourcekit/cardPalette";
import type { CardStyle } from "../../../shared/appearance/cardStyle";
import {
  buildRoundRss,
  nextPage,
  pageColumns,
  pageCount,
  pageEntries,
  pageGrid,
  pageLayout,
  PageRotation,
  rowHeights,
  RSS_ROUND_HEADLINES,
  SMALL_PAGE,
  textLines,
} from "../view";
import type { PageLayout } from "../view";
import type { RssCard, RssEntry, RssListBody } from "../model";
import { BASE_LONG_SIDE } from "../../../shared/display/displayScale";
import { drawStrokes } from "../../../sourcekit/card/roundDraw";
import { createRenderNotifier, el, fitToDisplay, setRoundMessage } from "../../../sourcekit/card/runtime";

/** The longest title, in lines (the text gets the rest of the row). */
const RSS_MAX_TITLE_LINES = 3;

/** Day and time of an entry. */
const DATE_FORMAT = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
const ROUND_TIME_FORMAT = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
const ROUND_DATE_FORMAT = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });

/**
 * Apply the accent colour and the theme.
 * @param style the slider position and theme of the card
 */
function applyStyle(style: CardStyle): void {
  const root = document.documentElement;
  root.dataset["theme"] = style.theme;
  for (const [name, value] of Object.entries(cardPalette(style))) root.style.setProperty(name, value);
}

/**
 * One row of the list from the entry template.
 * @param entry the entry's texts and date
 * @returns the row element
 */
function entryRow(entry: RssEntry): HTMLElement {
  const template = el<HTMLTemplateElement>("entry");
  const row = template.content.firstElementChild?.cloneNode(true);
  if (!(row instanceof HTMLElement)) throw new Error("Template #entry is empty.");
  const feed = row.querySelector<HTMLElement>(".entry-feed");
  const date = row.querySelector<HTMLElement>(".entry-date");
  const title = row.querySelector<HTMLElement>(".entry-title");
  const text = row.querySelector<HTMLElement>(".entry-text");
  if (!feed || !date || !title || !text) throw new Error("Template #entry is incomplete.");
  feed.textContent = entry.feed;
  date.textContent = entry.published === null ? "" : DATE_FORMAT.format(entry.published);
  title.textContent = entry.title;
  text.textContent = entry.text;
  return row;
}

/**
 * Number of lines of a text element that fit a height.
 * @param element the title or text element
 * @param height the free height in pixels
 * @returns whole lines
 */
function linesIn(element: HTMLElement, height: number): number {
  return textLines(height, Number.parseFloat(getComputedStyle(element).lineHeight));
}

/**
 * Give the title and the text of a row as many lines as the row has room for: the title up to
 * three (fewer when it is short or the row is small), the text the rest. Both end in an
 * ellipsis when cut off.
 * @param row the entry row, already in the list
 */
function fitRow(row: HTMLElement): void {
  const meta = row.querySelector<HTMLElement>(".entry-meta");
  const title = row.querySelector<HTMLElement>(".entry-title");
  const text = row.querySelector<HTMLElement>(".entry-text");
  if (!meta || !title || !text) return;
  const style = getComputedStyle(row);
  const metaStyle = getComputedStyle(meta);
  const textStyle = getComputedStyle(text);
  // The room inside the row, below the meta line.
  const inner =
    row.clientHeight - Number.parseFloat(style.paddingTop) - Number.parseFloat(style.paddingBottom);
  const free = inner - meta.offsetHeight - Number.parseFloat(metaStyle.marginBottom);
  // How many lines the whole title would take.
  title.style.setProperty("-webkit-line-clamp", "none");
  const titleLineHeight = Number.parseFloat(getComputedStyle(title).lineHeight);
  const wanted = Math.round(title.scrollHeight / titleLineHeight);
  const titleLines = Math.max(1, Math.min(RSS_MAX_TITLE_LINES, wanted, linesIn(title, free)));
  title.style.setProperty("-webkit-line-clamp", String(titleLines));
  const left = free - titleLines * titleLineHeight - Number.parseFloat(textStyle.marginTop);
  const textLineCount = text.textContent === "" ? 0 : linesIn(text, left);
  text.hidden = textLineCount === 0;
  text.style.setProperty("-webkit-line-clamp", String(textLineCount));
}

fitToDisplay();
const notifyRendered = createRenderNotifier(400);

/**
 * Format a headline with the time today, or only the date for an older entry.
 * @param published the publication time in epoch milliseconds
 * @returns the localized time or short date
 */
function roundDate(published: number | null): string {
  if (published === null) return "";
  const date = new Date(published);
  const now = new Date();
  const today =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  return today ? ROUND_TIME_FORMAT.format(date) : ROUND_DATE_FORMAT.format(date);
}

/** The sizes of the entry texts, largest first: a list with few or short entries is written larger. */
const TEXT_SCALES = [2, 1.75, 1.5, 1.25] as const;
/** Layout pixels of a column per step of text size: a narrow column keeps smaller text, so its lines hold a few words. */
const WIDTH_PER_SCALE = 190;

/** The whole entries of the live card, the page that is shown and how a page is divided. */
let allEntries: readonly RssEntry[] = [];
let pageSeconds = 0;
let page = 0;
let layout: PageLayout = SMALL_PAGE;
let currentBody: RssListBody | null = null;
let roundMode = false;
let lastRoundSignature = "";
const rotation = new PageRotation(() => {
  if (roundMode) {
    const count = Math.min(RSS_ROUND_HEADLINES, allEntries.length);
    page = nextPage(page, pageCount(count, 1, RSS_ROUND_HEADLINES));
    showRoundPage();
  } else {
    page = nextPage(page, pageCount(allEntries.length, layout.perPage));
    showPage();
  }
  notifyRendered();
});

/**
 * Whether the display is larger than the 3.5" the list is drawn for.
 * @returns false on the 3.5" and on smaller displays, which always show three equal rows
 */
function isLarge(): boolean {
  return Math.max(window.innerWidth, window.innerHeight) > BASE_LONG_SIDE;
}

/**
 * Put entries into the list with their whole texts, every row as high as its text.
 * @param entries the entries
 * @param columns the columns of the list
 * @returns the height each row needs, in layout pixels
 */
function naturalRows(entries: readonly RssEntry[], columns: number): number[] {
  const list = el("entries");
  const grid = pageGrid(entries.length, columns);
  list.style.setProperty("--columns", String(columns));
  list.style.gridTemplateRows = `repeat(${grid.rows}, max-content)`;
  list.replaceChildren(...entries.map(entryRow));
  const first = list.firstElementChild;
  if (first instanceof HTMLElement) first.style.gridColumn = `span ${grid.span}`;
  for (const text of list.querySelectorAll<HTMLElement>(".entry-text"))
    text.style.setProperty("-webkit-line-clamp", "none");
  // One pixel more than the text, so that rounding never costs a line.
  return getComputedStyle(list)
    .gridTemplateRows.split(" ")
    .map((height) => Math.ceil(Number.parseFloat(height)) + 1);
}

/**
 * The space between two rows of the list.
 * @returns layout pixels
 */
function rowGap(): number {
  return Number.parseFloat(getComputedStyle(el("entries")).rowGap) || 0;
}

/**
 * Divide the list by its room on this display and choose the size of its texts: the largest with which
 * every page still shows them whole.
 * @returns the columns, rows and entries of a page
 */
function measureLayout(): PageLayout {
  const list = el("entries");
  const pager = el("pager");
  list.style.removeProperty("--entry-scale");
  if (!isLarge()) return SMALL_PAGE;
  // Measured with the footer, which most lists need: it takes room from the list (only with a text in it).
  pager.hidden = false;
  pager.textContent = "Page";
  const gap = rowGap();
  const height = list.clientHeight;
  const columns = pageColumns(list.clientWidth, gap, allEntries.length);
  const needs = naturalRows(allEntries, columns);
  const next = pageLayout(
    height,
    gap,
    allEntries.length,
    columns,
    needs.reduce((sum, need) => sum + need, 0) / needs.length,
  );
  const pages = pageCount(allEntries.length, next.perPage);
  const widest = list.clientWidth / columns / WIDTH_PER_SCALE;
  for (const scale of TEXT_SCALES) {
    if (scale > widest) continue;
    list.style.setProperty("--entry-scale", String(scale));
    const fits = Array.from({ length: pages }, (_, index) => {
      const rows = naturalRows(pageEntries(allEntries, index, next.perPage), columns);
      return rows.reduce((sum, need) => sum + need + gap, -gap) <= height;
    }).every(Boolean);
    if (fits) return next;
  }
  list.style.removeProperty("--entry-scale");
  return next;
}

/** Show the current page: its rows, fitted, and the page indicator. */
function showPage(): void {
  const pages = pageCount(allEntries.length, layout.perPage);
  page = Math.min(page, Math.max(0, pages - 1));
  const list = el("entries");
  // The footer first: it takes room from the list, and the rows are fitted to what is left.
  const pager = el("pager");
  pager.hidden = pages <= 1;
  pager.textContent = `Page ${page + 1} of ${pages}`;
  const entries = pageEntries(allEntries, page, layout.perPage);
  if (isLarge()) {
    const heights = rowHeights(naturalRows(entries, layout.columns), list.clientHeight, rowGap());
    list.style.gridTemplateRows = heights.map((height) => `${height}px`).join(" ");
  } else {
    list.style.removeProperty("grid-template-rows");
    list.style.setProperty("--rows", String(layout.rows));
    list.style.setProperty("--columns", String(layout.columns));
    list.replaceChildren(...entries.map(entryRow));
  }
  for (const row of list.children) if (row instanceof HTMLElement) fitRow(row);
}

/** Draw the current round headline. The ring advances only when the shared rotation timer calls it. */
function showRoundPage(): void {
  if (currentBody === null) return;
  const entries = allEntries.slice(0, RSS_ROUND_HEADLINES);
  const entry = entries[page];
  const view = entry === undefined ? null : buildRoundRss(currentBody, page, roundDate(entry.published));
  const signature = JSON.stringify(view);
  if (signature === lastRoundSignature) return;
  lastRoundSignature = signature;
  if (view === null) {
    el("round-feed").textContent = "";
    el("round-headline").textContent = "";
    el("round-time").textContent = "";
    el("round-time").hidden = true;
    drawStrokes(el("round-ring"), []);
    return;
  }
  drawStrokes(el("round-ring"), view.strokes);
  el("round-feed").textContent = view.feed;
  el("round-headline").textContent = view.title;
  const time = el("round-time");
  const hasStatus = view.stale || view.hasTime;
  time.hidden = !hasStatus;
  time.textContent = view.stale ? "STALE" : view.time;
  time.dataset["tone"] = view.stale ? "warn" : "normal";
}

/**
 * Write the whole live card and turn its pages. A card with the same entries (new colours, sent every second by the
 * colour cycle) keeps its page and timer.
 * @param body the entries
 * @param seconds how long a page stays
 */
function showEntries(body: RssListBody, seconds: number): void {
  setRoundMessage(false);
  const same = JSON.stringify(body.entries) === JSON.stringify(allEntries);
  currentBody = body;
  const round = document.documentElement.hasAttribute("data-round");
  allEntries = body.entries;
  pageSeconds = seconds;
  if (round) {
    roundMode = true;
    const roundEntries = allEntries.slice(0, RSS_ROUND_HEADLINES);
    if (rotation.show(roundEntries, pageSeconds, 1, RSS_ROUND_HEADLINES)) page = 0;
    showRoundPage();
    return;
  }
  roundMode = false;
  el("message").hidden = true;
  el("status").hidden = false;
  el("badge").dataset["state"] = body.stale ? "stale" : "live";
  el("badge-text").textContent = `${body.feeds} ${body.feeds === 1 ? "feed" : "feeds"}`;
  if (!same) layout = measureLayout();
  if (rotation.show(allEntries, pageSeconds, layout.perPage) || !same) showPage();
}

/**
 * Show a waiting/status/error card.
 * @param card the message card
 */
function showMessage(card: Extract<RssCard["body"], { kind: "message" }>): void {
  setRoundMessage(true);
  roundMode = document.documentElement.hasAttribute("data-round");
  currentBody = null;
  lastRoundSignature = "";
  el("message").dataset["reason"] = card.reason;
  el("message-title").textContent = card.title;
  el("message-detail").textContent = card.detail;
  // The dots say "still trying": only while there is no connection.
  el("message-dots").hidden = card.reason !== "offline";
  el("message").hidden = false;
  el("status").hidden = true;
}

window.templateBridge.onCard((raw) => {
  const card = raw as RssCard;
  applyStyle(card.style);
  if (card.body.kind === "message") {
    rotation.stop();
    // The next list is divided anew: the display may have been turned in the meantime.
    allEntries = [];
    page = 0;
    showMessage(card.body);
  } else {
    showEntries(card.body, card.pageSeconds);
  }
  notifyRendered();
});

// A resize (orientation change) re-lays out the page: divide and fit the rows again and capture.
window.addEventListener("resize", () => {
  if (currentBody !== null) {
    if (document.documentElement.hasAttribute("data-round")) {
      showEntries(currentBody, pageSeconds);
    } else {
      roundMode = false;
      el("message").hidden = true;
      el("status").hidden = false;
      el("badge").dataset["state"] = currentBody.stale ? "stale" : "live";
      el("badge-text").textContent = `${currentBody.feeds} ${currentBody.feeds === 1 ? "feed" : "feeds"}`;
      layout = measureLayout();
      if (rotation.show(allEntries, pageSeconds, layout.perPage)) page = 0;
      showPage();
    }
  }
  notifyRendered();
});
