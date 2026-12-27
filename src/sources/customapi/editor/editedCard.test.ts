import { describe, expect, it } from "vitest";
import type { OwnCard } from "../ownCards";
import { ownCard } from "../testData";
import { editedCard } from "./editedCard";

describe("editedCard", () => {
  it("answers for a saved card", () => {
    const cards = [ownCard("main", "Solar"), ownCard("00000001", "Roof")];
    const card = editedCard(
      () => "main",
      () => cards,
      () => ["main"],
    );
    expect(card.draftKey()).toBe("main");
    expect(card.saved()).toBe(cards[0]?.setup);
    expect(card.otherNames()).toEqual(["Roof"]);
    expect(card.hasConnection()).toBe(true);
  });

  it("reads the id and the cards anew: a new card is saved, or gets another id, while the editor is open", () => {
    let id = "00000001";
    let cards: OwnCard[] = [ownCard("main", "Solar")];
    let stored: string[] = [];
    const card = editedCard(
      () => id,
      () => cards,
      () => stored,
    );
    expect(card.draftKey()).toBe("new");
    expect(card.saved()).toBeNull();
    expect(card.otherNames()).toEqual(["Solar"]);
    expect(card.hasConnection()).toBe(false);
    id = "00000002";
    cards = [...cards, ownCard(id, "Roof")];
    stored = [id];
    expect(card.draftKey()).toBe("00000002");
    expect(card.saved()).toBe(cards[1]?.setup);
    expect(card.otherNames()).toEqual(["Solar"]);
    expect(card.hasConnection()).toBe(true);
  });
});
