import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DOT_COLORS } from "../constants";
import type { CustomapiCard } from "../model";
import type { CardData } from "../model";

// Only what is special about this card; what every card has to keep is in sourcekit/card/markup.test.ts.
const read = (file: string): string => readFileSync(new URL(file, import.meta.url), "utf8");
const markup = read("./index.html");
const script = read("./card.ts");
const styles = read("./card.css");
/** Where the sizes and the parts are: board.ts and what belongs to it. */
const board = ["../board.ts", "../boardCard.ts", "../boardLists.ts", "../boardChart.ts", "../boardPlan.ts"]
  .map(read)
  .join("\n");

/** The parts board.ts can place, without those that are drawn by a function of their own. */
const BLOCKS = [
  ...new Set([...board.matchAll(/type: ((?:"\w+"(?: \| )?)+)/g)].map((match) => match[1] ?? "")),
]
  .flatMap((types) => types.split(" | "))
  .map((type) => type.replaceAll('"', ""));

/**
 * A size of board.ts.
 * @param name the name of the constant
 * @returns its value
 */
function sizeOf(name: string): number {
  const value = new RegExp(`const ${name} = (\\d+)`).exec(board)?.[1];
  if (value === undefined) throw new Error(`board.ts has no ${name}`);
  return Number(value);
}

/**
 * The declarations of a rule of card.css.
 * @param selector the whole selector
 * @returns the text between its braces
 */
function ruleOf(selector: string): string {
  const start = styles.indexOf(`\n${selector} {`);
  if (start === -1) throw new Error(`card.css has no rule ${selector}`);
  return styles.slice(start, styles.indexOf("}", start));
}

describe("the Custom API template page", () => {
  it("has a template for every part board.ts can place and for all the page script copies", () => {
    const copied = [...script.matchAll(/copyOf\("([\w-]+)"\)/g)].map((match) => match[1] ?? "");
    expect(BLOCKS).toEqual(
      expect.arrayContaining([
        "figure",
        "line",
        "bar",
        "rings",
        "plot",
        "history",
        "states",
        "prose",
        "tiles",
        "heading",
        "table",
        "boxes",
        "chart",
      ]),
    );
    for (const id of [...BLOCKS, ...copied]) expect(markup, id).toContain(`<template id="${id}">`);
  });

  it("has every part of a template the page script fills in", () => {
    const wanted = [...script.matchAll(/part\(\w+, "\.([\w-]+)"\)/g)].map((match) => match[1] ?? "");
    expect(wanted.length).toBeGreaterThan(10);
    for (const name of wanted) expect(markup, name).toMatch(new RegExp(`class="(?:[\\w-]+ )*${name}[" ]`));
  });

  it.each(DOT_COLORS)("draws %s dots and cells, also in the editor", (color) => {
    expect(styles).toMatch(new RegExp(`\\.dot[^{]*\\[data-tone="${color}"\\]`));
    expect(styles).toMatch(new RegExp(`\\.slot[^{]*\\[data-mark="${color}"\\]`));
    expect(read("../editor/editor.css")).toMatch(new RegExp(`\\.capi-dot[^{]*\\[data-tone="${color}"\\]`));
  });

  it("uses every variable the page script sets", () => {
    const set = [...script.matchAll(/setProperty\("(--[\w-]+)"/g)].map((match) => match[1] ?? "");
    expect(set.length).toBeGreaterThan(8);
    for (const name of set) expect(styles).toContain(`var(${name}`);
  });

  // If they drift apart, values are cut on the display while the editor says that everything fits.
  it.each([
    [".grid", "gap", ["CARD_GAP"]],
    [".panel-head", "height", ["TITLE_HEIGHT"]],
    [".panel-head", "margin-bottom", ["SECTION_GAP"]],
    [".panel-columns", "column-gap", ["COLUMN_GAP"]],
    [".section", "gap", ["BLOCK_GAP"]],
    [".line", "height", ["LINE_HEIGHT"]],
    [".bar", "height", ["BAR_HEIGHT"]],
    [".states", "height", ["STATES_HEIGHT"]],
    [".ring-drawing", "max-width", ["RING_MAX_WIDTH"]],
    [".prose .label", "line-height", ["PROSE_LABEL"]],
    [".prose-text", "line-height", ["PROSE_LINE"]],
    [".tiles", "gap", ["TILE_GAP"]],
    [".heading", "line-height", ["LINE_HEIGHT"]],
    [".table", "column-gap", ["COLUMN_GAP"]],
    [".table-part", "row-gap", ["ROW_GAP"]],
    [".table-head", "height", ["TABLE_HEAD"]],
    [".chart .axis", "margin-bottom", ["CHART_LINE"]],
    [".cells", "column-gap", ["CELL_GAP"]],
    [".boxes", "gap", ["TILE_GAP"]],
    [".box-name", "line-height", ["BOX_NAME"]],
    [".box-line", "height", ["BOX_LINE"]],
  ])("has the %s %s that board.ts counts with", (selector, property, names) => {
    const sizes = names.map((name) => `${sizeOf(name)}px`).join(" ");
    expect(ruleOf(selector)).toContain(`\n  ${property}: ${sizes};`);
  });

  it("takes the height of a large value from the plan", () => {
    expect(ruleOf(".figure-value")).toContain("line-height: var(--line);");
    expect(script).toContain('setProperty("--line", `${block.height}px`)');
  });

  it("has the padding that board.ts counts with, the border included", () => {
    const [, y, x] = /padding: (\d+)px (\d+)px;/.exec(ruleOf(".panel")) ?? [];
    expect([2 * Number(x) + 2, 2 * Number(y) + 2]).toEqual([sizeOf("CARD_PAD_X"), sizeOf("CARD_PAD_Y")]);
    const [, tile] = /padding: 0 (\d+)px;/.exec(ruleOf(".tile")) ?? [];
    expect(2 * Number(tile) + 2).toBe(sizeOf("TILE_PAD_X"));
  });

  it("keeps the name under a single value on round within its card", () => {
    expect(styles).toMatch(/\.round-board \.figure\[data-alone\] \.label \{\s*max-width: 100%;/);
  });

  it("has the round section and uses the round framework", () => {
    expect(markup).toContain('id="round" class="round"');
    expect(markup).toContain('id="round-board"');
    expect(markup).toContain('id="round-stale"');
    expect(styles).toContain("/* include: round.css */");
    expect(script).toContain("setRoundMessage(false)");
    expect(script).toContain("setRoundMessage(true)");
    // After a resize between square and round the page is drawn again.
    expect(script).toMatch(/resize[\s\S]{0,400}draw\(current, currentSection\)/);
  });
});

describe("the heights with a bar", () => {
  const smallBar = Number(/height: (\d+)px/.exec(ruleOf(":is(.row, .box) .bar"))?.[1]);

  it("are what board.ts counts with for a row and a box", () => {
    const [, top, bottom] = /margin: (\d+)px 0 (\d+)px;/.exec(ruleOf(".box .bar")) ?? [];
    expect(Number(top) + smallBar + Number(bottom)).toBe(sizeOf("BOX_BAR"));
    const [, gap] = /gap: (\d+)px;/.exec(ruleOf(".row")) ?? [];
    expect(sizeOf("ROW_HEIGHT") + Number(gap) + smallBar).toBe(sizeOf("ROW_BAR_HEIGHT"));
  });
});

/** What the page script touches of an element: ids, classes, texts, styles and attributes. */
class FakeElement {
  id = "";
  className = "";
  textContent = "";
  hidden = false;
  currentCSSZoom = 1;
  readonly dataset: Record<string, string> = {};
  readonly attributes = new Map<string, string>();
  children: (FakeElement | string)[] = [];
  readonly style: { [name: string]: string | ((name: string, value: string) => void) };
  private readonly parts = new Map<string, FakeElement>();
  private templateChild: FakeElement | null = null;

  constructor() {
    const style: { [name: string]: string | ((name: string, value: string) => void) } = {
      setProperty: (name, value) => {
        style[name] = value;
      },
    };
    this.style = style;
  }

  /** The template content, only asked for when a copy is made.
   *
   * @returns The template content with its first element child.
   */
  get content(): { firstElementChild: FakeElement } {
    this.templateChild ??= new FakeElement();
    return { firstElementChild: this.templateChild };
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  toggleAttribute(name: string, force?: boolean): boolean {
    const on = force ?? !this.attributes.has(name);
    if (on) this.attributes.set(name, "");
    else this.attributes.delete(name);
    return on;
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }

  append(...nodes: (FakeElement | string)[]): void {
    this.children.push(...nodes);
  }

  replaceChildren(...nodes: (FakeElement | string)[]): void {
    this.children = [...nodes];
  }

  remove(): void {
    // The place of a part is not looked at again afterwards.
  }

  /** The parts of a copy: made when they are first asked for, one per class.
   *
   * @param selector The class selector of the part.
   * @returns The part for the selector.
   */
  querySelector(selector: string): FakeElement {
    let part = this.parts.get(selector);
    if (!part) {
      part = new FakeElement();
      part.className = selector.replace(/^\./, "");
      this.parts.set(selector, part);
    }
    return part;
  }

  cloneNode(_deep: boolean): FakeElement {
    return new FakeElement();
  }
}

type FigureField = {
  label: string;
  reading: Extract<CardData["fields"][number]["reading"], { kind: "figure" }>;
};

/** Makes a figure field.
 *
 * @param label The label of the field.
 * @param text The text of the reading.
 * @param unit The unit of the reading.
 * @returns A field with a figure reading at level "normal".
 */
const figureField = (label: string, text: string, unit: string): FigureField => ({
  label,
  reading: { kind: "figure", text, unit, level: "normal" },
});

/** Makes a data card with two panels.
 *
 * @param roundSection The section index of the card.
 * @param stale Whether the card is marked stale.
 * @returns A CustomapiCard for the test.
 */
const ownCard = (roundSection: number, stale = false): CustomapiCard => ({
  style: { hue: 210, hue2: 40, theme: "dark" },
  roundSection,
  body: {
    kind: "data",
    title: "Home",
    stale,
    cards: [
      { title: "Solar", fields: [figureField("Power", "42", "W")] },
      { title: "Rooms", fields: [figureField("Heat", "21", "°C")] },
    ],
  },
});

describe("the page on a round display", () => {
  const page = new Map<string, FakeElement>();
  const root = new FakeElement();
  const listeners: Array<() => void> = [];
  const rendered = vi.fn();
  let onCard: ((card: CustomapiCard) => void) | null = null;
  let onRound: ((round: boolean) => void) | null = null;

  /** Looks up an element of the page.
   *
   * @param id The id of the element.
   * @returns The element registered under the id.
   */
  const element = (id: string): FakeElement => {
    const found = page.get(id);
    if (!found) throw new Error(`#${id} is missing`);
    return found;
  };

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetModules();
    page.clear();
    root.attributes.clear();
    listeners.length = 0;
    rendered.mockReset();
    onCard = null;
    onRound = null;
    vi.stubGlobal("HTMLElement", FakeElement);
    vi.stubGlobal("getComputedStyle", () => ({
      width: "100px",
      height: "20px",
      rowGap: "0px",
      paddingTop: "0px",
      lineHeight: "20px",
      marginTop: "0px",
    }));
    vi.stubGlobal("requestAnimationFrame", (fn: () => void) => setTimeout(fn, 16));
    vi.stubGlobal("document", {
      documentElement: root,
      getElementById: (id: string): FakeElement => {
        let found = page.get(id);
        if (!found) {
          found = new FakeElement();
          found.id = id;
          page.set(id, found);
        }
        return found;
      },
      createElement: (): FakeElement => new FakeElement(),
    });
    vi.stubGlobal("window", {
      innerWidth: 480,
      innerHeight: 480,
      addEventListener: (_type: string, listener: () => void): void => {
        listeners.push(listener);
      },
      dispatchEvent: (): boolean => {
        [...listeners].forEach((listener) => listener());
        return true;
      },
      templateBridge: {
        rendered,
        onCard: (callback: (card: CustomapiCard) => void): void => {
          onCard = callback;
        },
        onRound: (callback: (round: boolean) => void): void => {
          onRound = callback;
        },
      },
    });
    await import("./card");
    if (!onCard || !onRound) throw new Error("the page did not wire the template bridge");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const messageCard: CustomapiCard = {
    style: { hue: 210, hue2: 40, theme: "dark" },
    roundSection: 0,
    body: { kind: "message", reason: "unauthorized", title: "Key rejected", detail: "Check the key." },
  };

  /** The title of the panel on the round board.
   *
   * @returns The text content of the round panel title.
   */
  const roundPanelTitle = (): string => {
    const grid = element("round-board").children[0];
    if (!(grid instanceof FakeElement)) throw new Error("the round board has no grid");
    const panel = grid.children[0];
    if (!(panel instanceof FakeElement)) throw new Error("the round grid has no panel");
    return panel.querySelector(".panel-title").textContent;
  };

  /** The titles of the panels of the square board, in their order.
   *
   * @returns The panel title texts of the square board.
   */
  const squarePanelTitles = (): string[] => {
    const grid = element("board").children[0];
    if (!(grid instanceof FakeElement)) throw new Error("the board has no grid");
    return grid.children.flatMap((child) =>
      child instanceof FakeElement ? [child.querySelector(".panel-title").textContent] : [],
    );
  };

  it("draws only the chosen section into the round board", () => {
    onRound!(true);
    onCard!(ownCard(0));
    expect(roundPanelTitle()).toBe("Solar");
    onCard!(ownCard(1));
    expect(roundPanelTitle()).toBe("Rooms");
    // The round path never touches the square board.
    expect(page.get("board")).toBeUndefined();
  });

  it("takes the last section when the index points past them", () => {
    onRound!(true);
    onCard!(ownCard(99));
    expect(roundPanelTitle()).toBe("Rooms");
  });

  it("shows STALE only while the data is stale", () => {
    onRound!(true);
    onCard!(ownCard(0, true));
    expect(element("round-stale").hidden).toBe(false);
    onCard!(ownCard(0, false));
    expect(element("round-stale").hidden).toBe(true);
  });

  it("shows the message, then the values again", () => {
    onRound!(true);
    onCard!(messageCard);
    expect(root.hasAttribute("data-message")).toBe(true);
    const message = element("message");
    expect([message.hidden, message.dataset["reason"]]).toEqual([false, "unauthorized"]);
    expect(element("message-dots").hidden).toBe(true);
    expect(element("data").hidden).toBe(true);
    onCard!(ownCard(0));
    expect(root.hasAttribute("data-message")).toBe(false);
    expect(roundPanelTitle()).toBe("Solar");
  });

  it("switches between round and square and draws both completely", () => {
    onRound!(true);
    onCard!(ownCard(0));
    expect(roundPanelTitle()).toBe("Solar");
    onRound!(false);
    expect(root.hasAttribute("data-round")).toBe(false);
    expect(squarePanelTitles()).toEqual(["Solar", "Rooms"]);
    expect([element("message").hidden, element("data").hidden, element("round-stale").hidden]).toEqual([
      true,
      false,
      true,
    ]);
    onRound!(true);
    expect(root.hasAttribute("data-round")).toBe(true);
    expect(roundPanelTitle()).toBe("Solar");
  });
});
