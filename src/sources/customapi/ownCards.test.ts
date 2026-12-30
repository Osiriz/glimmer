import { afterEach, describe, expect, it, vi } from "vitest";
import { CUSTOMAPI_MAX_CARDS } from "./constants";
import { RoundSectionSchema } from "./model";
import {
  cardOf,
  cardWithSetup,
  isOwnMode,
  NEW_CARD_LOOK,
  newCardId,
  nameProblem,
  OWN_CARDS_MAX,
  OwnCardIdSchema,
  OwnCardSchema,
  OwnCardsSchema,
  ownMode,
  ownModes,
  OwnModeSchema,
  ownNames,
  SavedOwnCardsSchema,
  startableModes,
  withCard,
  withOwnCards,
  freeName,
} from "./ownCards";
import { ownCard } from "./testData";

const SOLAR = ownCard("main", "Solar");
const HEATING = ownCard("00000001", "Heating");

/** More cards than are allowed. */
const MANY = Array.from({ length: OWN_CARDS_MAX + 1 }, (_, index) => ownCard(`0000000${index}`));

afterEach(() => vi.restoreAllMocks());

describe("the list of cards", () => {
  it("has a limit and no id twice", () => {
    expect(OwnCardsSchema.safeParse(MANY.slice(1)).success).toBe(true);
    expect(OwnCardsSchema.safeParse(MANY).success).toBe(false);
    expect(OwnCardsSchema.safeParse([SOLAR, SOLAR]).success).toBe(false);
  });

  it("is read without the damaged, repeated and surplus cards", () => {
    const renamed = ownCard("main", "Again");
    expect(SavedOwnCardsSchema.parse([5, SOLAR, renamed, HEATING])).toEqual([SOLAR, HEATING]);
    expect(SavedOwnCardsSchema.parse(MANY)).toEqual(MANY.slice(0, OWN_CARDS_MAX));
  });

  it("gives the name and the card of a mode", () => {
    const cards = [SOLAR, HEATING];
    expect(ownNames(cards)).toEqual([
      { mode: "customapi:main", name: "Solar" },
      { mode: "customapi:00000001", name: "Heating" },
    ]);
    expect(cardOf(cards, ownMode("00000001"))).toBe(HEATING);
    for (const mode of ["clock", "customapi:00000002", null]) expect(cardOf(cards, mode)).toBeUndefined();
  });

  it("gives the modes of the cards, and of those with an address, in their order", () => {
    const cards = [SOLAR, HEATING];
    expect(ownModes(cards)).toEqual(["customapi:main", "customapi:00000001"]);
    expect(startableModes(cards, ["00000002", "00000001"])).toEqual(["customapi:00000001"]);
    expect(startableModes(cards, ["00000001", "main"])).toEqual(ownModes(cards));
    expect(isOwnMode("customapi:main")).toBe(true);
    expect(isOwnMode("customapi")).toBe(false);
  });

  it("changes what a card shows and keeps its colours; a new one has the usual look", () => {
    const setup = { ...HEATING.setup, title: "Roof" };
    const own = { ...SOLAR, hue: 11 };
    expect(cardWithSetup([HEATING, own], "main", setup)).toEqual({ ...own, setup });
    expect(cardWithSetup([own], "00000002", setup)).toEqual({ ...NEW_CARD_LOOK, id: "00000002", setup });
  });

  it("reads a card saved without a section as the first one, and refuses one outside the cards", () => {
    const card = OwnCardSchema.parse({ ...SOLAR, roundSection: undefined });
    expect(card.roundSection).toBe(0);
    expect(NEW_CARD_LOOK.roundSection).toBe(0);
    for (const section of [0, CUSTOMAPI_MAX_CARDS - 1]) {
      expect(RoundSectionSchema.safeParse(section).success).toBe(true);
    }
    for (const section of [-1, CUSTOMAPI_MAX_CARDS, 1.5, "0"]) {
      expect(RoundSectionSchema.safeParse(section).success).toBe(false);
    }
  });

  it("takes a changed card in its place and a new one at the end", () => {
    const renamed = ownCard("main", "Roof");
    expect(withCard([SOLAR, HEATING], renamed)).toEqual([renamed, HEATING]);
    expect(withCard([SOLAR], HEATING)).toEqual([SOLAR, HEATING]);
  });
});

describe("the id of a new card", () => {
  it("is a valid one that no other card has", () => {
    vi.spyOn(crypto, "getRandomValues")
      .mockImplementationOnce((bytes) => {
        (bytes as unknown as Uint8Array).set([0, 0, 0, 1]);
        return bytes;
      })
      .mockImplementationOnce((bytes) => {
        (bytes as unknown as Uint8Array).set([0, 10, 255, 1]);
        return bytes;
      });
    const id = newCardId([HEATING], []);
    expect(id).toBe("000aff01");
    expect(OwnCardIdSchema.safeParse(id).success).toBe(true);
  });

  it("is the first one while an address waits for it", () => {
    expect(newCardId([HEATING], ["00000001", "main"])).toBe("main");
    expect(newCardId([SOLAR], ["main"])).not.toBe("main");
    expect(newCardId([], ["00000001"])).not.toBe("main");
  });
});

describe("the id of a card", () => {
  // It becomes part of a file name.
  it.each(["", "main2", "../main", "x/00000001", "00000001/x", "00000001.bin", "0000000G", "0000001"])(
    "is refused when it is anything else: %j",
    (id) => {
      expect(OwnCardIdSchema.safeParse(id).success).toBe(false);
      expect(OwnModeSchema.safeParse(`customapi:${id}`).success).toBe(false);
    },
  );

  it("makes a mode only behind the name of the source", () => {
    expect(OwnModeSchema.safeParse("customapi:main").success).toBe(true);
    for (const mode of ["otherapi:main", "main", "", 5])
      expect(OwnModeSchema.safeParse(mode).success).toBe(false);
  });
});

describe("the name of a card", () => {
  it("must be there and differ from the others in more than case and spaces", () => {
    expect(nameProblem("  ", [])).toBe("nameMissing");
    expect(nameProblem(" solar ", ["Heating", "Solar"])).toBe("nameTaken");
    expect(nameProblem("solar", ["Heating", " SOLAR "])).toBe("nameTaken");
    expect(nameProblem("Solar", ["Solar 2"])).toBeNull();
  });
});

describe("the settings of 0.19.0", () => {
  const old = {
    customapiSetup: SOLAR.setup,
    customapiHue: 1,
    customapiHue2: 2,
    customapiTheme: "light",
    customapiUseAppColors: false,
  };

  it("become the first card, which keeps its colours, the selection and the rotation", () => {
    const switcherOrder = ["rss", "customapi", "clock"];
    expect(withOwnCards({ ...old, brightness: 5, screenMode: "customapi", switcherOrder })).toMatchObject({
      brightness: 5,
      screenMode: "customapi:main",
      switcherOrder: ["rss", "customapi:main", "clock"],
      customapiCards: [
        { id: "main", setup: SOLAR.setup, hue: 1, hue2: 2, theme: "light", useAppColors: false },
      ],
    });
  });

  it("give a card without a heading a name, and unusable colours their defaults", () => {
    const setup = { ...SOLAR.setup, title: " " };
    const raw = { customapiSetup: setup, customapiHue: 999, customapiTheme: "neon", screenMode: "rss" };
    const { customapiCards } = withOwnCards(raw) as { customapiCards: (typeof SOLAR)[] };
    expect(customapiCards[0]).toMatchObject(NEW_CARD_LOOK);
    expect(OwnCardsSchema.safeParse(customapiCards).success).toBe(true);
    expect(withOwnCards(raw)).toMatchObject({ screenMode: "rss" });
  });

  it("leave nothing behind when no card was set up or it is damaged", () => {
    for (const customapiSetup of [null, 5]) {
      const raw = { ...old, customapiSetup, screenMode: "customapi", switcherOrder: ["customapi", "rss"] };
      expect(withOwnCards(raw)).toMatchObject({
        customapiCards: [],
        screenMode: "clock",
        switcherOrder: ["rss"],
      });
    }
  });

  it("are left alone when they are of today or older than the source", () => {
    for (const raw of [{}, { brightness: 5 }, { ...old, customapiCards: [] }]) {
      expect(withOwnCards(raw)).toBe(raw);
    }
  });
});

describe("a free name", () => {
  it("is the wanted one, or gets the next number", () => {
    expect(freeName("Solar", ["Rooms"])).toBe("Solar");
    expect(freeName("", [""])).toBe("");
    expect(freeName("Solar ", ["solar", "Solar (2)"])).toBe("Solar (3)");
    const longest = "n".repeat(40);
    expect(freeName(longest, [longest])).toBe(`${"n".repeat(36)} (2)`);
  });
});
