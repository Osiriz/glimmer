import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextPage, pageCount, pageEntries, PageRotation, RSS_PAGE_SIZE, textLines } from "./view";
import { RSS_DEFAULT_PAGE_SECONDS, RSS_MAX_ENTRIES, RSS_PAGE_SECONDS, RssPageSecondsSchema } from "./model";

describe("pages", () => {
  it("holds three pages of three entries and the allowed times", () => {
    expect(RSS_MAX_ENTRIES).toBe(RSS_PAGE_SIZE * 3);
    expect(RSS_PAGE_SECONDS).toEqual([30, 60, 100]);
    expect(RssPageSecondsSchema.safeParse(RSS_DEFAULT_PAGE_SECONDS).success).toBe(true);
    expect(RssPageSecondsSchema.safeParse(45).success).toBe(false);
  });

  it("counts the pages", () => {
    expect([0, 1, 3, 4, 9].map(pageCount)).toEqual([0, 1, 1, 2, 3]);
    expect(pageCount(-5)).toBe(0);
  });

  it("slices the entries of one page and clamps a page that is gone", () => {
    const all = [1, 2, 3, 4, 5, 6, 7];
    expect(pageEntries(all, 0)).toEqual([1, 2, 3]);
    expect(pageEntries(all, 2)).toEqual([7]);
    expect(pageEntries(all, 9)).toEqual([7]);
    expect(pageEntries(all, -1)).toEqual([1, 2, 3]);
    expect(pageEntries([], 0)).toEqual([]);
  });

  it("turns to the next page and starts over after the last", () => {
    expect(nextPage(0, 3)).toBe(1);
    expect(nextPage(2, 3)).toBe(0);
    expect(nextPage(5, 3)).toBe(0);
    expect(nextPage(-2, 3)).toBe(1);
    expect(nextPage(0, 1)).toBe(0);
    expect(nextPage(0, 0)).toBe(0);
  });

  it("counts the lines that fit a height", () => {
    expect(textLines(50, 16)).toBe(3);
    expect(textLines(15, 16)).toBe(0);
    expect(textLines(-4, 16)).toBe(0);
    expect(textLines(50, 0)).toBe(0);
  });
});

/**
 * Entries as a new card brings them: new objects every time.
 * @param count how many
 * @param title the title of the first one
 * @returns the entries
 */
function entries(count: number, title = "First") {
  return Array.from({ length: count }, (_, index) => ({ title: index === 0 ? title : `Entry ${index}` }));
}

describe("PageRotation", () => {
  const turn = vi.fn();
  let rotation: PageRotation;

  beforeEach(() => {
    vi.useFakeTimers();
    turn.mockClear();
    rotation = new PageRotation(turn);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("turns the page every time the seconds are over", () => {
    expect(rotation.show(entries(9), 30)).toBe(true);
    vi.advanceTimersByTime(29_999);
    expect(turn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(turn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(30_000);
    expect(turn).toHaveBeenCalledTimes(2);
  });

  it("goes on in time while the same list arrives every second (the colour cycle)", () => {
    rotation.show(entries(9), 30);
    for (let second = 1; second <= 60; second++) {
      vi.advanceTimersByTime(1000);
      expect(rotation.show(entries(9), 30)).toBe(false);
    }
    expect(turn).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(1);
  });

  it.each([
    { change: "entries", title: "Newer", seconds: 30 },
    { change: "time per page", title: "First", seconds: 60 },
  ])("starts the time anew with other $change", ({ title, seconds }) => {
    rotation.show(entries(9), 30);
    vi.advanceTimersByTime(20_000);
    expect(rotation.show(entries(9, title), seconds)).toBe(true);
    vi.advanceTimersByTime(seconds * 1000 - 1);
    expect(turn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(turn).toHaveBeenCalledTimes(1);
  });

  it("stops for a message and starts again with the same list", () => {
    rotation.show(entries(9), 30);
    rotation.stop();
    vi.advanceTimersByTime(90_000);
    expect(turn).not.toHaveBeenCalled();
    expect(rotation.show(entries(9), 30)).toBe(true);
    vi.advanceTimersByTime(30_000);
    expect(turn).toHaveBeenCalledTimes(1);
  });

  it("has nothing to turn with a single page", () => {
    expect(rotation.show(entries(3), 30)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(rotation.show(entries(3), 30)).toBe(false);
  });
});
