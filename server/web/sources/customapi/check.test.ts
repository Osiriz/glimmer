import { describe, expect, it } from "vitest";
import { ownCard } from "../../../../src/sources/customapi/testData";
import { cardLook, savedCard, afterExists } from "./check";

const { setup } = ownCard("main");

it("saves what the editor hands over, with the address only when one was typed", () => {
  expect(savedCard("main", true, setup, "text")).toEqual({
    action: "save",
    id: "main",
    isNew: true,
    setup,
    connection: "text",
  });
  expect(savedCard("main", false, setup, null)).toMatchObject({ isNew: false, connection: null });
});

it("sends the colours of the form only: the editor saves the rest", () => {
  const look = { hue: 11, hue2: 12, theme: "light", useAppColors: false, roundSection: 1 } as const;
  expect(cardLook("main", { ...ownCard("00000001"), ...look })).toEqual({
    action: "look",
    id: "main",
    ...look,
  });
});

describe("afterExists", () => {
  const cards = [ownCard("other", "Heating"), ownCard("main", "Solar")];

  it("updates the card when the answer to its own save was lost", () => {
    expect(afterExists(cards, "main", "Solar", "typed")).toBe("update");
  });

  it("takes another id when another page was first, but only with an address of its own", () => {
    expect(afterExists(cards, "main", "Roof", "typed")).toBe("newId");
    expect(afterExists(cards, "main", "Roof", null)).toBeNull();
  });

  it("has no way without the card", () => {
    expect(afterExists([], "main", "Solar", "typed")).toBeNull();
  });
});
