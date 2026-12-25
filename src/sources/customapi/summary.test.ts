import { describe, expect, it } from "vitest";
import { t } from "../../shared/i18n/translate";
import { setupSummary } from "./summary";
import { numberDisplay, pathOf, valuesSetup } from "./testData";

describe("setupSummary", () => {
  it("names the cards, and gives one without a name its number", () => {
    const setup = valuesSetup([{ label: "", path: pathOf("a"), display: numberDisplay("figure") }]);
    const [card] = setup.cards;
    if (card === undefined) throw new Error("no card");
    const cards = `Solar, ${t("customapi.cardNumber", { number: 2 })}`;
    expect(setupSummary({ ...setup, cards: [card, { ...card, title: "" }] })).toBe(
      t("customapi.summary", { cards }),
    );
    expect(setupSummary(null)).toBe(t("customapi.notSetUp"));
  });
});
