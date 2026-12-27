import { describe, expect, it } from "vitest";
import { MAX_TRANSFERS } from "../../src/shared/display/transferHistory";
import type { TransferRecord } from "../../src/shared/display/transferHistory";
import { PageTransfers, parseTransferStart } from "./transfers";

/**
 * A transfer.
 * @param at when it ended
 * @returns the record
 */
function record(at: number): TransferRecord {
  return { kind: "region", rects: 1, bytes: 600, ms: 4, at };
}

describe("PageTransfers", () => {
  it("counts with the time of the server", () => {
    let browser = 1000;
    const transfers = new PageTransfers(() => browser);
    transfers.takeState({ transfers: [], now: 61_000 });
    browser += 500;
    expect(transfers.now()).toBe(61_500);
  });

  it("adds the transfers of the events to the ones of the state", () => {
    const transfers = new PageTransfers(() => 0);
    transfers.takeState({ transfers: [record(1)], now: 5 });
    expect(transfers.add(JSON.stringify(record(6)))).toBe(true);
    expect(transfers.list()).toEqual([record(1), record(6)]);
  });

  it.each(["region", "full", "failed"] as const)("takes a transfer of the kind %s", (kind) => {
    const transfers = new PageTransfers(() => 0);
    expect(transfers.add(JSON.stringify({ ...record(1), kind }))).toBe(true);
    expect(transfers.list()).toEqual([{ ...record(1), kind }]);
  });

  it("keeps a transfer that arrived while the state was on its way, and none twice", () => {
    const transfers = new PageTransfers(() => 0);
    transfers.add(JSON.stringify(record(4)));
    transfers.add(JSON.stringify(record(5)));
    transfers.add(JSON.stringify(record(9)));
    transfers.takeState({ transfers: [record(4), record(5)], now: 5 });
    expect(transfers.list()).toEqual([record(4), record(5), record(9)]);
  });

  it("forgets the oldest", () => {
    const transfers = new PageTransfers(() => 0);
    const full = Array.from({ length: MAX_TRANSFERS }, (_, index) => record(index));
    transfers.takeState({ transfers: full, now: 100 });
    transfers.add(JSON.stringify(record(200)));
    expect(transfers.list()).toEqual([...full.slice(1), record(200)]);
    transfers.takeState({ transfers: full, now: 100 });
    expect(transfers.list()).toHaveLength(MAX_TRANSFERS);
  });

  it.each(["", "{}", "null", JSON.stringify({ ...record(1), kind: "other" })])(
    "ignores the event %j",
    (data) => {
      const transfers = new PageTransfers(() => 0);
      expect(transfers.add(data)).toBe(false);
      expect(transfers.list()).toEqual([]);
    },
  );
});

describe("parseTransferStart", () => {
  it("reads the regions and refuses anything else", () => {
    const start = { areas: [{ x: 0, y: 8, w: 16, h: 8 }], frame: { w: 320, h: 480 } };
    expect(parseTransferStart(JSON.stringify(start))).toEqual(start);
    expect(parseTransferStart("{}")).toBeNull();
    expect(parseTransferStart("x")).toBeNull();
  });
});
