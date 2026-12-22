import { describe, expect, it } from "vitest";
import { nextPage, pageCount, pageEntries, RSS_PAGE_SIZE, textLines } from "./view";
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
