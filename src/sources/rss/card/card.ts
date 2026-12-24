/**
 * Renders the RSS card into the static template page.
 *
 * The page receives a validated card from the main process and writes every value with
 * textContent / style properties — never as HTML (titles and texts are third-party data). The
 * colours come with every card (accent slider and theme) and are set as CSS custom properties.
 * The screen shows one page of entries in rows of equal height: three on the 3.5", more rows on a
 * tall display and columns on a wide one (pageLayout). The title takes up to three lines, the text
 * as many as are left in the row, and what is cut off ends in an ellipsis. With
 * more than one page the pages turn on a timer (the card says how often) and a footer reads
 * "Page n of N".
 */

import { cardPalette } from "../../../sourcekit/cardPalette";
import type { CardStyle } from "../../../shared/appearance/cardStyle";
import { nextPage, pageCount, pageEntries, pageLayout, PageRotation, textLines } from "../view";
import type { PageLayout } from "../view";
import type { RssCard, RssEntry, RssListBody } from "../model";
import { createRenderNotifier, el, fitToDisplay } from "../../../sourcekit/card/runtime";

/** The longest title, in lines (the text gets the rest of the row). */
const RSS_MAX_TITLE_LINES = 3;

/** Day and time of an entry. */
const DATE_FORMAT = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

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

/** The whole entries of the live card, the page that is shown and how a page is divided. */
let allEntries: readonly RssEntry[] = [];
let pageSeconds = 0;
let page = 0;
let layout: PageLayout = { columns: 1, rows: 3, perPage: 3 };
const rotation = new PageRotation(() => {
  page = nextPage(page, pageCount(allEntries.length, layout.perPage));
  showPage();
  notifyRendered();
});

/**
 * Divide the list by its room on this display.
 * @returns the columns, rows and entries of a page
 */
function measureLayout(): PageLayout {
  const list = el("entries");
  const pager = el("pager");
  const hidden = pager.hidden;
  // Measured with the footer, which most lists need: it takes room from the list.
  pager.hidden = false;
  const gap = Number.parseFloat(getComputedStyle(list).rowGap) || 0;
  const next = pageLayout(list.clientWidth, list.clientHeight, gap, allEntries.length);
  pager.hidden = hidden;
  return next;
}

/** Show the current page: its rows, fitted, and the page indicator. */
function showPage(): void {
  const pages = pageCount(allEntries.length, layout.perPage);
  page = Math.min(page, Math.max(0, pages - 1));
  const list = el("entries");
  list.style.setProperty("--rows", String(layout.rows));
  list.style.setProperty("--columns", String(layout.columns));
  // The footer first: it takes room from the list, and the rows are fitted to what is left.
  const pager = el("pager");
  pager.hidden = pages <= 1;
  pager.textContent = `Page ${page + 1} of ${pages}`;
  list.replaceChildren(...pageEntries(allEntries, page, layout.perPage).map(entryRow));
  for (const row of list.children) if (row instanceof HTMLElement) fitRow(row);
}

/**
 * Write the whole live card and turn its pages. A card with the same list (new colours, sent every
 * second by the colour cycle) keeps the page that is shown and its running time.
 * @param body the entries
 * @param seconds how long a page stays
 */
function showEntries(body: RssListBody, seconds: number): void {
  el("message").hidden = true;
  el("status").hidden = false;
  el("badge").dataset["state"] = body.stale ? "stale" : "live";
  el("badge-text").textContent = `${body.feeds} ${body.feeds === 1 ? "feed" : "feeds"}`;
  allEntries = body.entries;
  pageSeconds = seconds;
  layout = measureLayout();
  if (rotation.show(allEntries, pageSeconds, layout.perPage)) showPage();
}

/**
 * Show a waiting/status/error card.
 * @param card the message card
 */
function showMessage(card: Extract<RssCard["body"], { kind: "message" }>): void {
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
    showMessage(card.body);
  } else {
    showEntries(card.body, card.pageSeconds);
  }
  notifyRendered();
});

// A resize (orientation change) re-lays out the page: divide and fit the rows again and capture.
window.addEventListener("resize", () => {
  if (!el("status").hidden) {
    layout = measureLayout();
    rotation.show(allEntries, pageSeconds, layout.perPage);
    showPage();
  }
  notifyRendered();
});
