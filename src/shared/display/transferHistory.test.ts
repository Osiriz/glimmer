import { describe, expect, it, vi } from "vitest";
import { digitGroups } from "../../testUtils";
import { DEFAULT_CAPABILITIES, TURING_3_5_SIZE } from "./panelDriver";
import {
  MAX_TRANSFERS,
  TransferHistory,
  ageSeconds,
  barFraction,
  describeThroughput,
  describeTransfer,
  formatAge,
  formatBytes,
  formatDuration,
  fullFrameBytes,
  lastSuccessful,
  overlayBoxes,
  summarizeTransfers,
  throughputKBs,
  type TransferKind,
  type TransferRecord,
  type TransferStart,
} from "./transferHistory";

/** The bytes of a full frame of the 3.5" display, which most of the cases below are written for. */
const FULL_FRAME_BYTES = fullFrameBytes(TURING_3_5_SIZE, DEFAULT_CAPABILITIES);

/**
 * A transfer record with defaults.
 * @param kind what the transfer was
 * @param overrides the fields that differ from the defaults
 * @returns the record
 */
function transfer(kind: TransferKind, overrides: Partial<TransferRecord> = {}): TransferRecord {
  return { kind, rects: 1, bytes: 6000, ms: 50, at: 0, ...overrides };
}

describe("fullFrameBytes", () => {
  it("is the pixels of a full frame plus one header", () => {
    expect(FULL_FRAME_BYTES).toBe(307_206);
  });

  it("follows the size of the display", () => {
    expect(fullFrameBytes({ width: 480, height: 800 }, DEFAULT_CAPABILITIES)).toBe(768_006);
    expect(fullFrameBytes({ width: 600, height: 1024 }, DEFAULT_CAPABILITIES)).toBe(1_228_806);
  });
});

describe("fullFrameBytes of another pixel format", () => {
  it("counts four bytes per pixel and the overhead of the panel", () => {
    const capabilities = { pixelFormat: "rgba", rectOverheadBytes: 750 } as const;
    expect(fullFrameBytes({ width: 480, height: 800 }, capabilities)).toBe(480 * 800 * 4 + 750);
  });
});

describe("TransferHistory", () => {
  it("keeps the records oldest first", () => {
    const history = new TransferHistory();
    history.record(transfer("full", { at: 1 }));
    history.record(transfer("region", { at: 2 }));
    expect(history.list().map((record) => record.at)).toEqual([1, 2]);
  });

  it("drops the oldest record beyond the limit", () => {
    const history = new TransferHistory();
    for (let at = 0; at < MAX_TRANSFERS + 5; at++) history.record(transfer("region", { at }));
    expect(history.list()).toHaveLength(MAX_TRANSFERS);
    expect(history.list()[0]?.at).toBe(5);
    expect(history.list().at(-1)?.at).toBe(MAX_TRANSFERS + 4);
  });

  it("tells every listener about a new record until it unsubscribes", () => {
    const history = new TransferHistory();
    const first = vi.fn();
    const second = vi.fn();
    const stopFirst = history.subscribe(first);
    history.subscribe(second);
    history.record(transfer("region"));
    stopFirst();
    history.record(transfer("region"));
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
  });
});

describe("barFraction", () => {
  it("puts the bottom of the axis at 0 and a full frame near the top", () => {
    expect(barFraction(100)).toBe(0);
    expect(barFraction(FULL_FRAME_BYTES)).toBeGreaterThan(0.9);
    expect(barFraction(FULL_FRAME_BYTES)).toBeLessThan(1);
  });

  it("grows with the size and stays within 0 and 1", () => {
    expect(barFraction(0)).toBe(0);
    expect(barFraction(10)).toBe(0);
    expect(barFraction(1000)).toBeLessThan(barFraction(10_000));
    expect(barFraction(10_000)).toBeLessThan(barFraction(100_000));
    expect(barFraction(10_000_000)).toBe(1);
  });
});

describe("throughputKBs", () => {
  it("is the bytes per millisecond, which is kilobytes per second", () => {
    expect(throughputKBs(transfer("region", { bytes: 6500, ms: 50 }))).toBe(130);
    expect(throughputKBs(transfer("full", { bytes: FULL_FRAME_BYTES, ms: 2300 }))).toBe(134);
  });

  it("is unknown for a failed attempt and for a transfer that took no time", () => {
    expect(throughputKBs(transfer("failed"))).toBeNull();
    expect(throughputKBs(transfer("region", { ms: 0 }))).toBeNull();
  });
});

describe("TransferHistory start listeners", () => {
  const start: TransferStart = { areas: [{ x: 0, y: 0, w: 8, h: 8 }], frame: { w: 320, h: 480 } };

  it("hands the regions to every start listener until it unsubscribes", () => {
    const history = new TransferHistory();
    const first = vi.fn();
    const second = vi.fn();
    const stopFirst = history.subscribeStart(first);
    history.subscribeStart(second);
    history.begin(start);
    stopFirst();
    history.begin(start);
    expect(first).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledWith(start);
    expect(second).toHaveBeenCalledTimes(2);
  });

  it("does not remember the start and does not tell the record listeners", () => {
    const history = new TransferHistory();
    const listener = vi.fn();
    history.subscribe(listener);
    history.begin(start);
    expect(listener).not.toHaveBeenCalled();
    expect(history.list()).toHaveLength(0);
  });
});

describe("overlayBoxes", () => {
  it("turns every area into percentages of the frame", () => {
    const start: TransferStart = {
      areas: [
        { x: 32, y: 48, w: 64, h: 96 },
        { x: 0, y: 0, w: 320, h: 480 },
      ],
      frame: { w: 320, h: 480 },
    };
    expect(overlayBoxes(start)).toEqual([
      { left: 10, top: 10, width: 20, height: 20 },
      { left: 0, top: 0, width: 100, height: 100 },
    ]);
  });

  it("follows a frame of the other orientation", () => {
    const start: TransferStart = { areas: [{ x: 240, y: 0, w: 240, h: 320 }], frame: { w: 480, h: 320 } };
    expect(overlayBoxes(start)).toEqual([{ left: 50, top: 0, width: 50, height: 100 }]);
  });

  it("has no boxes for an empty frame, whatever the areas say", () => {
    const areas = [{ x: 0, y: 0, w: 8, h: 8 }];
    expect(overlayBoxes({ areas, frame: { w: 0, h: 480 } })).toEqual([]);
    expect(overlayBoxes({ areas, frame: { w: 320, h: 0 } })).toEqual([]);
  });

  it("has no boxes without areas", () => {
    expect(overlayBoxes({ areas: [], frame: { w: 320, h: 480 } })).toEqual([]);
  });
});

describe("lastSuccessful", () => {
  it("skips failed attempts at the end", () => {
    const records = [
      transfer("full", { at: 1 }),
      transfer("region", { at: 2 }),
      transfer("failed", { at: 3 }),
    ];
    expect(lastSuccessful(records)?.at).toBe(2);
  });

  it("is null without a success", () => {
    expect(lastSuccessful([])).toBeNull();
    expect(lastSuccessful([transfer("failed")])).toBeNull();
  });
});

describe("summarizeTransfers", () => {
  it("counts the kinds", () => {
    const summary = summarizeTransfers(
      [
        transfer("region"),
        transfer("region"),
        transfer("full", { bytes: FULL_FRAME_BYTES }),
        transfer("failed"),
      ],
      FULL_FRAME_BYTES,
    );
    expect(summary).toMatchObject({ regions: 2, full: 1, failed: 1 });
  });

  it("works out the saving against full frames only, without the failed attempts", () => {
    const summary = summarizeTransfers(
      [
        transfer("full", { bytes: FULL_FRAME_BYTES }),
        transfer("region", { bytes: FULL_FRAME_BYTES / 2 }),
        transfer("failed", { bytes: 1_000_000 }),
      ],
      FULL_FRAME_BYTES,
    );
    expect(summary.savedPercent).toBe(25);
  });

  it("measures the saving against the full frame of the display it is given", () => {
    const bigFrame = fullFrameBytes({ width: 600, height: 1024 }, DEFAULT_CAPABILITIES);
    const summary = summarizeTransfers(
      [transfer("full", { bytes: bigFrame }), transfer("region", { bytes: bigFrame / 2 })],
      bigFrame,
    );
    expect(summary.savedPercent).toBe(25);
  });

  it("saves nothing when only full frames were sent", () => {
    expect(
      summarizeTransfers([transfer("full", { bytes: FULL_FRAME_BYTES })], FULL_FRAME_BYTES).savedPercent,
    ).toBe(0);
  });

  it("never reports a negative saving", () => {
    expect(
      summarizeTransfers([transfer("region", { bytes: FULL_FRAME_BYTES * 2 })], FULL_FRAME_BYTES)
        .savedPercent,
    ).toBe(0);
  });

  it("has no saving without a success", () => {
    expect(summarizeTransfers([], FULL_FRAME_BYTES).savedPercent).toBeNull();
    expect(summarizeTransfers([transfer("failed")], FULL_FRAME_BYTES).savedPercent).toBeNull();
  });
});

describe("ageSeconds", () => {
  it("rounds to whole seconds and is never negative", () => {
    expect(ageSeconds(1000, 3400)).toBe(2);
    expect(ageSeconds(1000, 3600)).toBe(3);
    expect(ageSeconds(5000, 1000)).toBe(0);
  });
});

describe("the formats", () => {
  it("writes an age in seconds below a minute and in minutes above", () => {
    expect(digitGroups(formatAge(5))).toEqual(["5"]);
    expect(digitGroups(formatAge(59))).toEqual(["59"]);
    expect(digitGroups(formatAge(60))).toEqual(["1"]);
    expect(digitGroups(formatAge(150))).toEqual(["2"]);
    expect(formatAge(5)).not.toBe(formatAge(120));
  });

  it("groups the digits of a size in thousands", () => {
    expect(digitGroups(formatBytes(307_206))).toEqual(["307", "206"]);
    expect(digitGroups(formatBytes(42))).toEqual(["42"]);
  });

  it("writes a duration in milliseconds below a second and in seconds with a decimal above", () => {
    expect(digitGroups(formatDuration(41.4))).toEqual(["41"]);
    expect(digitGroups(formatDuration(999))).toEqual(["999"]);
    expect(digitGroups(formatDuration(2300))).toEqual(["2", "3"]);
    expect(formatDuration(41)).not.toBe(formatDuration(2300));
  });
});

describe("describeThroughput", () => {
  it("carries the rate of the transfer", () => {
    const record = transfer("region", { bytes: 6500, ms: 50 });
    expect(digitGroups(describeThroughput(record))).toEqual(["130"]);
  });

  it("has no number without a transfer or for a failed one", () => {
    expect(digitGroups(describeThroughput(null))).toEqual([]);
    expect(digitGroups(describeThroughput(transfer("failed")))).toEqual([]);
  });
});

describe("describeTransfer", () => {
  it("describes a region with its rectangles, size, share of a full frame, timing and age", () => {
    const description = describeTransfer(
      transfer("region", { rects: 2, bytes: 6150, ms: 50 }),
      12,
      FULL_FRAME_BYTES,
    );
    expect(digitGroups(description.title)).toEqual(["2"]);
    expect(digitGroups(description.size)).toEqual(["6", "150", "2", "0"]);
    expect(digitGroups(description.timing)).toEqual(["50", "123"]);
    expect(digitGroups(description.age)).toEqual(["12"]);
  });

  it("works out the share against the full frame it is given", () => {
    const record = transfer("region", { bytes: 6000 });
    const small = describeTransfer(record, 0, 10_000).size;
    const big = describeTransfer(record, 0, 20_000).size;
    expect(digitGroups(small)).toEqual(["6", "000", "60", "0"]);
    expect(digitGroups(big)).toEqual(["6", "000", "30", "0"]);
  });

  it("names a single rectangle differently from several", () => {
    const one = describeTransfer(transfer("region", { rects: 1 }), 0, FULL_FRAME_BYTES).title;
    const two = describeTransfer(transfer("region", { rects: 2 }), 0, FULL_FRAME_BYTES).title;
    expect(one).not.toBe(two.replace("2", "1"));
  });

  it("describes a full frame by its size only", () => {
    const description = describeTransfer(
      transfer("full", { bytes: FULL_FRAME_BYTES, ms: 2300 }),
      3,
      FULL_FRAME_BYTES,
    );
    expect(digitGroups(description.title)).toEqual([]);
    expect(digitGroups(description.size)).toEqual(["307", "206"]);
    expect(digitGroups(description.timing)).toEqual(["2", "3", "134"]);
  });

  it("leaves the rate out when the transfer took no time", () => {
    expect(digitGroups(describeTransfer(transfer("full", { ms: 0 }), 0, FULL_FRAME_BYTES).timing)).toEqual([
      "0",
    ]);
  });

  it("describes a failed attempt by how long it ran before it stopped", () => {
    const description = describeTransfer(transfer("failed", { bytes: 5000, ms: 35 }), 1, FULL_FRAME_BYTES);
    expect(digitGroups(description.timing)).toEqual(["35"]);
    expect(description.title).not.toBe(describeTransfer(transfer("full"), 1, FULL_FRAME_BYTES).title);
  });
});

describe("transfer texts, boundaries and fallbacks", () => {
  it("switches to seconds at exactly one second", () => {
    expect(digitGroups(formatDuration(1000))).toEqual(["1", "0"]);
    expect(digitGroups(formatDuration(999.4))).toEqual(["999"]);
  });

  it("shows a placeholder, not a number or a stringified null, when no rate is known", () => {
    for (const text of [describeThroughput(null), describeThroughput(transfer("failed"))]) {
      expect(text).not.toBe("");
      expect(text).not.toContain("null");
    }
  });

  it("gives every kind its own non-empty title", () => {
    const titles = (["full", "failed", "region"] as const).map(
      (kind) => describeTransfer(transfer(kind), 0, FULL_FRAME_BYTES).title,
    );
    for (const title of titles) expect(title).not.toBe("");
    expect(new Set(titles).size).toBe(3);
  });

  it("writes the plural of the rectangles as the singular plus an ending", () => {
    const one = describeTransfer(transfer("region", { rects: 1 }), 0, FULL_FRAME_BYTES).title;
    const two = describeTransfer(transfer("region", { rects: 2 }), 0, FULL_FRAME_BYTES).title;
    expect(two.replace("2", "1")).toBe(`${one}s`);
  });

  it("tells a failed attempt from a finished transfer of the same duration", () => {
    const failed = describeTransfer(transfer("failed", { ms: 0 }), 0, FULL_FRAME_BYTES).timing;
    const done = describeTransfer(transfer("full", { ms: 0 }), 0, FULL_FRAME_BYTES).timing;
    expect(failed).not.toBe(done);
  });

  it("shows only the duration when the rate is unknown", () => {
    expect(describeTransfer(transfer("full", { ms: 0 }), 0, FULL_FRAME_BYTES).timing).toBe(formatDuration(0));
  });
});
