import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, withoutGoneCards } from "../../../src/shared/settings";
import type { AppSettings } from "../../../src/shared/settings";
import { connectionText } from "../../../src/sources/customapi/connection";
import { NEW_CARD_LOOK, OWN_CARDS_MAX } from "../../../src/sources/customapi/ownCards";
import { ownCard } from "../../../src/sources/customapi/testData";
import type { ServerScreenMode } from "../sources/sourceTable";
import { createOwnCardRoute } from "./ownCardRoute";
import type { OwnCardDeps } from "./ownCardRoute";

const SOLAR = ownCard("main", "Solar", { hue: 1, hue2: 2, theme: "light", useAppColors: false });
const HEATING = ownCard("00000001", "Heating");
const CONNECTION = connectionText({ address: "http://192.0.2.1/", login: { type: "none" } });

/**
 * The route over a store in memory.
 * @param cards the saved cards
 * @param current the mode on the display, also the picked one
 * @returns the route and its fakes
 */
function setup(cards = [SOLAR, HEATING], current: ServerScreenMode = "clock") {
  const world = {
    settings: { ...DEFAULT_SETTINGS, customapiCards: cards, screenMode: current } as AppSettings,
    failWrite: false,
    order: [] as string[],
  };
  const update = async (patch: unknown) => {
    world.order.push("settings");
    if (world.failWrite) return { ok: false, reason: "writeFailed" };
    const before = world.settings;
    world.settings = withoutGoneCards({ ...before, ...(patch as Partial<AppSettings>) });
    const changed = (Object.keys(before) as (keyof AppSettings)[]).filter(
      (key) => JSON.stringify(before[key]) !== JSON.stringify(world.settings[key]),
    );
    return { ok: true, settings: world.settings, previous: before, changed };
  };
  const applyChange = vi.fn(async () => ({ shown: null }));
  const invoke = vi.fn(async (channel: string): Promise<unknown> => void world.order.push(channel));
  const publish = vi.fn();
  const route = createOwnCardRoute({
    store: { get: () => world.settings, update } as unknown as OwnCardDeps["store"],
    controller: { applyChange },
    current: () => current,
    invoke,
    publish,
  });
  return { route, world, applyChange, invoke, publish };
}

const added = (changes: object = {}) => ({
  action: "save",
  id: "0000000a",
  isNew: true,
  setup: ownCard("0000000a", "Roof").setup,
  connection: CONNECTION,
  ...changes,
});
const conflict = (error: string) => ({ status: 409, body: { ok: false, error } });

describe("saving a card", () => {
  it("stores the address first, then the new card, and shows it", async () => {
    const { route, world, invoke, applyChange, publish } = setup();
    expect(await route(added())).toEqual({
      status: 200,
      body: {
        ok: true,
        changed: expect.arrayContaining(["customapiCards", "screenMode"]),
        outcome: { shown: null },
      },
    });
    expect(world.order).toEqual(["customapi:saveSecret", "settings"]);
    expect(invoke).toHaveBeenCalledWith("customapi:saveSecret", "0000000a", CONNECTION);
    expect(world.settings.customapiCards).toEqual([
      SOLAR,
      HEATING,
      { id: "0000000a", setup: added().setup, ...NEW_CARD_LOOK },
    ]);
    expect(world.settings.screenMode).toBe("customapi:0000000a");
    expect(applyChange).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it("changes a card in its place, keeps its colours, and shows it also when it is picked already", async () => {
    const { route, world, invoke, applyChange } = setup([SOLAR, HEATING], "customapi:main");
    await route(added({ id: "main", isNew: false, connection: null }));
    expect(invoke).not.toHaveBeenCalled();
    expect(world.settings.customapiCards).toEqual([{ ...SOLAR, setup: added().setup }, HEATING]);
    expect(applyChange).toHaveBeenCalledWith(["customapiCards", "screenMode"]);
  });

  it("refuses a name that is taken, a card too many, and one that came or went in another window", async () => {
    const { route, world } = setup();
    expect(await route(added({ setup: { ...SOLAR.setup, title: " solar " } }))).toEqual(
      conflict("ownCardName"),
    );
    expect(await route(added({ setup: { ...SOLAR.setup, title: " " } }))).toEqual(conflict("ownCardName"));
    expect(await route(added({ isNew: false }))).toEqual(conflict("ownCardGone"));
    expect(await route(added({ id: "main" }))).toEqual(conflict("ownCardExists"));
    // The own name is not taken.
    expect((await route(added({ id: "main", isNew: false, setup: SOLAR.setup }))).status).toBe(200);
    expect(world.settings.customapiCards).toHaveLength(2);
    const full = setup(Array.from({ length: OWN_CARDS_MAX }, (_, i) => ownCard(`0000000${i}`, `${i}`)));
    expect(await full.route(added())).toEqual(conflict("ownCardsFull"));
    expect(full.world.order).toEqual([]);
  });

  it("saves no card for an address that could not be stored, and names no path", async () => {
    const { route, world, invoke } = setup();
    invoke.mockRejectedValueOnce(new Error("ENOSPC, open '/data/customapi-0000000a.bin.tmp'"));
    const answer = await route(added());
    expect(answer.status).toBe(422);
    expect(answer.body).toMatchObject({ ok: false, error: expect.stringContaining("ENOSPC") });
    expect(JSON.stringify(answer)).not.toContain("/data");
    expect(world.order).toEqual([]);
  });

  it("deletes the address of a new card that could not be saved, but not that of an old one", async () => {
    const { route, world, applyChange } = setup();
    world.failWrite = true;
    expect(await route(added())).toEqual({ status: 500, body: { ok: false, error: "writeFailed" } });
    expect(world.order).toEqual(["customapi:saveSecret", "settings", "customapi:clearSecret"]);
    world.order.length = 0;
    await route(added({ id: "main", isNew: false }));
    await route(added({ connection: null }));
    expect(world.order).toEqual(["customapi:saveSecret", "settings", "settings"]);
    expect(applyChange).not.toHaveBeenCalled();
  });
});

describe("the colours of a card", () => {
  const look = { action: "look", id: "main", hue: 9, hue2: 8, theme: "dark", useAppColors: true };

  it("are saved for this card alone, and it is shown", async () => {
    const { route, world } = setup();
    expect((await route(look)).status).toBe(200);
    expect(world.settings.customapiCards).toEqual([
      { ...SOLAR, hue: 9, hue2: 8, theme: "dark", useAppColors: true },
      HEATING,
    ]);
    expect(world.settings.screenMode).toBe("customapi:main");
  });

  it("do not bring a deleted card back", async () => {
    expect(await setup([HEATING]).route(look)).toEqual(conflict("ownCardGone"));
  });
});

describe("deleting a card", () => {
  const remove = { action: "remove", id: "main" };

  it("deletes the address and the card, and leaves another source on the display", async () => {
    const { route, world, invoke, applyChange } = setup();
    expect((await route(remove)).status).toBe(200);
    expect(invoke).toHaveBeenCalledWith("customapi:clearSecret", "main");
    expect(world.settings.customapiCards).toEqual([HEATING]);
    expect(applyChange).toHaveBeenCalledWith([]);
  });

  it("shows the picked source when the card was on the display, also when the rotation had put it there", async () => {
    const picked = setup([SOLAR], "customapi:main");
    await picked.route(remove);
    expect(picked.world.settings.screenMode).toBe("clock");
    expect(picked.applyChange).toHaveBeenCalledWith(expect.arrayContaining(["screenMode"]));
    const rotated = setup([SOLAR, HEATING], "customapi:main");
    rotated.world.settings = { ...rotated.world.settings, screenMode: "rss" };
    await rotated.route(remove);
    expect(rotated.world.settings.screenMode).toBe("rss");
    expect(rotated.applyChange).toHaveBeenCalledWith(["customapiCards", "screenMode"]);
  });

  it("leaves another own card on the display", async () => {
    const { route, applyChange } = setup([SOLAR, HEATING, ownCard("00000002", "Roof")], "customapi:00000001");
    await route(remove);
    // The list is what every own card is made of: with it in the change, the shown one would start again.
    expect(applyChange).toHaveBeenCalledWith([]);
  });

  it("is done also for one that is gone already, and not when the address stays", async () => {
    const { route, world, invoke } = setup([HEATING]);
    expect((await route(remove)).status).toBe(200);
    invoke.mockRejectedValueOnce(new Error("disk"));
    expect((await route({ ...remove, id: "00000001" })).status).toBe(422);
    expect(world.settings.customapiCards).toEqual([HEATING]);
  });
});

it("refuses anything else", async () => {
  const { route, world } = setup();
  const wrong = [
    null,
    {},
    { action: "remove", id: "../x" },
    added({ connection: "http://x/" }),
    added({ more: 1 }),
  ];
  for (const body of wrong) {
    expect(await route(body)).toEqual({ status: 400, body: { ok: false, error: "invalidArguments" } });
  }
  expect(world.order).toEqual([]);
});

it("makes one change after the other, also after one that failed unexpectedly", async () => {
  const { route, world, applyChange } = setup([]);
  applyChange.mockRejectedValueOnce(new Error("bug"));
  const [first, second, third] = await Promise.allSettled([
    route(added()),
    route(added({ id: "0000000b" })),
    route(added({ id: "0000000b", setup: HEATING.setup })),
  ]);
  expect(first?.status).toBe("rejected");
  // The second has the name of the first, which was saved before it was looked at.
  expect(second).toMatchObject({ value: conflict("ownCardName") });
  expect(third).toMatchObject({ value: { status: 200 } });
  expect(world.settings.customapiCards).toHaveLength(2);
});
