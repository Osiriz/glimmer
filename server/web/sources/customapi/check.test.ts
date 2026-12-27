import { expect, it } from "vitest";
import { ownCard } from "../../../../src/sources/customapi/testData";
import { cardLook, savedCard } from "./check";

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
  const look = { hue: 11, hue2: 12, theme: "light", useAppColors: false } as const;
  expect(cardLook("main", { ...ownCard("00000001"), ...look })).toEqual({
    action: "look",
    id: "main",
    ...look,
  });
});
