import { describe, expect, it } from "vitest";
import { CardOutput } from "./cardOutput";

describe("CardOutput", () => {
  it("hands on only the cards that differ from the one before", () => {
    const cards: { value: number }[] = [];
    const output = new CardOutput<{ value: number }>((card) => cards.push(card));
    expect(output.empty).toBe(true);
    output.publish({ value: 1 });
    output.publish({ value: 1 });
    expect(output.empty).toBe(false);
    output.publish({ value: 2 });
    output.publish({ value: 1 });
    expect(cards).toEqual([{ value: 1 }, { value: 2 }, { value: 1 }]);
  });
});
