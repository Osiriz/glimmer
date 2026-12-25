import { describe, expect, it } from "vitest";
import type { Field } from "../model";
import { numberDisplay, pathOf } from "../testData";
import { NEW_DRAFT } from "./draft";
import type { CardDraft } from "./draft";
import { previewOf } from "./preview";

const SIZE = { width: 320, height: 480 };
const DATA = { power: 2984, rooms: [{ name: "Cellar" }, { name: "Bath" }] };
const POWER: Field = { label: "Power", path: pathOf("power"), display: numberDisplay("figure") };
const EMPTY: CardDraft = { type: "values", title: "", fields: [] };
const VALUES: CardDraft = { type: "values", title: "Solar", fields: [POWER] };
const ROOMS: CardDraft = {
  type: "list",
  title: "Rooms",
  path: pathOf("rooms"),
  name: pathOf("name"),
  value: null,
};

describe("previewOf", () => {
  it("has nothing to say about empty cards", () => {
    const draft = { ...NEW_DRAFT, cards: [EMPTY, EMPTY] };
    expect(previewOf(draft, DATA, SIZE, 0)).toEqual([
      { fields: [], hidden: 0 },
      { fields: [], hidden: 0 },
    ]);
  });

  it("gives every card its own values, also behind an empty one", () => {
    const cards = previewOf({ ...NEW_DRAFT, cards: [VALUES, EMPTY, ROOMS] }, DATA, SIZE, 0);
    expect(cards.map(({ fields }) => fields.map(({ label }) => label))).toEqual([
      ["Power"],
      [],
      ["Cellar", "Bath"],
    ]);
    expect(cards.every(({ hidden }) => hidden === 0)).toBe(true);
  });

  it("draws the value of now in a graph", () => {
    const card: CardDraft = { ...VALUES, fields: [{ ...POWER, display: numberDisplay("graph") }] };
    const [shown] = previewOf({ ...NEW_DRAFT, cards: [card] }, DATA, SIZE, 0);
    expect(shown?.fields[0]?.graph?.line).toMatch(/^M1000 /);
    expect(shown?.fields[0]?.label).toBe("Power · 1 h");
  });

  it("counts what has no place on a small display", () => {
    const card: CardDraft = { ...VALUES, fields: Array.from({ length: 8 }, () => POWER) };
    const draft = { ...NEW_DRAFT, cards: [card, card, card, card] };
    const hidden = (width: number, height: number): number =>
      previewOf(draft, DATA, { width, height }, 0).reduce((sum, each) => sum + each.hidden, 0);
    expect(hidden(160, 80)).toBeGreaterThan(0);
    expect(hidden(160, 80)).toBeGreaterThan(hidden(1920, 1080));
  });
});
