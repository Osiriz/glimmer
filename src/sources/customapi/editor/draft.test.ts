import { describe, expect, it } from "vitest";
import { CUSTOMAPI_MAX_CARDS, CUSTOMAPI_MAX_FIELDS, CUSTOMAPI_MAX_STEPS } from "../model";
import type { Field, ListSetup } from "../model";
import { pathOf } from "../testData";
import {
  addCard,
  addList,
  changeCard,
  changeFields,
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
const ROOMS: ListSetup = {
  type: "list",
  title: "Rooms",
  path: pathOf("rooms"),
  name: pathOf("name"),
  value: null,
};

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

  it("take a list where the open card is empty, and keep a name the user typed", () => {
    expect(addList(NEW_DRAFT, 0, ROOMS)).toEqual({ draft: { ...NEW_DRAFT, cards: [ROOMS] }, index: 0 });
    const named = changeCard(NEW_DRAFT, 0, (card) => ({ ...card, title: "Climate" }));
    expect(addList(named, 0, ROOMS)?.draft.cards).toEqual([{ ...ROOMS, title: "Climate" }]);
  });

  it("take a list on a new card when the open one is in use, and not when there is no room", () => {
    const used = withField(NEW_DRAFT, field("power"));
    expect(addList(used, 0, ROOMS)).toEqual({
      draft: { ...used, cards: [...used.cards, ROOMS] },
      index: 1,
    });
    expect(addList(withField(fullDraft(), field("power")), 0, ROOMS)).toBeNull();
  });
});

describe("the fields of a card", () => {
  it("go on it with one click and off it with the next", () => {
    const on = withField(NEW_DRAFT, field("power"));
    expect(on.cards).toEqual([{ type: "values", title: "", fields: [field("power")] }]);
    expect(withField(on, { ...field("power"), label: "Renamed" })).toEqual(NEW_DRAFT);
  });

  it("are refused on a card with a list, on a full one and when they are too deep", () => {
    const list = { ...NEW_DRAFT, cards: [ROOMS] };
    expect(toggleField(list, 0, field("power"), null)).toEqual({ problem: "list" });
    expect(toggleField(NEW_DRAFT, 9, field("power"), null)).toEqual({ problem: "list" });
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

  it("are marked in the sample: the list of a card with a list, nothing without a card", () => {
    expect([...usedRows(ROOMS, null)]).toEqual([JSON.stringify(pathOf("rooms"))]);
    expect([...usedRows(undefined, null)]).toEqual([]);
  });

  it("do not exist on a card with a list", () => {
    const list = { ...NEW_DRAFT, cards: [ROOMS] };
    expect(changeFields(list, 0, () => [field("power")])).toEqual(list);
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
    const draft = addCard(withField(NEW_DRAFT, field("power")));
    expect(setupOf({ ...draft, cards: [...draft.cards, ROOMS] })).toEqual({
      setup: {
        title: "Custom API",
        intervalS: 30,
        cards: [{ type: "values", title: "", fields: [field("power")] }, ROOMS],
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
