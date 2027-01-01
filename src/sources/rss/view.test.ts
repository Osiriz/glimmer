import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildRoundRss,
  RSS_PAGE_SIZE,
  SMALL_PAGE,
  nextPage,
  pageColumns,
  pageCount,
  pageEntries,
  pageGrid,
  pageLayout,
  PageRotation,
  rowHeights,
  RSS_MAX_PER_PAGE,
  textLines,
} from "./view";
import { RSS_DEFAULT_PAGE_SECONDS, RSS_MAX_ENTRIES, RSS_PAGE_SECONDS, RssPageSecondsSchema } from "./model";
import type { RssEntry, RssListBody } from "./model";

const roundEntry = (title: string, published: number | null): RssEntry => ({
  feed: "News",
  title,
  text: "",
  published,
});
const roundBody = (items: RssEntry[], stale = false): RssListBody => ({
  kind: "feed",
  feeds: 1,
  entries: items,
  stale,
});

describe("buildRoundRss", () => {
  it("keeps undated headlines in order, limits the ring to ten, and marks whether the current headline has time", () => {
    const items = [
      roundEntry("Newest", 100),
      roundEntry("No date", null),
      ...Array.from({ length: 10 }, (_, i) => roundEntry(`Older ${i}`, 90 - i)),
    ];
    const firstPage = buildRoundRss(roundBody(items), 0, "time");
    expect(firstPage).toMatchObject({ title: "Newest", hasTime: true, time: "time" });
    const undated = buildRoundRss(roundBody(items), 1, "");
    expect(undated).toMatchObject({ title: "No date", hasTime: false, time: "" });
    expect(undated?.strokes).toHaveLength(10);
    expect(buildRoundRss(roundBody(items, true), 1, "")).toMatchObject({
      title: "No date",
      hasTime: false,
      time: "",
      stale: true,
    });
    const tenth = buildRoundRss(roundBody(items), 9, "time");
    expect(tenth?.title).toBe("Older 7");
    expect(tenth?.strokes.filter(({ color }) => color === "var(--accent)")).toHaveLength(1);
    expect(buildRoundRss(roundBody(items), Number.NaN, "time")?.title).toBe("Newest");
  });

  it("returns null when the list is empty or its first entry is missing", () => {
    const sparse: RssEntry[] = [];
    sparse.length = 1;
    expect(buildRoundRss(roundBody([]), 0, "")).toBeNull();
    expect(buildRoundRss(roundBody(sparse), 0, "")).toBeNull();
  });
});

describe("pages", () => {
  it("holds three pages of the biggest page and the allowed times", () => {
    expect(RSS_MAX_ENTRIES).toBe(RSS_MAX_PER_PAGE * 3);
    expect(RSS_PAGE_SECONDS).toEqual([30, 60, 100]);
    expect(RssPageSecondsSchema.safeParse(RSS_DEFAULT_PAGE_SECONDS).success).toBe(true);
    expect(RssPageSecondsSchema.safeParse(45).success).toBe(false);
  });

  it("counts the pages", () => {
    expect([0, 1, 3, 4, 9].map((count) => pageCount(count))).toEqual([0, 1, 1, 2, 3]);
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

  it("counts and slices pages of another size, never more than three", () => {
    const all = Array.from({ length: 30 }, (_, index) => index);
    expect(pageCount(30, 5)).toBe(3);
    expect(pageCount(30)).toBe(3);
    expect(pageCount(30, 1, 10)).toBe(10);
    expect(pageEntries(all, 1, 5)).toEqual([5, 6, 7, 8, 9]);
    expect(pageEntries(all, 9, 5)).toEqual([10, 11, 12, 13, 14]);
    expect(pageEntries(all, 19, 1, 10)).toEqual([9]);
  });

  it.each([
    { name: "a narrow list", width: 296, count: 30, columns: 1 },
    { name: "a wide list", width: 616, count: 30, columns: 2 },
    { name: "a very wide list", width: 1398, count: 30, columns: 3 },
    { name: "a wide list with few entries", width: 616, count: 3, columns: 1 },
    { name: "a very wide list with few entries", width: 1398, count: 2, columns: 2 },
    { name: "a very wide list with one entry", width: 1398, count: 1, columns: 1 },
    { name: "a list without room yet", width: 0, count: 0, columns: 1 },
  ])("opens the columns of $name", ({ width, count, columns }) => {
    expect(pageColumns(width, 6, count)).toBe(columns);
  });

  it.each([
    { name: "a low list", height: 230, count: 30, columns: 1, need: 180, rows: 3 },
    { name: "a tall list", height: 1280, count: 30, columns: 1, need: 180, rows: 10 },
    { name: "a list of long entries", height: 550, count: 30, columns: 1, need: 180, rows: 4 },
    { name: "a list of short entries", height: 550, count: 30, columns: 1, need: 74, rows: 6 },
    { name: "three columns", height: 900, count: 30, columns: 3, need: 74, rows: 3 },
    { name: "a list with few entries", height: 1280, count: 2, columns: 1, need: 180, rows: 2 },
    { name: "a list just over one page", height: 1280, count: 11, columns: 1, need: 180, rows: 6 },
    { name: "two columns just over one page", height: 310, count: 7, columns: 2, need: 180, rows: 2 },
    { name: "a list without room yet", height: 0, count: 0, columns: 1, need: 0, rows: 1 },
  ])("divides $name into rows", ({ height, count, columns, need, rows }) => {
    expect(pageLayout(height, 6, count, columns, need)).toEqual({ columns, rows, perPage: columns * rows });
  });

  it("lets the newest entry cover the columns that would stay empty", () => {
    expect(pageGrid(6, 2)).toEqual({ rows: 3, span: 1 });
    expect(pageGrid(5, 2)).toEqual({ rows: 3, span: 2 });
    expect(pageGrid(7, 3)).toEqual({ rows: 3, span: 3 });
    expect(pageGrid(1, 3)).toEqual({ rows: 1, span: 3 });
    expect(pageGrid(4, 1)).toEqual({ rows: 4, span: 1 });
    expect(pageGrid(0, 1)).toEqual({ rows: 1, span: 1 });
  });

  it("shares spare height equally, but does not blow a row up", () => {
    expect(rowHeights([100, 60], 186, 6)).toEqual([110, 70]);
    expect(rowHeights([100, 50], 1000, 6)).toEqual([140, 70]);
  });

  it("takes missing height from the highest rows and keeps their order", () => {
    expect(rowHeights([200, 50, 180], 262, 6)).toEqual([100, 50, 100]);
    expect(rowHeights([90, 90], 0, 6)).toEqual([0, 0]);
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

  it("starts anew with another page size, not for entries no page shows", () => {
    expect(rotation.show(entries(20), 30)).toBe(true);
    expect(rotation.show(entries(25), 30)).toBe(false);
    expect(rotation.show(entries(25), 30, 6)).toBe(true);
    expect(rotation.show(entries(25), 30, 25)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("turns at most ten round headlines and ignores entries outside that rotation", () => {
    expect(rotation.show(entries(12), 30, 1, 10)).toBe(true);
    expect(rotation.show(entries(11), 30, 1, 10)).toBe(false);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(30_000);
    expect(turn).toHaveBeenCalledTimes(1);
    expect(rotation.show(entries(12), 30, 1, 9)).toBe(true);
  });

  it("has nothing to turn with a single page", () => {
    expect(rotation.show(entries(3), 30)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(rotation.show(entries(3), 30)).toBe(false);
  });
});

describe("the round headline ring", () => {
  const items = [roundEntry("One", null), roundEntry("Two", null), roundEntry("Three", null)];

  it("shows the last headline for a page beyond the end", () => {
    expect(buildRoundRss(roundBody(items), 99, "")?.title).toBe("Three");
  });

  it("lights the piece of the shown headline", () => {
    expect(buildRoundRss(roundBody(items), 1, "")?.strokes.map((stroke) => stroke.color)).toEqual([
      "var(--round-track)",
      "var(--accent)",
      "var(--round-track)",
    ]);
  });
});

describe("the small page and the entries a rotation looks at", () => {
  it("is one column with a full page of rows", () => {
    expect(SMALL_PAGE).toEqual({ columns: 1, rows: RSS_PAGE_SIZE, perPage: RSS_PAGE_SIZE });
  });

  it("redraws when an entry of a later page changes", () => {
    const rotation = new PageRotation(() => undefined);
    const list = ["a", "b", "c", "d"];
    rotation.show(list, RSS_DEFAULT_PAGE_SECONDS);
    expect(rotation.show(["a", "b", "c", "x"], RSS_DEFAULT_PAGE_SECONDS)).toBe(true);
    rotation.stop();
  });
});
