import { describe, expect, it } from "vitest";
import { takeOutKeptCards, withKeptCards } from "./keptCards";
import { OWN_CARDS_MAX } from "./ownCards";
import { newerCard, ownCard } from "./testData";

const SOLAR = ownCard("main", "Solar");
const HEATING = ownCard("00000001", "Heating");
const NEWER = newerCard("0000000a", " Garden ");
const NEWEST = newerCard("0000000b");

/**
 * Take the cards out of a file.
 * @param customapiCards the saved cards
 * @param switcherOrder the saved rotation
 * @returns what is read as usual, and what is kept
 */
const takenOut = (customapiCards: unknown, switcherOrder: unknown = []) =>
  takeOutKeptCards({ brightness: 20, customapiCards, switcherOrder });

describe("the cards this version cannot read", () => {
  it("are taken out with their name and their places, the rest is read as usual", () => {
    const order = ["clock", "customapi:0000000a", "customapi:main"];
    expect(takenOut([NEWER, SOLAR, NEWEST, HEATING], order)).toEqual({
      readable: { brightness: 20, customapiCards: [SOLAR, HEATING], switcherOrder: order },
      kept: [
        { id: "0000000a", name: "Garden", value: NEWER, place: 0, turn: 1 },
        { id: "0000000b", name: "Newer", value: NEWEST, place: 2, turn: null },
      ],
    });
  });

  it("are not there in settings without any", () => {
    for (const raw of [{}, { customapiCards: "x" }, { customapiCards: [SOLAR], switcherOrder: "x" }]) {
      const { readable, kept } = takeOutKeptCards(raw);
      expect(readable).toBe(raw);
      expect(kept).toEqual([]);
    }
  });

  it("need an id that no other card has; without one they are damaged", () => {
    const damaged = [5, null, { setup: SOLAR.setup }, { ...NEWER, id: "../x" }, newerCard("main")];
    expect(takenOut([...damaged, SOLAR])).toEqual({
      readable: { brightness: 20, customapiCards: [...damaged, SOLAR], switcherOrder: [] },
      kept: [],
    });
    expect(takenOut([NEWER, newerCard("0000000a", "Again")]).kept).toMatchObject([{ name: "Garden" }]);
  });

  it("can be without a name, or have a very long one", () => {
    const nameless = [{ id: "0000000a" }, { id: "0000000b", setup: { title: 5 } }];
    expect(takenOut(nameless).kept.map(({ name }) => name)).toEqual(["", ""]);
    expect(takenOut([newerCard("0000000a", "x".repeat(500))]).kept[0]!.name).toHaveLength(200);
  });

  it("are also the ones beyond the limit of this version", () => {
    const many = Array.from({ length: OWN_CARDS_MAX + 2 }, (_, index) =>
      ownCard(`0000000${index}`, `${index}`),
    );
    const { readable, kept } = takenOut(many);
    expect(readable).toMatchObject({ customapiCards: many.slice(0, OWN_CARDS_MAX) });
    expect(kept.map(({ value }) => value)).toEqual(many.slice(OWN_CARDS_MAX));
  });
});

describe("putting them back", () => {
  it("gives what was read when nothing has changed", () => {
    const customapiCards = [NEWER, SOLAR, NEWEST, HEATING, newerCard("0000000c", "Not in the rotation")];
    const switcherOrder = ["customapi:0000000b", "clock", "customapi:main", "customapi:0000000a"];
    const { kept } = takenOut(customapiCards, switcherOrder);
    const used = { customapiCards: [SOLAR, HEATING], switcherOrder: ["clock", "customapi:main"] };
    expect(withKeptCards(used, kept)).toEqual({ customapiCards, switcherOrder });
    expect(used.customapiCards).toEqual([SOLAR, HEATING]);
  });

  it("puts them at the end when there is less before them now", () => {
    const { kept } = takenOut([SOLAR, HEATING, NEWER], ["clock", "rss", "customapi:0000000a"]);
    expect(withKeptCards({ customapiCards: [], switcherOrder: [] }, kept)).toEqual({
      customapiCards: [NEWER],
      switcherOrder: ["customapi:0000000a"],
    });
  });

  it("restores the rotation also when the list has another order", () => {
    const order = ["clock", "customapi:0000000b", "rss", "customapi:0000000a", "steam"];
    const customapiCards = [NEWER, NEWEST];
    const { kept } = takenOut(customapiCards, order);
    const used = { customapiCards: [], switcherOrder: ["clock", "rss", "steam"] };
    expect(withKeptCards(used, kept)).toEqual({ customapiCards, switcherOrder: order });
  });

  it("changes nothing without any", () => {
    const settings = { customapiCards: [SOLAR], switcherOrder: [] };
    expect(withKeptCards(settings, [])).toBe(settings);
  });
});
