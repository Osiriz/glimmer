import { describe, expect, it, vi } from "vitest";
import type { ScreenModeSetting } from "../../../shared/settings";
import { OwnCardOutcomeSchema } from "../cardChange";
import type { OwnCardChange } from "../cardChange";
import { NEW_CARD_LOOK, OWN_CARDS_MAX } from "../ownCards";
import { takeOutKeptCards } from "../keptCards";
import { newerCard, ownCard } from "../testData";
import { memorySettings } from "./testSettings";
import { createCardChanges } from "./cardChanges";

const SOLAR = ownCard("main", "Solar", { hue: 1, hue2: 2, theme: "light", useAppColors: false });
const HEATING = ownCard("00000001", "Heating");
const CONNECTION = "the address";

/**
 * The changes over settings in memory.
 * @param cards the saved cards
 * @param screenMode the selected mode
 * @returns the function and its fakes
 */
function setup(cards = [SOLAR, HEATING], screenMode: ScreenModeSetting = "clock") {
  const settings = memorySettings(cards, {
    screenMode,
    switcherOrder: ["customapi:main", "rss", "customapi:00000001"],
  });
  const saveAddress = vi.fn((_id: string, _connection: string) => Promise.resolve());
  const deleteAddress = vi.fn((_id: string) => Promise.resolve());
  const change = createCardChanges({ settings, saveAddress, deleteAddress });
  return { change, settings, world: settings.world, saveAddress, deleteAddress };
}

/**
 * A new card with an address.
 * @param changes what differs
 * @returns the change
 */
const added = (changes: Partial<Extract<OwnCardChange, { action: "save" }>> = {}) => ({
  action: "save" as const,
  id: "0000000a",
  isNew: true,
  setup: ownCard("0000000a", "Roof").setup,
  connection: CONNECTION,
  ...changes,
});
const refused = (error: string) => ({ ok: false, error, message: "" });

describe("saving a card", () => {
  it("stores the address first, then the new card, and selects it", async () => {
    const { change, world, saveAddress } = setup();
    saveAddress.mockImplementation(() => {
      expect(world.writes).toBe(0);
      return Promise.resolve();
    });
    const outcome = await change(added());
    const cards = [SOLAR, HEATING, { id: "0000000a", setup: added().setup, ...NEW_CARD_LOOK }];
    expect(outcome).toEqual({
      ok: true,
      changed: expect.arrayContaining(["customapiCards", "screenMode"]),
      settings: {
        customapiCards: cards,
        screenMode: "customapi:0000000a",
        switcherOrder: world.settings.switcherOrder,
      },
    });
    expect(OwnCardOutcomeSchema.parse(outcome)).toEqual(outcome);
    expect(saveAddress).toHaveBeenCalledWith("0000000a", CONNECTION);
    expect(world.settings).toMatchObject({ customapiCards: cards, screenMode: "customapi:0000000a" });
  });

  it("changes a card in its place and keeps its colours and address", async () => {
    const { change, world, saveAddress } = setup();
    await change(added({ id: "main", isNew: false, connection: null }));
    expect(saveAddress).not.toHaveBeenCalled();
    expect(world.settings.customapiCards).toEqual([{ ...SOLAR, setup: added().setup }, HEATING]);
  });

  it("refuses a name that is taken, a card too many, and one that came or went elsewhere", async () => {
    const { change, world, saveAddress } = setup();
    const titled = (title: string) => added({ setup: { ...SOLAR.setup, title } });
    expect(await change(titled(" solar "))).toEqual(refused("ownCardName"));
    expect(await change(titled(" "))).toEqual(refused("ownCardName"));
    expect(await change(added({ isNew: false }))).toEqual(refused("ownCardGone"));
    expect(await change(added({ id: "main" }))).toEqual(refused("ownCardExists"));
    // The own name is not taken.
    expect(await change(added({ id: "main", isNew: false, setup: SOLAR.setup }))).toMatchObject({ ok: true });
    expect(world.settings.customapiCards).toHaveLength(2);
    expect(saveAddress).toHaveBeenCalledTimes(1);
    const full = setup(Array.from({ length: OWN_CARDS_MAX }, (_, i) => ownCard(`0000000${i}`, `${i}`)));
    expect(await full.change(added())).toEqual(refused("ownCardsFull"));
    expect(full.saveAddress).not.toHaveBeenCalled();
  });

  it("saves no card for an address that could not be stored, and says why", async () => {
    const { change, world, saveAddress } = setup();
    saveAddress.mockRejectedValueOnce(new Error("no space"));
    expect(await change(added())).toEqual({ ok: false, error: "address", message: "no space" });
    expect(world.writes).toBe(0);
  });

  it("deletes the address of a new card that could not be saved, but not that of an old one", async () => {
    const { change, world, deleteAddress } = setup();
    world.failWrite = true;
    expect(await change(added())).toEqual(refused("writeFailed"));
    expect(deleteAddress.mock.calls).toEqual([["0000000a"]]);
    await change(added({ id: "main", isNew: false }));
    await change(added({ connection: null }));
    expect(deleteAddress).toHaveBeenCalledTimes(1);
  });
});

describe("the colours of a card", () => {
  const look = {
    action: "look",
    id: "main",
    hue: 9,
    hue2: 8,
    theme: "dark",
    useAppColors: true,
    roundSection: 1,
  } as const;

  it("are saved for this card alone, and it is selected", async () => {
    const { change, world } = setup();
    expect(await change(look)).toMatchObject({ ok: true });
    expect(world.settings.customapiCards).toEqual([
      { ...SOLAR, hue: 9, hue2: 8, theme: "dark", useAppColors: true, roundSection: 1 },
      HEATING,
    ]);
    expect(world.settings.screenMode).toBe("customapi:main");
  });

  it("do not bring a deleted card back", async () => {
    expect(await setup([HEATING]).change(look)).toEqual(refused("ownCardGone"));
  });
});

describe("deleting a card", () => {
  const remove = { action: "remove", id: "main" } as const;

  it("deletes the address, the card and its place in the rotation, and leaves the selection", async () => {
    const { change, world, deleteAddress } = setup([SOLAR, HEATING], "rss");
    expect(await change(remove)).toMatchObject({ ok: true });
    expect(deleteAddress).toHaveBeenCalledWith("main");
    expect(world.settings).toMatchObject({
      customapiCards: [HEATING],
      switcherOrder: ["rss", "customapi:00000001"],
      screenMode: "rss",
    });
  });

  it("selects the clock when the card was selected", async () => {
    const { change } = setup([SOLAR], "customapi:main");
    expect(await change(remove)).toMatchObject({ settings: { screenMode: "clock" } });
  });

  it("is done also for one that is gone already", async () => {
    expect(await setup([HEATING]).change(remove)).toMatchObject({ ok: true });
  });

  it("keeps the card when its address stays, so that it can be tried again", async () => {
    const { change, world, deleteAddress } = setup();
    deleteAddress.mockRejectedValueOnce(new Error("disk"));
    expect(await change(remove)).toMatchObject({ error: "address" });
    expect(world.settings.customapiCards).toEqual([SOLAR, HEATING]);
  });
});

describe("a card this version cannot read", () => {
  const { kept } = takeOutKeptCards({ customapiCards: [newerCard("0000000a")] });
  /**
   * The changes with such a card.
   * @param cards the other cards
   * @returns the function and its fakes
   */
  const withKept = (cards = [SOLAR]) => {
    const settings = memorySettings(cards, {}, kept);
    const deleteAddress = vi.fn((_id: string) => Promise.resolve());
    const saveAddress = vi.fn((_id: string, _connection: string) => Promise.resolve());
    const change = createCardChanges({ settings, saveAddress, deleteAddress });
    return { change, world: settings.world, deleteAddress, saveAddress };
  };

  it("keeps its id, its address and its room", async () => {
    const { change, saveAddress } = withKept();
    expect(await change(added())).toEqual(refused("ownCardExists"));
    expect(await change(added({ isNew: false }))).toEqual(refused("ownCardGone"));
    const seven = Array.from({ length: OWN_CARDS_MAX - 1 }, (_, i) => ownCard(`0000000${i}`, `${i}`));
    const full = withKept(seven);
    expect(await full.change(added({ id: "0000000b" }))).toEqual(refused("ownCardsFull"));
    expect(saveAddress).not.toHaveBeenCalled();
  });

  it("is deleted with its address", async () => {
    const { change, world, deleteAddress } = withKept();
    const outcome = await change({ action: "remove", id: "0000000a" });
    expect(outcome).toMatchObject({ ok: true, changed: [], settings: { customapiCards: [SOLAR] } });
    expect(OwnCardOutcomeSchema.parse(outcome)).toEqual(outcome);
    expect(deleteAddress).toHaveBeenCalledWith("0000000a");
    expect(world.kept).toEqual([]);
  });

  it("stays when another card is deleted", async () => {
    const { change, world } = withKept();
    await change({ action: "remove", id: "main" });
    expect(world.settings.customapiCards).toEqual([]);
    expect(world.kept).toBe(kept);
  });

  it("stays when it could not be deleted", async () => {
    const { change, world, deleteAddress } = withKept();
    world.failWrite = true;
    expect(await change({ action: "remove", id: "0000000a" })).toEqual(refused("writeFailed"));
    deleteAddress.mockRejectedValueOnce(new Error("disk"));
    expect(await change({ action: "remove", id: "0000000a" })).toMatchObject({ error: "address" });
    expect(world.kept).toBe(kept);
  });
});

it.each(["ownCardExists", "ownCardGone", "ownCardsFull", "ownCardName", "writeFailed"] as const)(
  "a page can read the refusal %s",
  (error) => {
    expect(OwnCardOutcomeSchema.safeParse(refused(error)).success).toBe(true);
  },
);

it("makes one change after the other, also after one that failed unexpectedly", async () => {
  const { change, world, settings } = setup([]);
  vi.spyOn(settings, "update").mockRejectedValueOnce(new Error("bug"));
  const [first, second, third] = await Promise.allSettled([
    change(added()),
    change(added({ id: "0000000b" })),
    // It has the name of the second, which was saved before this one was looked at.
    change(added({ id: "0000000c" })),
  ]);
  expect(first.status).toBe("rejected");
  expect(second).toMatchObject({ value: { ok: true } });
  expect(third).toMatchObject({ value: refused("ownCardName") });
  expect(world.settings.customapiCards).toHaveLength(1);
});
