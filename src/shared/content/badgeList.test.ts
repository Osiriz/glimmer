import { describe, expect, it } from "vitest";
import { dropIndexAt, placeItem, removeItem, shiftItem } from "./badgeList";

describe("placeItem", () => {
  it("places a new item at a clamped position", () => {
    expect(placeItem<string>([], "a", 0)).toEqual(["a"]);
    expect(placeItem(["a"], "b", 1)).toEqual(["a", "b"]);
    expect(placeItem(["a"], "b", 0)).toEqual(["b", "a"]);
    expect(placeItem(["a"], "b", 99)).toEqual(["a", "b"]);
    expect(placeItem(["a"], "b", -5)).toEqual(["b", "a"]);
    expect(placeItem(["a"], "b", 0.9)).toEqual(["b", "a"]);
  });

  it("moves an item that is already listed instead of duplicating it", () => {
    expect(placeItem(["a", "b", "c"], "c", 0)).toEqual(["c", "a", "b"]);
    expect(placeItem(["a", "b", "c"], "a", 2)).toEqual(["b", "c", "a"]);
  });

  it("refuses a new item when the list is full, but still reorders", () => {
    expect(placeItem(["a", "b"], "c", 0, 2)).toEqual(["a", "b"]);
    expect(placeItem(["a", "b"], "b", 0, 2)).toEqual(["b", "a"]);
    expect(placeItem(["a"], "b", 1, 2)).toEqual(["a", "b"]);
  });

  it("does not modify its input", () => {
    const order = ["a", "b"];
    placeItem(order, "c", 0);
    placeItem(order, "c", 0, 2);
    removeItem(order, "a");
    shiftItem(order, "a", 1);
    expect(order).toEqual(["a", "b"]);
  });
});

describe("removeItem", () => {
  it("removes an item and ignores one that is not listed", () => {
    expect(removeItem(["a", "b"], "a")).toEqual(["b"]);
    expect(removeItem(["a"], "z")).toEqual(["a"]);
  });

  it("keeps the minimum number of items", () => {
    expect(removeItem(["a", "b"], "a", 1)).toEqual(["b"]);
    expect(removeItem(["a"], "a", 1)).toEqual(["a"]);
  });
});

describe("shiftItem", () => {
  it("shifts an item by one step and stops at the edges", () => {
    const order = ["a", "b", "c"];
    expect(shiftItem(order, "b", -1)).toEqual(["b", "a", "c"]);
    expect(shiftItem(order, "b", 1)).toEqual(["a", "c", "b"]);
    expect(shiftItem(order, "a", -1)).toEqual(order);
    expect(shiftItem(order, "c", 1)).toEqual(order);
    expect(shiftItem(order, "z", 1)).toEqual(order);
  });
});

describe("dropIndexAt", () => {
  // Two rows: three badges of 100 px in the first row, one in the second.
  const rects = [
    { left: 0, right: 100, top: 0, bottom: 30 },
    { left: 110, right: 210, top: 0, bottom: 30 },
    { left: 220, right: 320, top: 0, bottom: 30 },
    { left: 0, right: 100, top: 40, bottom: 70 },
  ];

  it("inserts before the badge whose left half the pointer is over", () => {
    expect(dropIndexAt(rects, 10, 15)).toBe(0);
    expect(dropIndexAt(rects, 140, 15)).toBe(1);
    expect(dropIndexAt(rects, 230, 15)).toBe(2);
  });

  it("inserts after the badge whose right half the pointer is over", () => {
    expect(dropIndexAt(rects, 90, 15)).toBe(1);
    expect(dropIndexAt(rects, 300, 15)).toBe(3);
    expect(dropIndexAt(rects, 60, 55)).toBe(4);
  });

  it("uses the row below when the pointer is in the gap between rows", () => {
    expect(dropIndexAt(rects, 500, 35)).toBe(3);
  });

  it("goes to the end below everything and into an empty box", () => {
    expect(dropIndexAt(rects, 10, 200)).toBe(4);
    expect(dropIndexAt([], 10, 10)).toBe(0);
  });

  it("goes before the first badge when the pointer is above it", () => {
    expect(dropIndexAt(rects, 500, -5)).toBe(0);
  });
});

describe("dropIndexAt on the edges of a badge", () => {
  const rects = [
    { left: 0, right: 100, top: 0, bottom: 30 },
    { left: 110, right: 210, top: 0, bottom: 30 },
    { left: 0, right: 100, top: 40, bottom: 70 },
  ];

  it("treats a pointer exactly on the top edge of a badge as inside its row", () => {
    expect(dropIndexAt(rects, 90, 40)).toBe(3);
  });

  it("treats a pointer exactly on the bottom edge of a badge as inside its row", () => {
    expect(dropIndexAt(rects, 10, 30)).toBe(0);
  });

  it("puts a pointer exactly in the middle of a badge after it", () => {
    expect(dropIndexAt(rects, 50, 15)).toBe(1);
  });
});
