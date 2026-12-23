/**
 * The pages of the RSS card. Without zod, because the card page bundles this file.
 */

/** Entries on one page of the screen. */
export const RSS_PAGE_SIZE = 3;

/**
 * How many pages a list of entries fills.
 * @param count the number of entries
 * @returns the number of pages, 0 for no entry
 */
export function pageCount(count: number): number {
  return Math.ceil(Math.max(0, count) / RSS_PAGE_SIZE);
}

/**
 * The entries of one page.
 * @param entries all entries
 * @param page the page, counted from 0 (a page beyond the last shows the last)
 * @returns up to RSS_PAGE_SIZE entries
 */
export function pageEntries<T>(entries: readonly T[], page: number): T[] {
  const last = Math.max(0, pageCount(entries.length) - 1);
  const start = Math.min(Math.max(0, page), last) * RSS_PAGE_SIZE;
  return entries.slice(start, start + RSS_PAGE_SIZE);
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
   * Take the list of a new card. The same entries with the same time per page (a card that only
   * brings new colours) keep the running timer; anything else starts it anew.
   * @param entries all entries
   * @param pageSeconds how long a page stays
   * @returns whether the list is new and has to be drawn
   */
  show(entries: readonly unknown[], pageSeconds: number): boolean {
    const next = JSON.stringify([entries, pageSeconds]);
    if (next === this.shown) return false;
    this.stop();
    this.shown = next;
    if (pageCount(entries.length) > 1) this.timer = setInterval(this.turn, pageSeconds * 1000);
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
