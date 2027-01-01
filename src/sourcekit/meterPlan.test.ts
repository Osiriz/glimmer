import { describe, expect, it } from "vitest";
import { cardsWithRoom, isSmallDisplay, planCards, planRows, plotLimitOf } from "./meterPlan";

/** A CPU card with its thread strip and three tiles. */
const CPU_BOX = { width: 266, height: 326, second: "threads", tiles: 3, extras: 0, others: 0 } as const;
/** A GPU card with its memory bar, five tiles and two more GPUs. */
const GPU_BOX = { width: 266, height: 326, second: "bar", tiles: 5, extras: 2, others: 2 } as const;
const RAM_BOX = { width: 266, height: 326, second: "bar", tiles: 2, extras: 0, others: 0 } as const;
const NETWORK_BOX = { width: 266, height: 326, second: null, tiles: 3, extras: 0, others: 2 } as const;

/**
 * The size of the head of a RAM card alone on the screen.
 * @param height its content height
 * @param width its content width
 * @param history whether it has a history
 * @returns the step
 */
function step(height: number, width: number, history: boolean): string {
  return planCards([{ ...RAM_BOX, height, width }], height, history, Infinity).step;
}

// How many tiles a card shows that is alone on the screen.
function tiles(box: Parameters<typeof planCards>[0][number], history: boolean): number | undefined {
  return planCards([box], box.height, history, Infinity).cards[0]?.tiles;
}

const columnsAt = (width: number) =>
  planCards([{ ...CPU_BOX, width, tiles: 2 }], 326, false, Infinity).cards[0]?.columns;
const graphAt = (height: number) =>
  planCards([{ ...RAM_BOX, height }], height, true, Infinity).cards[0]?.graphHeight;
const graphsOf = (boxes: Parameters<typeof planCards>[0]) => {
  const { cards } = planCards(boxes, 326, true, Infinity);
  return cards.map((card) => card.graphHeight);
};

describe("planCards", () => {
  it("takes the size of the head from the lowest card, not from each card", () => {
    const low = { ...RAM_BOX, height: 150 };
    const beside = planCards([low, { ...CPU_BOX, height: 150 }, GPU_BOX], 150, true, Infinity);
    expect(beside.step).toBe("m");
    expect(planCards([GPU_BOX], 326, true, Infinity).step).toBe("l");
    // A drives card can be the lowest one.
    expect(planCards([GPU_BOX], 150, true, Infinity).step).toBe("m");
  });

  it("has bigger figures without a graph, as far as the width allows", () => {
    expect([90, 110, 150, 246, 326, 800].map((height) => step(height, 270, false))).toEqual([
      "m",
      "s",
      "m",
      "l",
      "xl",
      "xxl",
    ]);
    expect([246, 326, 800].map((height) => step(height, 270, true))).toEqual(["m", "l", "xl"]);
    expect(step(326, 220, false)).toBe("l");
    expect(step(326, 190, false)).toBe("m");
    expect(step(60, 270, false)).toBe("s");
  });

  it.each([
    [700, 270, false, "xxl", "xl"],
    [300, 264, false, "xl", "l"],
    [200, 200, false, "l", "m"],
    [114, 270, false, "m", "s"],
    // Below 94 nothing stands under the head: the larger one may take the room.
    [68, 270, false, "m", "s"],
    [520, 264, true, "xl", "l"],
    [300, 200, true, "l", "m"],
  ])(
    "changes the head exactly at %i px (width %i, graph %s): %s, before it %s",
    (height, width, graph, from, below) => {
      expect(step(height, width, graph)).toBe(from);
      expect(step(height - 1, width, graph)).toBe(below);
    },
  );

  it("needs the exact width for the larger heads", () => {
    expect([264, 263].map((width) => step(326, width, false))).toEqual(["xl", "l"]);
    expect([200, 199].map((width) => step(246, width, false))).toEqual(["l", "m"]);
  });

  it("uses the room to the last pixel", () => {
    // Head 64, second block 30.
    const [exact, less] = [94, 93].map((height) =>
      planCards([{ ...RAM_BOX, height }], height, false, Infinity),
    );
    expect(exact).toMatchObject({ step: "s", headOnly: false, cards: [{ second: true }] });
    expect(less).toMatchObject({ step: "m", headOnly: true, cards: [{ second: false }] });
    // Head 68, second block 30, one row of tiles 40; two tiles of 76 with one gap of 6 less.
    expect(tiles({ ...GPU_BOX, width: 146, height: 138 }, false)).toBe(2);
    expect(tiles({ ...GPU_BOX, width: 145, height: 138 }, false)).toBe(1);
    expect(tiles({ ...GPU_BOX, width: 146, height: 137 }, false)).toBe(0);
    expect([146, 145].map(columnsAt)).toEqual([2, 1]);
    // Head 68, legend 21, plot 46.
    expect([135, 134].map(graphAt)).toEqual([67, 0]);
  });

  it("reports cards without room for anything below the head", () => {
    expect(planCards([CPU_BOX], 90, false, Infinity).headOnly).toBe(true);
    expect(planCards([CPU_BOX], 110, false, Infinity).headOnly).toBe(false);
    const low = planCards([{ ...CPU_BOX, height: 90 }], 90, false, Infinity).cards[0];
    expect(low).toMatchObject({ second: false, tiles: 0, others: 0, graphHeight: 0 });
  });

  it("gives the room of a high card to the graph before the extra tiles and the other devices", () => {
    const [gpu] = planCards([{ ...GPU_BOX }], 150, true, Infinity).cards;
    expect(gpu).toMatchObject({ second: true, tiles: 5, columns: 3, rows: 2, others: 0 });
    expect(gpu?.graphHeight).toBeGreaterThan(326 / 3);
    const [high] = planCards([{ ...GPU_BOX, height: 1200 }], 1200, true, Infinity).cards;
    expect(high).toMatchObject({ tiles: 5, others: 2 });
    expect(high?.graphHeight).toBeGreaterThan(600);
  });

  it("draws a graph only in a card that is high enough", () => {
    const { cards } = planCards([{ ...RAM_BOX, height: 110 }, GPU_BOX], 110, true, Infinity);
    expect(cards.map((card) => card.graphHeight > 0)).toEqual([false, true]);
    expect(planCards([GPU_BOX], 326, false, Infinity).cards[0]?.graphHeight).toBe(0);
  });

  it("gives cards of the same height plots of the same height", () => {
    const { cards } = planCards([CPU_BOX, GPU_BOX, RAM_BOX, NETWORK_BOX], 326, true, Infinity);
    expect(new Set(cards.map((card) => card.graphHeight)).size).toBe(1);
    // Blocks that differ by much keep their own heights.
    const high = [GPU_BOX, RAM_BOX].map((box) => ({ ...box, height: 600 }));
    const plans = planCards(high, 600, true, Infinity).cards;
    expect(plans[1]?.graphHeight).toBeGreaterThan(plans[0]?.graphHeight ?? 0);
  });

  it("does so only for cards of the same height, and only when the blocks below differ by 48 px at most", () => {
    const bare = { ...RAM_BOX, tiles: 0 };
    const [tiled, plain] = graphsOf([RAM_BOX, bare]);
    expect(plain).toBe(tiled);
    // One pixel higher is another height.
    expect(graphsOf([{ ...RAM_BOX, height: 327 }, bare])).toEqual([(tiled ?? 0) + 1, (tiled ?? 0) + 40]);
    // The thread strip takes 78 px, the memory bar 30 px.
    const high = [{ ...CPU_BOX, tiles: 0 }, bare].map((box) => ({ ...box, height: 780 }));
    expect(new Set(graphsOf(high)).size).toBe(1);
  });

  it("keeps the tiles beside a card of the same height that has none", () => {
    const { cards } = planCards([RAM_BOX, { ...RAM_BOX, tiles: 0 }], 326, true, Infinity);
    expect(cards.map((card) => card.tiles)).toEqual([2, 0]);
  });

  it("shows the tiles of cards of the same height together or not at all beside a graph", () => {
    // Too narrow for three tiles in a row: the second row does not fit.
    const narrow = { width: 180, height: 246 };
    const { cards } = planCards(
      [
        { ...CPU_BOX, ...narrow },
        { ...RAM_BOX, ...narrow },
        { ...NETWORK_BOX, ...narrow },
      ],
      246,
      true,
      Infinity,
    );
    expect(cards.map((card) => card.tiles)).toEqual([0, 0, 0]);
    // Nothing stands below the plot of the network card: it takes the room.
    expect(cards[2]?.graphHeight).toBeGreaterThan(cards[0]?.graphHeight ?? 0);
  });

  it("keeps the plot below its limit and leaves the rest to the blocks", () => {
    const [free, limited] = [Infinity, 96].map(
      (limit) => planCards([GPU_BOX], 326, true, limit).cards[0]?.graphHeight ?? 0,
    );
    expect(limited).toBeLessThan(free ?? 0);
    expect(limited).toBeGreaterThan(96);
  });

  it("splits high tiles into more rows, but not beside the thread strip", () => {
    const tall = 326;
    expect(planCards([RAM_BOX], tall, false, Infinity).cards[0]).toMatchObject({ columns: 1, rows: 2 });
    expect(planCards([{ ...RAM_BOX, width: 590 }], tall, false, Infinity).cards[0]).toMatchObject({
      columns: 2,
      rows: 1,
    });
    expect(planCards([CPU_BOX], tall, false, Infinity).cards[0]).toMatchObject({ columns: 3, rows: 1 });
    // The rows of the other GPUs take their part first.
    expect(planCards([{ ...GPU_BOX, height: 340 }], 340, false, Infinity).cards[0]).toMatchObject({
      columns: 3,
      rows: 2,
      others: 2,
    });
    // One tile stays one row, however high it gets.
    const single = { ...NETWORK_BOX, tiles: 1, others: 0, height: 800 };
    expect(planCards([single], 800, false, Infinity).cards[0]).toMatchObject({ columns: 1, rows: 1 });
  });

  it("shows one row of tiles in a narrow GPU card without a graph", () => {
    const box = { ...GPU_BOX, width: 192, height: 150 };
    expect(planCards([box], 150, false, Infinity).cards[0]).toMatchObject({ tiles: 2, rows: 1 });
  });

  it("shows no single row of tiles beside a graph, beside the thread strip or without the room for it", () => {
    const narrow = { width: 192, height: 200 };
    expect(tiles({ ...GPU_BOX, ...narrow }, true)).toBe(0);
    expect(tiles({ ...CPU_BOX, ...narrow, height: 150 }, false)).toBe(0);
    expect(tiles({ ...GPU_BOX, ...narrow, height: 130 }, false)).toBe(0);
  });

  it("chooses the head for the narrowest card", () => {
    const boxes = [
      { ...GPU_BOX, width: 590 },
      { ...RAM_BOX, width: 240 },
    ];
    expect(planCards(boxes, 326, false, Infinity).step).toBe("l");
    expect(planCards(boxes.slice(0, 1), 326, false, Infinity).step).toBe("xl");
  });

  it("keeps the tiles of a high card beside a low one that has no room for them", () => {
    const { cards } = planCards([{ ...GPU_BOX, height: 150 }, RAM_BOX], 150, true, Infinity);
    expect(cards.map((card) => card.tiles)).toEqual([0, 2]);
  });

  it("takes a card without any data", () => {
    const empty = { width: 266, height: 326, second: null, tiles: 0, extras: 0, others: 0 };
    expect(planCards([empty], 326, false, Infinity).cards[0]).toMatchObject({ tiles: 0, second: false });
    expect(planCards([], 326, false, Infinity).cards).toEqual([]);
  });
});

describe("planRows", () => {
  const box = { width: 266, height: 150 };

  it("shows as many drives as fit and ends at the bottom of the card", () => {
    const plan = planRows(12, box, "m", false);
    expect(plan).toMatchObject({ shown: 3, columns: 1, zoom: 1 });
    expect(18 + plan.shown * (40 * plan.zoom + plan.gap)).toBeCloseTo(150);
    // The higher title of the large step takes from the room.
    for (const head of ["xl", "xxl"] as const) expect(planRows(12, box, head, false).shown).toBe(2);
  });

  it("uses more columns only when one is not enough", () => {
    const wide = { width: 590, height: 326 };
    expect(planRows(4, wide, "l", false).columns).toBe(1);
    expect(planRows(12, wide, "l", false)).toMatchObject({ shown: 12, columns: 2 });
  });

  it("enlarges few rows, less beside other cards and in a narrow card", () => {
    const wide = { width: 590, height: 326 };
    const zoom = (width: number, alone: boolean): number => planRows(1, { ...wide, width }, "l", alone).zoom;
    expect(zoom(590, true)).toBeGreaterThan(zoom(590, false));
    expect(zoom(590, false)).toBeGreaterThan(zoom(200, false));
    expect(zoom(150, false)).toBe(1);
    // Two columns: each row has half of the width for its name.
    expect(planRows(8, { width: 540, height: 326 }, "l", true)).toMatchObject({
      columns: 2,
      zoom: 540 / 2 / 190,
    });
  });

  it("never needs more room than there is, and fills it unless the gaps get too large", () => {
    for (const width of [266, 590, 900]) {
      for (const height of [100, 150, 326, 700]) {
        for (const drives of [1, 2, 3, 5, 8, 12]) {
          const plan = planRows(drives, { width, height }, "l", false);
          const rows = Math.ceil(plan.shown / plan.columns);
          const used = 18 + rows * (40 * plan.zoom + plan.gap);
          expect(used).toBeLessThanOrEqual(height + 1e-6);
          expect(plan.gap).toBeGreaterThanOrEqual(3 - 1e-6);
          if (plan.gap < 36) expect(used).toBeCloseTo(height);
          else expect(plan.gap).toBe(36);
          expect(plan.columns * 190 * plan.zoom).toBeLessThanOrEqual(Math.max(width, plan.columns * 190));
        }
      }
    }
  });

  it("takes an empty list and a card that is too low", () => {
    expect(planRows(0, box, "m", true).shown).toBe(0);
    expect(planRows(3, { width: 266, height: 30 }, "m", false)).toMatchObject({ shown: 1, zoom: 1 });
  });
});

describe("isSmallDisplay", () => {
  it("is true for the 3.5 inch and the round 2.1 inch only", () => {
    for (const [width, height] of [
      [320, 480],
      [480, 320],
      [480, 480],
    ] as const) {
      expect(isSmallDisplay(width, height), `${width}x${height}`).toBe(true);
    }
    expect(isSmallDisplay(480, 800)).toBe(false);
    expect(isSmallDisplay(960, 320)).toBe(false);
  });
});

describe("cardsWithRoom", () => {
  const layout = ["gpu", "cpu", "network", "ram"];

  it("keeps the first three cards of the order on a low upright page", () => {
    for (const [width, height] of [
      [400, 400],
      [320, 320],
      [240, 320],
    ] as const) {
      expect(cardsWithRoom(layout, width, height), `${width}x${height}`).toEqual(layout.slice(0, 3));
    }
    expect(cardsWithRoom(["ram"], 400, 400)).toEqual(["ram"]);
  });

  it("keeps every card elsewhere", () => {
    for (const [width, height] of [
      [320, 480],
      [480, 320],
      [480, 480],
      [480, 800],
      [720, 720],
    ] as const) {
      expect(cardsWithRoom(layout, width, height), `${width}x${height}`).toEqual(layout);
    }
  });
});

describe("plotLimitOf", () => {
  it("limits the plot to 30 % of the height up to 7 inch", () => {
    expect(plotLimitOf(480, 800, 1.5)).toBeCloseTo(160);
    expect(plotLimitOf(1024, 600, 1.5)).toBeCloseTo(120);
  });

  it("has no limit from a short side of 640 or a long side of 1280 on", () => {
    expect(plotLimitOf(1024, 768, 1.92)).toBe(Infinity);
    expect(plotLimitOf(640, 640, 1.6)).toBe(Infinity);
    expect(plotLimitOf(480, 1280, 1.5)).toBe(Infinity);
  });
});

describe("planCards with four cards", () => {
  it.each([
    [326, [154, 154, 154, 154]],
    [600, [344, 274, 376, 344]],
  ])("gives the graphs in cards of %i px their exact heights", (height, heights) => {
    const boxes = [CPU_BOX, GPU_BOX, RAM_BOX, NETWORK_BOX].map((box) => ({ ...box, height }));
    expect(planCards(boxes, height, true, Infinity).cards.map((card) => card.graphHeight)).toEqual(heights);
  });
});

describe("tiles that are exactly as high as wide", () => {
  it("stay in one row", () => {
    // A 300 px card with an xl head (124) and its bar (30) leaves 146 px, as much as half its 292 px width.
    const box = { ...RAM_BOX, width: 292, height: 300 };
    const [card] = planCards([box], box.height, false, Infinity).cards;
    expect(card).toMatchObject({ columns: 2, rows: 1 });
  });
});
