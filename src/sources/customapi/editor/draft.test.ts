import { describe, expect, it } from "vitest";
import { CUSTOMAPI_MAX_CARDS, CUSTOMAPI_MAX_FIELDS, CUSTOMAPI_MAX_STEPS } from "../constants";
import type { Field } from "../model";
import { entriesDisplay, numberDisplay, pathOf } from "../testData";
import {
  addCard,
  changeCard,
  columnKey,
  draftPatterns,
  changeFields,
  duplicateField,
  fieldKey,
  hasRoomForCard,
  moved,
  NEW_DRAFT,
  removeCard,
  setupOf,
  toggleField,
  usedRows,
} from "./draft";
import type { Draft } from "./draft";

const field = (...keys: string[]): Field => ({
  label: keys.join(" "),
  path: pathOf(...keys),
  display: { kind: "text" },
});
const names = (length: number): string[] => Array.from({ length }, (_, index) => `v${index}`);
const ROOMS: Field = { label: "Rooms", path: pathOf("rooms"), display: entriesDisplay() };

/**
 * Put a field on the first card.
 * @param draft the draft
 * @param added the field
 * @returns the new draft
 */
function withField(draft: Draft, added: Field): Draft {
  const result = toggleField(draft, 0, added, null);
  if ("problem" in result) throw new Error(result.problem);
  return result.draft;
}

/**
 * A draft with as many cards as there can be.
 * @returns the draft
 */
function fullDraft(): Draft {
  return Array.from({ length: CUSTOMAPI_MAX_CARDS }).reduce<Draft>((draft) => addCard(draft), NEW_DRAFT);
}

describe("the cards of a draft", () => {
  it("are added up to the most there can be", () => {
    const full = fullDraft();
    expect(full.cards).toHaveLength(CUSTOMAPI_MAX_CARDS);
    expect(hasRoomForCard(NEW_DRAFT)).toBe(true);
    expect(hasRoomForCard(full)).toBe(false);
    expect(addCard(full)).toBe(full);
  });

  it("are removed, but an empty one always stays", () => {
    const two = changeCard(addCard(NEW_DRAFT), 1, (card) => ({ ...card, title: "Second" }));
    expect(removeCard(two, 0).cards.map(({ title }) => title)).toEqual(["Second"]);
    expect(removeCard(NEW_DRAFT, 0)).toEqual(NEW_DRAFT);
  });

  it("change one at a time", () => {
    const changed = changeCard(addCard(NEW_DRAFT), 1, (card) => ({ ...card, title: "Second" }));
    expect(changed.cards.map(({ title }) => title)).toEqual(["", "Second"]);
  });
});

describe("the fields of a card", () => {
  it("go on it with one click and off it with the next", () => {
    const on = withField(NEW_DRAFT, field("power"));
    expect(on.cards).toEqual([{ type: "values", title: "", fields: [field("power")] }]);
    expect(withField(on, { ...field("power"), label: "Renamed" })).toEqual(NEW_DRAFT);
  });

  it("are refused on a full card and when they are too deep", () => {
    const full = names(CUSTOMAPI_MAX_FIELDS).reduce(
      (draft, name) => withField(draft, field(name)),
      NEW_DRAFT,
    );
    expect(toggleField(full, 0, field("power"), null)).toEqual({ problem: "full" });
    // One of a full card can still be taken off.
    expect(withField(full, field("v0")).cards[0]).toMatchObject({
      fields: { length: CUSTOMAPI_MAX_FIELDS - 1 },
    });
    expect(withField(NEW_DRAFT, field(...names(CUSTOMAPI_MAX_STEPS))).cards).toHaveLength(1);
    expect(toggleField(NEW_DRAFT, 0, field(...names(CUSTOMAPI_MAX_STEPS + 1)), null)).toEqual({
      problem: "deep",
    });
  });

  it("are taken off also when the card names the entry in another way", () => {
    const data = { rooms: [{ name: "Cellar" }, { name: "Bath" }] };
    const step = { step: "match", key: "name", value: "Bath" } as const;
    const byPlace = { ...field("rooms"), path: [...pathOf("rooms"), { step: "index", index: 1 } as const] };
    const draft = withField(NEW_DRAFT, byPlace);
    const row = { ...byPlace, path: [...pathOf("rooms"), step] };
    expect(toggleField(draft, 0, row, data)).toEqual({ draft: NEW_DRAFT });
    expect([...usedRows(draft.cards[0], data)]).toEqual([JSON.stringify(row.path)]);
  });

  it("are marked in the sample, nothing without a card", () => {
    const { cards } = withField(NEW_DRAFT, ROOMS);
    expect([...usedRows(cards[0], null)]).toEqual([JSON.stringify(ROOMS.path)]);
    expect([...usedRows(undefined, null)]).toEqual([]);
    expect(toggleField(NEW_DRAFT, 9, ROOMS, null)).toEqual({ draft: NEW_DRAFT });
  });

  it("can be there twice, are taken off together, and need room", () => {
    const one = withField(withField(NEW_DRAFT, ROOMS), field("power"));
    const two = duplicateField(one, 0, 0);
    expect(two?.draft.cards[0]?.fields).toEqual([ROOMS, ROOMS, field("power")]);
    expect(two?.place).toBe(1);
    // Behind the last view, whichever was copied: the views are told apart by their order.
    const large = changeFields(two?.draft ?? NEW_DRAFT, 0, (all) =>
      all.map((each, at) => (at === 1 ? { ...each, label: "Second" } : each)),
    );
    const three = duplicateField(large, 0, 0);
    expect(three?.draft.cards[0]?.fields.map(({ label }) => label)).toEqual([
      "Rooms",
      "Second",
      "Rooms",
      "power",
    ]);
    expect(three?.place).toBe(2);
    expect(withField(two?.draft ?? NEW_DRAFT, ROOMS).cards[0]?.fields).toEqual([field("power")]);
    const full = names(CUSTOMAPI_MAX_FIELDS).reduce(
      (draft, name) => withField(draft, field(name)),
      NEW_DRAFT,
    );
    expect(duplicateField(full, 0, 0)).toBeNull();
    expect(duplicateField(NEW_DRAFT, 9, 0)).toBeNull();
  });
});

describe("moved", () => {
  it.each([
    [0, 2, ["b", "c", "a"]],
    [2, 0, ["c", "a", "b"]],
    [0, 1, ["b", "a", "c"]],
  ])("moves an entry from %i to %i", (from, to, expected) => {
    expect(moved(["a", "b", "c"], from, to)).toEqual(expected);
  });

  it("leaves the list alone when there is no such place", () => {
    const entries = ["a", "b"];
    for (const [from, to] of [
      [0, 0],
      [0, 2],
      [2, 0],
      [-1, 0],
      [0, -1],
    ] as const)
      expect(moved(entries, from, to)).toBe(entries);
  });
});

describe("setupOf", () => {
  it("leaves out the empty cards", () => {
    const { cards } = withField(NEW_DRAFT, field("power"));
    const rooms = withField(NEW_DRAFT, ROOMS).cards;
    expect(
      setupOf({ ...NEW_DRAFT, title: "Solar", cards: [...cards, ...NEW_DRAFT.cards, ...rooms] }),
    ).toEqual({
      setup: {
        title: "Solar",
        intervalS: 30,
        cards: [...cards, ...rooms],
      },
    });
  });

  it("needs a value and has to be small enough to be saved", () => {
    expect(setupOf(NEW_DRAFT)).toEqual({ problem: "empty" });
    const long = Array.from({ length: CUSTOMAPI_MAX_STEPS }, () => "k".repeat(200));
    const fields = Array.from({ length: CUSTOMAPI_MAX_FIELDS }, (_, index) => field(`${index}`, ...long));
    const cards = Array.from({ length: CUSTOMAPI_MAX_CARDS }, () => ({
      type: "values" as const,
      title: "",
      fields,
    }));
    expect(setupOf({ ...NEW_DRAFT, cards })).toEqual({ problem: "tooLarge" });
  });
});

describe("the keys", () => {
  it("tell the same list on a card apart, and the columns of each", () => {
    const list: Field = { label: "", path: pathOf("a"), display: entriesDisplay() };
    const fields = [list, { ...list, path: pathOf("b") }, list, list];
    const keys = fields.map((_field, index) => fieldKey(fields, index));
    expect(new Set(keys).size).toBe(4);
    expect(keys[0]).toBe(JSON.stringify(pathOf("a")));
    const column = { label: "", path: pathOf("c"), display: { kind: "text" } } as const;
    expect(columnKey("x", column)).toBe(`x ${JSON.stringify(column.path)}`);
  });
});

const text = (pattern?: string) => ({
  kind: "text" as const,
  pattern,
});

it("knows every expression once", () => {
  const column = { label: "", path: [], display: { kind: "status" as const, good: "", pattern: "c" } };
  const list = entriesDisplay({ name: { path: [], display: text("n") }, columns: [column, column] });
  const fields = [text("a"), text(), numberDisplay("bar"), list].map((display) => ({
    label: "",
    path: [],
    display,
  }));
  expect(draftPatterns({ ...NEW_DRAFT, cards: [{ type: "values", title: "", fields }] })).toEqual([
    "a",
    "n",
    "c",
  ]);
});
