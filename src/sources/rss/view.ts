/**
 * The pages of the RSS card. Without zod, because the card page bundles this file.
 */

/** Entries on one page of the screen at least (the 3.5" panel shows just these). */
export const RSS_PAGE_SIZE = 3;
/** Entries on one page at most (a very tall or very wide display). */
export const RSS_MAX_PER_PAGE = 10;
/** Pages the screen rotates through. */
export const RSS_MAX_PAGES = 3;
/** Columns of entries at most. */
const MAX_COLUMNS = 3;
/** Narrowest column that still reads well, in layout pixels. */
const MIN_COLUMN_WIDTH = 300;
/** Lowest row for a page with more than RSS_PAGE_SIZE rows: title and a few lines of text. */
const MIN_ROW_HEIGHT = 115;
/** Highest row on a list with few entries: more would be mostly empty box. */
const MAX_ROW_HEIGHT = 170;

/** How one page is divided. */
export interface PageLayout {
  readonly columns: number;
  readonly rows: number;
  /** Entries of one page. */
  readonly perPage: number;
}

/**
 * Divide the list area into rows and columns. More columns are opened only while there are entries for
 * them. A list that fits one page shares the height among its entries, up to a highest row, so the boxes
 * are not left mostly empty.
 * @param width the width of the list in layout pixels
 * @param height its height in layout pixels
 * @param gap the space between two boxes
 * @param count the number of entries
 * @returns the columns, rows and entries of a page
 */
export function pageLayout(width: number, height: number, gap: number, count: number): PageLayout {
  const fitting = (space: number, size: number): number => Math.floor((space + gap) / (size + gap)) || 0;
  const needed = Math.max(1, Math.ceil(count / RSS_PAGE_SIZE));
  const columns = Math.max(1, Math.min(MAX_COLUMNS, needed, fitting(width, MIN_COLUMN_WIDTH)));
  const most = Math.max(
    RSS_PAGE_SIZE,
    Math.min(Math.floor(RSS_MAX_PER_PAGE / columns), fitting(height, MIN_ROW_HEIGHT)),
  );
  const least = Math.max(Math.ceil(count / columns), fitting(height, MAX_ROW_HEIGHT));
  const rows = Math.max(RSS_PAGE_SIZE, Math.min(most, least));
  return { columns, rows, perPage: columns * rows };
}

/**
 * How many pages a list of entries fills.
 * @param count the number of entries
 * @param perPage the entries of one page
 * @returns the number of pages, 0 for no entry, at most RSS_MAX_PAGES
 */
export function pageCount(count: number, perPage = RSS_PAGE_SIZE): number {
  return Math.min(RSS_MAX_PAGES, Math.ceil(Math.max(0, count) / perPage));
}

/**
 * The entries of one page.
 * @param entries all entries
 * @param page the page, counted from 0 (a page beyond the last shows the last)
 * @param perPage the entries of one page
 * @returns up to perPage entries
 */
export function pageEntries<T>(entries: readonly T[], page: number, perPage = RSS_PAGE_SIZE): T[] {
  const last = Math.max(0, pageCount(entries.length, perPage) - 1);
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
   * @returns whether the list is new and has to be drawn
   */
  show(entries: readonly unknown[], pageSeconds: number, perPage = RSS_PAGE_SIZE): boolean {
    // Entries beyond the last page are never seen: a change there is none for the screen.
    const next = JSON.stringify([entries.slice(0, perPage * RSS_MAX_PAGES), pageSeconds, perPage]);
    if (next === this.shown) return false;
    this.stop();
    this.shown = next;
    if (pageCount(entries.length, perPage) > 1) this.timer = setInterval(this.turn, pageSeconds * 1000);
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
