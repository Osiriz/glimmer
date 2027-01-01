import { describe, expect, it } from "vitest";
import type { EntriesDisplay, Field, ValueDisplay } from "../model";
import { entriesDisplay, numberDisplay, pathOf } from "../testData";
import { plainMatch } from "../pattern";
import { NEW_DRAFT } from "./draft";
import type { CardDraft } from "./draft";
import { previewOf } from "./preview";

const SIZE = { width: 320, height: 480 };
const DATA = { power: 2984, rooms: [{ name: "Cellar" }, { name: "Bath" }] };
const POWER: Field = { label: "Power", path: pathOf("power"), display: numberDisplay("figure") };
const EMPTY: CardDraft = { type: "values", title: "", fields: [] };
const VALUES: CardDraft = { type: "values", title: "Solar", fields: [POWER] };
const FULL: CardDraft = { ...VALUES, fields: Array.from({ length: 8 }, () => POWER) };
const LIST: Field = { label: "Rooms", path: pathOf("rooms"), display: entriesDisplay() };
const ROOMS: CardDraft = { type: "values", title: "", fields: [LIST] };

/**
 * Whether the whole width was refused to the first of four sections.
 * @param width the width of the display
 * @param height its height
 * @returns true when it was
 */
function wideOf(width: number, height: number): boolean | undefined {
  const cards: CardDraft[] = [{ ...VALUES, wide: true }, FULL, FULL, FULL];
  return previewOf({ ...NEW_DRAFT, cards }, DATA, { width, height }, 0, plainMatch)[0]?.refused.wide;
}

describe("previewOf", () => {
  it("has nothing missing in a list that says why it is empty", () => {
    const columns = Array.from({ length: 6 }, (_, index) => ({
      label: `A rather long column name ${index}`,
      path: pathOf("name"),
      display: { kind: "text" as const },
    }));
    const field: Field = { ...LIST, display: entriesDisplay({ columns }) };
    const draft = { ...NEW_DRAFT, cards: [{ ...ROOMS, fields: [field] }] };
    const [card] = previewOf(draft, { rooms: [] }, { width: 320, height: 240 }, 0, plainMatch);
    expect(card?.missing).toEqual([null]);
  });

  it("has nothing to say about empty cards", () => {
    const draft = { ...NEW_DRAFT, cards: [EMPTY, EMPTY] };
    const refused = { columns: false, wide: false, sizes: [] };
    const nothing = { fields: [], missing: [], hidden: 0, refused };
    expect(previewOf(draft, DATA, SIZE, 0, plainMatch)).toEqual([nothing, nothing]);
  });

  it("gives every card its own values, also behind an empty one", () => {
    const cards = previewOf({ ...NEW_DRAFT, cards: [VALUES, EMPTY, ROOMS] }, DATA, SIZE, 0, plainMatch);
    expect(cards.map(({ fields }) => fields.map(({ label }) => label))).toEqual([["Power"], [], ["Rooms"]]);
    expect(cards.every(({ hidden }) => hidden === 0)).toBe(true);
  });

  it("tells which wishes the display has no room for", () => {
    const large: Field = { ...POWER, size: "large" };
    const cards: CardDraft[] = [
      { ...VALUES, wide: true, fields: Array.from({ length: 8 }, () => large) },
      EMPTY,
      VALUES,
      VALUES,
    ];
    const refused = (width: number, height: number) =>
      previewOf({ ...NEW_DRAFT, columns: 2, cards }, DATA, { width, height }, 0, plainMatch).map(
        (each) => each.refused,
      );
    const roomy = refused(1920, 1080);
    expect(roomy.map(({ columns, wide }) => [columns, wide])).toEqual(roomy.map(() => [false, false]));
    expect(roomy[0]?.sizes).toEqual(Array.from({ length: 8 }, () => false));
    const narrow = refused(320, 240);
    expect(narrow[0]?.sizes).toContain(true);
    expect(narrow[2]?.columns).toBe(true);
    expect(narrow[1]).toEqual({ columns: false, wide: false, sizes: [] });
  });

  it("tells the whole width and the small value that have no room", () => {
    expect([wideOf(480, 320), wideOf(1920, 1080)]).toEqual([true, false]);
    const bar: Field = { ...POWER, display: numberDisplay("bar") };
    const sizesOf = (height: number): readonly boolean[] | undefined => {
      const card: CardDraft = { ...VALUES, fields: [{ ...POWER, size: "small" }, bar, bar, bar, bar, bar] };
      const draft = { ...NEW_DRAFT, cards: [card] };
      return previewOf(draft, DATA, { width: 480, height }, 0, plainMatch)[0]?.refused.sizes;
    };
    expect(sizesOf(320)).toEqual([true, false, false, false, false, false]);
    expect(sizesOf(1920)).toEqual([false, false, false, false, false, false]);
  });

  it("does not miss a second column with a single card", () => {
    const [shown] = previewOf({ ...NEW_DRAFT, columns: 2, cards: [VALUES] }, DATA, SIZE, 0, plainMatch);
    expect(shown?.refused.columns).toBe(false);
  });

  it("draws the value of now in a graph", () => {
    const card: CardDraft = { ...VALUES, fields: [{ ...POWER, display: numberDisplay("graph") }] };
    const [shown] = previewOf({ ...NEW_DRAFT, cards: [card] }, DATA, SIZE, 0, plainMatch);
    expect(shown?.fields[0]?.visual).toMatchObject({
      form: "plot",
      line: expect.stringMatching(/^M1000 /),
    });
    expect(shown?.fields[0]?.label).toBe("Power · 1 h");
  });

  it("refuses no number of columns when none was asked for", () => {
    const shown = previewOf({ ...NEW_DRAFT, cards: [VALUES, VALUES] }, DATA, SIZE, 0, plainMatch);
    expect(shown.map(({ refused }) => refused.columns)).toEqual([false, false]);
  });

  it("lists nothing as missing for a list that is empty or has no place at all", () => {
    const missingIn = (card: CardDraft, data: typeof DATA, height: number) =>
      previewOf({ ...NEW_DRAFT, cards: [card] }, data, { width: 160, height }, 0, plainMatch)[0];
    expect(missingIn(ROOMS, { ...DATA, rooms: [] }, 480)).toMatchObject({ missing: [null], hidden: 0 });
    const many = missingIn({ ...ROOMS, fields: Array.from({ length: 8 }, () => LIST) }, DATA, 80);
    expect(many?.missing.at(-1)).toBeNull();
    expect(many?.hidden).toBeGreaterThan(0);
  });

  it("counts what has no place on a small display", () => {
    const card: CardDraft = { ...VALUES, fields: Array.from({ length: 8 }, () => POWER) };
    const draft = { ...NEW_DRAFT, cards: [card, card, card, card] };
    const hidden = (width: number, height: number): number =>
      previewOf(draft, DATA, { width, height }, 0, plainMatch).reduce((sum, each) => sum + each.hidden, 0);
    expect(hidden(160, 80)).toBeGreaterThan(0);
    expect(hidden(160, 80)).toBeGreaterThan(hidden(1920, 1080));
  });

  it("tells the entries and the attributes a list has no place for", () => {
    const rooms = Array.from({ length: 30 }, (_value, index) => ({ name: `Room ${index}`, a: 12345678901 }));
    const shown = (show: EntriesDisplay["show"], height: number, count = rooms.length, isNumber = false) => {
      const display: ValueDisplay = isNumber ? numberDisplay("figure") : { kind: "text" };
      const list = entriesDisplay({
        show,
        columns: ["A", "B", "C", "D"].map((label) => ({ label, path: pathOf("a"), display })),
      });
      const card: CardDraft = { ...ROOMS, fields: [POWER, { ...LIST, display: list }] };
      const size = { width: 320, height };
      return previewOf(
        { ...NEW_DRAFT, cards: [card] },
        { power: 1, rooms: rooms.slice(0, count) },
        size,
        0,
        plainMatch,
      )[0];
    };
    const table = shown("table", 480);
    expect(table?.missing[0]).toBeNull();
    expect(table?.missing[1]?.entries).toBeGreaterThan(0);
    expect(table?.missing[1]?.columns).toEqual(["C", "D"]);
    expect(table?.hidden).toBe((table?.missing[1]?.entries ?? 0) + 2);
    expect(shown("table", 480, 1)?.missing[1]).toEqual({ entries: 0, columns: ["C", "D"] });
    expect(shown("tiles", 480)?.missing[1]?.columns).toEqual([]);
    // Columns side by side only ever show one attribute, which is said elsewhere.
    expect(shown("chart", 480, 1, true)?.missing[1]).toBeNull();
    expect(shown("chart", 480, 1)?.missing[1]).toBeNull();
    expect(shown("tiles", 170)?.missing[1]?.columns.length).toBeGreaterThan(0);
    expect(previewOf({ ...NEW_DRAFT, cards: [ROOMS] }, DATA, SIZE, 0, plainMatch)[0]?.missing).toEqual([
      null,
    ]);
  });

  it("counts what is missing for each list of a card on its own", () => {
    const many = Array.from({ length: 30 }, (_value, index) => ({ name: `Shelf ${index}` }));
    const card: CardDraft = { ...ROOMS, fields: [LIST, { ...LIST, path: pathOf("shelves") }] };
    const [shown] = previewOf(
      { ...NEW_DRAFT, cards: [card] },
      { ...DATA, shelves: many },
      SIZE,
      0,
      plainMatch,
    );
    expect(shown?.missing[0]).toBeNull();
    expect(shown?.missing[1]?.entries).toBeGreaterThan(0);
    expect(shown?.hidden).toBe(shown?.missing[1]?.entries);
  });
});
