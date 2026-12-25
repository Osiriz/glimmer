import { describe, expect, it } from "vitest";
import { UPTIMEKUMA_MAX_CHECKS } from "./model";
import type { Check, Monitor, MonitorState, UptimekumaStatus } from "./model";
import {
  boardLayout,
  cellCount,
  formatDuration,
  formatPing,
  formatUptime,
  listLayout,
  moreText,
  MORE_HEIGHT,
  statusView,
  stripView,
} from "./view";

const up = (pingMs: number | null): Check => ({ state: "up", pingMs });

function monitor(rest: Partial<Monitor> = {}): Monitor {
  return {
    name: "Router",
    state: "up",
    uptime: 100,
    pingMs: 20,
    sinceMinutes: null,
    sinceAtLeast: false,
    checks: [up(20)],
    ...rest,
  };
}

const failed = (state: MonitorState, rest: Partial<Monitor> = {}) =>
  monitor({ state, pingMs: null, sinceMinutes: 14, ...rest });

// The card of these monitors; the counts are those of the list unless given.
function status(monitors: Monitor[], rest: Partial<UptimekumaStatus> = {}): UptimekumaStatus {
  const count = (state: MonitorState) => monitors.filter((entry) => entry.state === state).length;
  return {
    kind: "status",
    stale: false,
    counts: {
      up: count("up"),
      down: count("down"),
      pending: count("pending"),
      maintenance: count("maintenance"),
      unknown: count("unknown"),
    },
    uptime: 100,
    pingMs: 20,
    monitors,
    ...rest,
  };
}

const many = (count: number) => status(Array.from({ length: count }, () => monitor()));
const digits = (text: string) => text.match(/\d+/g) ?? [];

function tiles(value: UptimekumaStatus) {
  const [monitors, uptime, response] = statusView(value).tiles;
  if (!monitors || !uptime || !response) throw new Error("expected three tiles");
  return { monitors, uptime, response };
}

function only(value: UptimekumaStatus) {
  const [first] = statusView(value).monitors;
  if (!first) throw new Error("expected a monitor");
  return first;
}

const side = (rest: Partial<Monitor>) => only(status([failed("down", rest)])).side;
const box = (width: number, height: number) => ({ width, height, gap: 6 });

describe("the figures", () => {
  it("give a duration in one whole unit, never more than has passed", () => {
    expect([0, 1, 59, 60, 119, 1439, 1440, 2879, 2880].map((minutes) => formatDuration(minutes))).toEqual([
      "< 1 min",
      "1 min",
      "59 min",
      "1 h",
      "1 h",
      "23 h",
      "1 d",
      "1 d",
      "2 d",
    ]);
  });

  it("give a response time in at most six characters", () => {
    expect([0, 999, 1000, 9949, 9950, 48_000].map((ms) => formatPing(ms))).toEqual([
      "0 ms",
      "999 ms",
      "1.0 s",
      "9.9 s",
      "10 s",
      "48 s",
    ]);
  });

  it("give the uptime with two decimals and 100 % only when nothing is missing", () => {
    expect([100, 99.99, 99.5, 0].map((percent) => formatUptime(percent))).toEqual([
      "100%",
      "99.99%",
      "99.50%",
      "0.00%",
    ]);
  });
});

describe("the badge", () => {
  it("names the most serious state and its number, and is only fine when every monitor is up", () => {
    const all = [failed("maintenance"), failed("unknown"), failed("pending"), failed("down")];
    const badges = all.map((_, index) => statusView(status([monitor(), ...all.slice(0, index + 1)])).badge);
    expect(badges.map(({ tone }) => tone)).toEqual(["neutral", "warn", "warn", "critical"]);
    expect(badges.map(({ text }) => digits(text))).toEqual([["1"], ["1"], ["1"], ["1"]]);
    const fine = statusView(status([monitor()])).badge;
    expect(fine.tone).toBe("normal");
    expect(new Set([fine, ...badges].map(({ text }) => text)).size).toBe(5);
  });

  it("counts the monitors the card does not carry", () => {
    const counts = { up: 70, down: 12, pending: 0, maintenance: 0, unknown: 0 };
    expect(digits(statusView(status([failed("down")], { counts })).badge.text)).toEqual(["12"]);
  });

  it("says that old data is old, whatever it shows, while the outage stays in the tile and the row", () => {
    const fine = statusView(status([monitor()], { stale: true }));
    const outage = statusView(status([failed("down")], { stale: true }));
    expect(fine.badge.tone).toBe("warn");
    expect(outage.badge).toEqual(fine.badge);
    expect(outage.tiles[0]?.tone).toBe("critical");
    expect(outage.monitors[0]?.tone).toBe("critical");
  });
});

describe("the tiles", () => {
  it("show how many monitors are up", () => {
    const tile = tiles(status([failed("down"), monitor(), monitor(), monitor()])).monitors;
    expect(digits(tile.figure)).toEqual(["3", "4"]);
    expect(tile.fill).toBe(75);
    expect(digits(tile.note)).toEqual(["1"]);
  });

  it("colour that tile by the most serious problem; maintenance is none", () => {
    const tone = (state: MonitorState) => tiles(status([failed(state), monitor()])).monitors.tone;
    expect([tone("down"), tone("pending"), tone("unknown"), tone("maintenance")]).toEqual([
      "critical",
      "warn",
      "warn",
      "normal",
    ]);
    const fine = tiles(status([monitor()])).monitors;
    expect(fine.tone).toBe("normal");
    expect(digits(fine.note)).toEqual([]);
  });

  it("show the mean uptime and the lowest one", () => {
    const list = [monitor({ uptime: 97.5 }), monitor({ uptime: null }), monitor()];
    const tile = tiles(status(list, { uptime: 98.75 })).uptime;
    expect(digits(tile.figure)).toEqual(["98", "75"]);
    expect(digits(tile.note)).toEqual(["97", "50"]);
    expect(tile.fill).toBe(98.75);
  });

  it("colour a low uptime", () => {
    const tones = [100, 99, 98.99, 90, 89.99].map(
      (uptime) => tiles(status([monitor()], { uptime })).uptime.tone,
    );
    expect(tones).toEqual(["normal", "normal", "warn", "warn", "critical"]);
  });

  it("compare the mean response with the slowest monitor that is up", () => {
    const list = [monitor({ pingMs: 80 }), monitor({ pingMs: null }), { ...failed("pending"), pingMs: 900 }];
    const tile = tiles(status(list, { pingMs: 20 })).response;
    expect(tile.fill).toBe(25);
    expect(digits(tile.note)).toEqual(["80"]);
  });

  it("never fill more than the bar when the slowest monitor is not on the card", () => {
    const tile = tiles(status([monitor({ pingMs: 10 })], { pingMs: 40 })).response;
    expect(tile.fill).toBe(100);
    expect(digits(tile.note)).toEqual(["40"]);
    expect(tiles(status([monitor({ pingMs: 0 })], { pingMs: 0 })).response.fill).toBe(0);
  });

  it("show no value that is not known", () => {
    const list = [monitor({ uptime: null, pingMs: null })];
    const { uptime, response } = tiles(status(list, { uptime: null, pingMs: null }));
    for (const tile of [uptime, response]) {
      expect(digits(tile.figure)).toEqual([]);
      expect(tile.note).toBe("");
      expect(tile.fill).toBe(0);
      expect(tile.tone).toBe("normal");
    }
  });
});

describe("a monitor", () => {
  it("shows its uptime and response while it is up", () => {
    const view = only(status([monitor({ name: "NAS", uptime: 99.82, pingMs: 23 })]));
    expect(view).toMatchObject({ name: "NAS", state: "up", tone: "normal" });
    expect(digits(view.main)).toEqual(["99", "82"]);
    expect(digits(view.side)).toEqual(["23"]);
  });

  it("marks a missing value, and leaves the response out when no monitor has one", () => {
    const blank = monitor({ uptime: null, pingMs: null });
    const beside = only(status([blank, monitor()]));
    expect(beside.main).not.toBe("");
    expect(digits(beside.main + beside.side)).toEqual([]);
    expect(beside.side).not.toBe("");
    // The old response time of a monitor that is not up does not count.
    expect(only(status([blank, { ...failed("down"), pingMs: 5 }])).side).toBe("");
  });

  it("says its state in words when it is not up, with an own text for each", () => {
    const states = ["down", "pending", "unknown", "maintenance"] as const;
    const views = states.map((state) => only(status([failed(state)])));
    expect(views.map(({ tone }) => tone)).toEqual(["critical", "warn", "warn", "neutral"]);
    expect(new Set(views.map(({ main }) => main)).size).toBe(4);
    for (const view of views) {
      expect(digits(view.main)).toEqual([]);
      expect(digits(view.side)).toEqual(["14"]);
    }
  });

  it("says since when, as a lower limit when the begin is not known", () => {
    expect(side({ sinceMinutes: 200 })).toBe("3 h");
    expect(side({ sinceMinutes: 200, sinceAtLeast: true })).toBe("> 3 h");
    expect(side({ sinceMinutes: 0, sinceAtLeast: true })).toBe("");
    expect(side({ sinceMinutes: null })).toBe("");
  });

  it("tells a monitor without any check from one whose latest check is old", () => {
    const old = only(status([failed("unknown")]));
    const never = only(status([failed("unknown", { sinceMinutes: null, checks: [] })]));
    expect(never.main).not.toBe(old.main);
    expect(never.tone).toBe("warn");
  });
});

describe("moreText", () => {
  it("is empty when every monitor is shown", () => {
    expect(moreText(many(3), 3)).toBe("");
  });

  it("counts the hidden monitors, also those the card does not carry", () => {
    const value = status([monitor(), monitor()], {
      counts: { up: 70, down: 0, pending: 0, maintenance: 5, unknown: 0 },
    });
    expect(digits(moreText(value, 2))).toEqual(["73"]);
  });

  it("names the hidden problems; maintenance is none", () => {
    const list = [failed("down"), failed("pending"), failed("unknown"), failed("maintenance"), monitor()];
    expect([0, 1, 2, 3, 4].map((shown) => digits(moreText(status(list), shown)))).toEqual([
      ["5", "3"],
      ["4", "2"],
      ["3", "1"],
      ["2"],
      ["1"],
    ]);
  });
});

describe("stripView", () => {
  it("draws the latest checks, the slowest one full", () => {
    const { cells, checks, peak } = stripView([up(900), up(10), up(40), up(20)], 3);
    expect(cells.map(({ fill }) => fill)).toEqual([25, 100, 50]);
    expect(digits(checks)).toEqual(["3"]);
    expect(digits(peak)).toEqual(["40"]);
  });

  it("keeps a fast check and one without a time visible", () => {
    const fills = stripView([up(1), up(null), up(1000)], 3).cells.map(({ fill }) => fill);
    expect(fills[0]).toBeGreaterThan(0);
    expect(fills).toEqual([fills[0], fills[0], 100]);
  });

  it("fills the cell of a check that did not succeed, whatever time it has", () => {
    const states = ["down", "pending", "maintenance", "unknown"] as const;
    const { cells, peak } = stripView([up(10), ...states.map((state) => ({ state, pingMs: 500 }))], 5);
    expect(cells).toEqual([{ state: "up", fill: 100 }, ...states.map((state) => ({ state, fill: 100 }))]);
    expect(digits(peak)).toEqual(["10"]);
  });

  it("draws even cells without response times", () => {
    for (const checks of [
      [up(null), up(null)],
      [up(0), up(0)],
    ]) {
      const [first, second] = stripView(checks, 2).cells;
      expect(first).toEqual(second);
      expect(first?.fill).toBeGreaterThan(0);
      expect(first?.fill).toBeLessThan(100);
    }
    expect(stripView([up(null)], 1).peak).toBe("");
  });

  it("leaves cells empty on the left while there are fewer checks", () => {
    const { cells, checks } = stripView([up(10)], 3);
    expect(cells.map(({ state }) => state)).toEqual(["none", "none", "up"]);
    expect(cells[0]?.fill).toBe(0);
    expect(digits(checks)).toEqual(["1"]);
    expect(stripView([], 2).cells.map(({ state }) => state)).toEqual(["none", "none"]);
  });
});

describe("cellCount", () => {
  it("takes as many cells as fit, at most the checks of a card", () => {
    expect(cellCount(70, 7)).toBe(10);
    expect(cellCount(100_000, 7)).toBe(UPTIMEKUMA_MAX_CHECKS);
    expect(cellCount(3, 7)).toBe(1);
  });

  it("takes a few less when they divide the strip into whole pixels", () => {
    // 39 cells of 7 pixels fit and leave one pixel, 40 would not fit.
    expect(cellCount(274, 7)).toBe(39);
    // 11 fit and leave 3 pixels; 10 leave none.
    expect(cellCount(80, 7)).toBe(10);
    // 13 fit and leave 6 pixels, 12 leave one; 8 would leave one as well, but are too few.
    expect(cellCount(97, 7)).toBe(12);
  });
});

describe("listLayout", () => {
  it("gives few monitors large panels", () => {
    expect(listLayout(box(296, 336), 1)).toMatchObject({ form: "panel", columns: 1, rows: 1, shown: 1 });
    expect(listLayout(box(296, 336), 2)).toMatchObject({ form: "panel", rows: 2, shown: 2 });
  });

  it("gives more monitors rows, the largest text that shows them all", () => {
    const five = listLayout(box(296, 336), 5);
    const six = listLayout(box(296, 336), 6);
    expect(five).toMatchObject({ form: "row", rows: 5, shown: 5 });
    expect(six).toMatchObject({ form: "row", rows: 6, shown: 6 });
    expect(five.scale).toBeGreaterThan(six.scale);
  });

  it("shows whole rows only when there is no room for all", () => {
    expect(listLayout(box(296, 336), 60)).toEqual({
      form: "row",
      scale: 1,
      columns: 1,
      rows: 6,
      shown: 6,
      span: 1,
    });
  });

  it("uses further columns, and the first monitor covers what stays empty", () => {
    expect(listLayout(box(1010, 256), 3)).toMatchObject({ form: "panel", columns: 3, rows: 1, span: 1 });
    expect(listLayout(box(1010, 256), 5)).toMatchObject({ columns: 3, rows: 2, shown: 5, span: 2 });
    // One monitor is never split.
    expect(listLayout(box(2000, 256), 1)).toMatchObject({ columns: 1, span: 1 });
  });

  it("shows one monitor even where there is hardly any room", () => {
    expect(listLayout(box(100, 20), 4)).toMatchObject({ form: "row", columns: 1, rows: 1, shown: 1 });
  });
});

describe("boardLayout", () => {
  const portrait = { width: 296, height: 416, gap: 6 };
  const landscape = { width: 456, height: 256, gap: 6 };

  it("puts the tiles above the monitors in portrait and beside them in landscape", () => {
    expect(boardLayout(portrait, false, many(12))).toMatchObject({ tiles: "row", shown: 6, more: true });
    expect(boardLayout(landscape, true, many(12))).toMatchObject({ tiles: "side", shown: 4, more: true });
  });

  it("keeps room for the last line only when monitors are missing", () => {
    // Five rows fill the landscape page; with the line there is room for four.
    expect(boardLayout(landscape, true, many(5))).toMatchObject({ shown: 5, more: false });
    expect(boardLayout(landscape, true, many(6))).toMatchObject({ shown: 4, more: true });
    const higher = { ...landscape, height: landscape.height + MORE_HEIGHT + landscape.gap };
    expect(boardLayout(higher, true, many(6))).toMatchObject({ shown: 5, more: true });
  });

  it("has the last line also when the card does not carry every monitor", () => {
    const counts = { up: 70, down: 0, pending: 0, maintenance: 0, unknown: 0 };
    const value = status([monitor(), monitor()], { counts });
    expect(boardLayout(portrait, false, value)).toMatchObject({ shown: 2, more: true });
  });

  it("gives the tiles more height only while every monitor still fits", () => {
    const long = { ...portrait, height: 890 };
    const few = boardLayout(long, false, many(12));
    const full = boardLayout(long, false, many(60));
    expect(few.more).toBe(false);
    expect(full.more).toBe(true);
    expect(few.tilesSize).toBeGreaterThan(full.tilesSize);
    expect(full.tilesSize).toBe(boardLayout(portrait, false, many(12)).tilesSize);
  });

  it("stacks the tiles on a long display with few monitors", () => {
    const long = { ...portrait, height: 1210 };
    const one = boardLayout(long, false, many(1));
    expect(one).toMatchObject({ tiles: "stack", form: "panel", shown: 1 });
    expect(one.tilesSize).toBeGreaterThan(boardLayout(long, false, many(3)).tilesSize);
    expect(one.tilesSize).toBeLessThan(long.height * 0.6);
    expect(boardLayout(long, false, many(12)).tiles).toBe("row");
    expect(boardLayout({ ...long, width: 900 }, false, many(1)).tiles).toBe("row");
  });

  it("limits the width of the tiles beside the monitors", () => {
    const wide = { ...landscape, width: 1256 };
    const sizes = [boardLayout(landscape, true, many(3)), boardLayout(wide, true, many(3))].map(
      ({ tilesSize }) => tilesSize,
    );
    expect(sizes).toEqual([124, 240]);
    expect(boardLayout(wide, true, many(1)).tilesSize).toBeGreaterThan(240);
  });
});
