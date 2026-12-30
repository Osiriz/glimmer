/**
 * The pages of the RSS card. Without zod, because the card page bundles this file.
 */

import { ringPieces } from "../../sourcekit/roundShapes";
import type { RoundStroke } from "../../sourcekit/roundShapes";
import type { RssListBody } from "./model";

/** Entries on one page of the screen at least (the 3.5" panel shows just these). */
export const RSS_PAGE_SIZE = 3;
/** Entries on one page at most (a very tall or very wide display). */
export const RSS_MAX_PER_PAGE = 10;
/** Pages the screen rotates through. */
export const RSS_MAX_PAGES = 3;
/** Headlines the round view rotates through before refreshing its list. */
export const RSS_ROUND_HEADLINES = 10;
/** Columns of entries at most. */
const MAX_COLUMNS = 3;
/** Narrowest column that still reads well, in layout pixels. */
const MIN_COLUMN_WIDTH = 300;
/** A column wider than this is split while there are entries for it: a line of small text over a very wide display reads badly. */
const MAX_COLUMN_WIDTH = 700;
/** Lowest row on a list of normal entries: title and a few lines of text. Lists of short entries get lower rows. */
const MIN_ROW_HEIGHT = 115;
/** The most a row grows beyond its text, as a share of it: more would be mostly empty box. */
const MAX_ROW_GROWTH = 0.4;

/** How one page is divided. */
export interface PageLayout {
  readonly columns: number;
  readonly rows: number;
  /** Entries of one page. */
  readonly perPage: number;
}

/** Text and ring of the current RSS headline on a round display. */
export interface RoundRssView {
  readonly feed: string;
  readonly title: string;
  readonly time: string;
  readonly hasTime: boolean;
  readonly stale: boolean;
  readonly strokes: readonly RoundStroke[];
}

/**
 * Build the current RSS headline page and ring. Headlines are kept whether or not they have a publication time.
 * @param body the feed list
 * @param page the selected round page
 * @param time the card-formatted date or time, empty when the entry has no publication time
 * @returns the compact view, null when there are no entries
 */
export function buildRoundRss(body: RssListBody, page: number, time: string): RoundRssView | null {
  const entries = body.entries.slice(0, RSS_ROUND_HEADLINES);
  if (entries.length === 0) return null;
  const requestedPage = Number.isFinite(page) ? Math.trunc(page) : 0;
  const index = Math.min(Math.max(0, requestedPage), entries.length - 1);
  const entry = entries[index];
  if (entry === undefined) return null;
  const colors = entries.map((_, current) => (current === index ? "var(--accent)" : "var(--round-track)"));
  return {
    feed: entry.feed,
    title: entry.title,
    time,
    hasTime: entry.published !== null,
    stale: body.stale,
    strokes: ringPieces(colors, 224, 12),
  };
}

/** The page of the 3.5" panel, whatever the entries are. */
export const SMALL_PAGE: PageLayout = { columns: 1, rows: RSS_PAGE_SIZE, perPage: RSS_PAGE_SIZE };

/**
 * How many boxes of a size fit a space.
 * @param space the space in layout pixels
 * @param size the size of a box
 * @param gap the space between two boxes
 * @returns whole boxes
 */
function fitting(space: number, size: number, gap: number): number {
  return Math.floor((space + gap) / (size + gap)) || 0;
}

/**
 * The columns of a list. More columns are opened only while there are entries for them.
 * @param width the width of the list in layout pixels
 * @param gap the space between two boxes
 * @param count the number of entries
 * @returns 1 to 3 columns
 */
export function pageColumns(width: number, gap: number, count: number): number {
  const wanted = Math.max(Math.ceil(count / RSS_PAGE_SIZE), Math.ceil(width / MAX_COLUMN_WIDTH));
  return Math.max(1, Math.min(MAX_COLUMNS, wanted, count, fitting(width, MIN_COLUMN_WIDTH, gap)));
}

/**
 * Divide the list area of a display larger than the 3.5" into rows. The entries are spread evenly over the
 * pages, so that the last one is not left nearly empty.
 * @param height the height of the list in layout pixels
 * @param gap the space between two boxes
 * @param count the number of entries
 * @param columns the columns (pageColumns)
 * @param need the average height the entries need for their whole text
 * @returns the columns, rows and entries of a page
 */
export function pageLayout(
  height: number,
  gap: number,
  count: number,
  columns: number,
  need: number,
): PageLayout {
  const most = Math.max(
    RSS_PAGE_SIZE,
    Math.min(Math.floor(RSS_MAX_PER_PAGE / columns), fitting(height, Math.min(need, MIN_ROW_HEIGHT), gap)),
  );
  const pages = Math.max(1, pageCount(count, columns * most));
  const rows = Math.max(1, Math.min(most, Math.ceil(count / (pages * columns))));
  return { columns, rows, perPage: columns * rows };
}

/**
 * The rows of one page and how many columns its first (newest) entry covers: as many as would stay empty
 * otherwise, so an incomplete page has no hole.
 * @param count the entries on the page
 * @param columns the columns of the page
 * @returns the rows, and the columns of the first entry
 */
export function pageGrid(count: number, columns: number): { rows: number; span: number } {
  const rows = Math.max(1, Math.ceil(count / columns));
  return { rows, span: Math.min(columns, 1 + rows * columns - count) };
}

/**
 * Share the height of a page among its rows. With room to spare every row grows by the same part, but not
 * into a mostly empty box; without enough room the highest rows give way first.
 * @param needs the height each row needs for its whole text
 * @param height the height of the list
 * @param gap the space between two rows
 * @returns the height of each row
 */
export function rowHeights(needs: readonly number[], height: number, gap: number): number[] {
  const space = height - gap * (needs.length - 1);
  const spare = space - needs.reduce((sum, need) => sum + need, 0);
  if (spare >= 0) return needs.map((need) => need + Math.min(spare / needs.length, need * MAX_ROW_GROWTH));
  // From the lowest row up: a row takes what it needs, at most an equal part of what is left.
  let left = space;
  const heights = needs.map(() => 0);
  const order = needs.map((need, index) => ({ need, index })).toSorted((a, b) => a.need - b.need);
  order.forEach(({ need, index }, done) => {
    const own = Math.max(0, Math.min(need, left / (needs.length - done)));
    heights[index] = own;
    left -= own;
  });
  return heights;
}

/**
 * How many pages a list of entries fills.
 * @param count the number of entries
 * @param perPage the entries of one page
 * @param maxPages the most pages to show
 * @returns the number of pages, 0 for no entry, at most maxPages
 */
export function pageCount(count: number, perPage = RSS_PAGE_SIZE, maxPages = RSS_MAX_PAGES): number {
  return Math.min(maxPages, Math.ceil(Math.max(0, count) / perPage));
}

/**
 * The entries of one page.
 * @param entries all entries
 * @param page the page, counted from 0 (a page beyond the last shows the last)
 * @param perPage the entries of one page
 * @param maxPages the most pages in the list
 * @returns up to perPage entries
 */
export function pageEntries<T>(
  entries: readonly T[],
  page: number,
  perPage = RSS_PAGE_SIZE,
  maxPages = RSS_MAX_PAGES,
): T[] {
  const last = Math.max(0, pageCount(entries.length, perPage, maxPages) - 1);
  const start = Math.min(Math.max(0, page), last) * perPage;
  return entries.slice(start, start + perPage);
}

/**
 * The page after the current one.
 * @param page the current page, counted from 0
 * @param pages the number of pages
 * @returns the next page, the first one after the last (0 when there is nothing to turn)
 */
export function nextPage(page: number, pages: number): number {
  return pages <= 1 ? 0 : (Math.min(Math.max(0, page), pages - 1) + 1) % pages;
}

/** Turns the pages of a list of entries on a timer. */
export class PageRotation {
  private readonly turn: () => void;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** The entries and the time per page that are shown, null while no list is. */
  private shown: string | null = null;

  /**
   * @param turn called when the next page is due
   */
  constructor(turn: () => void) {
    this.turn = turn;
  }

  /**
   * Take the list of a new card. The same shown entries with the same time and size of a page (a card
   * that only brings new colours) keep the running timer; anything else starts it anew.
   * @param entries all entries
   * @param pageSeconds how long a page stays
   * @param perPage the entries of one page
   * @param maxPages the most pages the display can show
   * @returns whether the list is new and has to be drawn
   */
  show(
    entries: readonly unknown[],
    pageSeconds: number,
    perPage = RSS_PAGE_SIZE,
    maxPages = RSS_MAX_PAGES,
  ): boolean {
    // Entries beyond the last page are never seen: a change there is none for the screen.
    const next = JSON.stringify([entries.slice(0, perPage * maxPages), pageSeconds, perPage, maxPages]);
    if (next === this.shown) return false;
    this.stop();
    this.shown = next;
    if (pageCount(entries.length, perPage, maxPages) > 1)
      this.timer = setInterval(this.turn, pageSeconds * 1000);
    return true;
  }

  /** Stop turning the pages (the list is no longer shown). */
  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.shown = null;
  }
}

/**
 * How many lines of text fit into the space that is left in a card.
 * @param availableHeight the free height in pixels
 * @param lineHeight the height of one line in pixels
 * @returns a whole number of lines, 0 when not even one fits
 */
export function textLines(availableHeight: number, lineHeight: number): number {
  return lineHeight > 0 && availableHeight > 0 ? Math.floor(availableHeight / lineHeight) : 0;
}
