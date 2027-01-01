import { describe, expect, it, vi } from "vitest";
import { connectionText } from "../../../src/sources/customapi/connection";
import { createCardChanges } from "../../../src/sources/customapi/host/cardChanges";
import { ownCard } from "../../../src/sources/customapi/testData";
import { memorySettings } from "../../../src/sources/customapi/host/testSettings";
import type { ServerScreenMode } from "../sources/sourceTable";
import { createOwnCardRoute } from "./ownCardRoute";

const SOLAR = ownCard("main", "Solar", { hue: 1, hue2: 2, theme: "light", useAppColors: false });
const HEATING = ownCard("00000001", "Heating");
const CONNECTION = connectionText({ address: "http://192.0.2.1/", login: { type: "none" } });

/**
 * The route over the source module with a store in memory. What a change does to the settings and the address is
 * tested with the module (cardChanges.test.ts).
 * @param cards the saved cards
 * @param current the mode on the display, also the picked one
 * @returns the route and its fakes
 */
function setup(cards = [SOLAR, HEATING], current: ServerScreenMode = "clock") {
  const store = memorySettings(cards, { screenMode: current });
  const saveAddress = vi.fn(async (_id: string, _text: string) => undefined);
  const deleteAddress = vi.fn(async (_id: string) => undefined);
  const change = createCardChanges({ settings: store, saveAddress, deleteAddress });
  const applyChange = vi.fn(async () => ({ shown: null }));
  const invoke = vi.fn(async (_channel: string, ...args: unknown[]) => change(args[0] as never));
  const publish = vi.fn();
  const route = createOwnCardRoute({ controller: { applyChange }, current: () => current, invoke, publish });
  return { route, world: store.world, applyChange, invoke, publish, saveAddress, deleteAddress };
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
  it("shows a new card", async () => {
    const { route, world, invoke, applyChange, publish, saveAddress } = setup();
    const changed = ["customapiCards", "screenMode"];
    const answer = await route(added());
    expect(answer).toMatchObject({ status: 200, body: { ok: true, outcome: { shown: null } } });
    expect((answer.body["changed"] as string[]).toSorted()).toEqual(changed);
    expect(invoke.mock.calls).toEqual([["customapi:change", added()]]);
    expect(saveAddress).toHaveBeenCalledWith("0000000a", CONNECTION);
    expect(world.settings.customapiCards).toHaveLength(3);
    // Exactly what changed: the source is started once, not named twice.
    expect(applyChange.mock.calls).toEqual([[answer.body["changed"]]]);
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it("shows a changed card also when it is picked already", async () => {
    const { route, applyChange } = setup([SOLAR, HEATING], "customapi:main");
    await route(added({ id: "main", isNew: false, connection: null }));
    expect(applyChange).toHaveBeenCalledWith(["customapiCards", "screenMode"]);
  });

  it("tells why a card was refused, and leaves the display alone", async () => {
    const { route, world, applyChange, publish } = setup();
    expect(await route(added({ setup: SOLAR.setup }))).toEqual(conflict("ownCardName"));
    expect(await route(added({ isNew: false }))).toEqual(conflict("ownCardGone"));
    expect(await route(added({ id: "main" }))).toEqual(conflict("ownCardExists"));
    world.failWrite = true;
    expect(await route(added())).toEqual({ status: 500, body: { ok: false, error: "writeFailed" } });
    expect(applyChange).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });

  it("names no path when the address could not be stored", async () => {
    const { route, world, saveAddress } = setup();
    saveAddress.mockRejectedValueOnce(new Error("ENOSPC, open '/data/customapi-0000000a.bin.tmp'"));
    const answer = await route(added());
    expect(answer.status).toBe(422);
    expect(answer.body).toMatchObject({ ok: false, error: expect.stringContaining("ENOSPC") });
    expect(JSON.stringify(answer)).not.toContain("/data");
    expect(world.writes).toBe(0);
  });
});

it("shows a card whose colours were changed", async () => {
  const { route, world, applyChange } = setup();
  const look = { action: "look", id: "main", hue: 9, hue2: 8, theme: "dark", useAppColors: true };
  expect((await route(look)).status).toBe(200);
  expect(world.settings.customapiCards[0]).toMatchObject({ id: "main", hue: 9 });
  expect(applyChange).toHaveBeenCalledWith(expect.arrayContaining(["customapiCards", "screenMode"]));
});

describe("deleting a card", () => {
  const remove = { action: "remove", id: "main" };

  it("leaves another source on the display", async () => {
    const { route, world, applyChange, deleteAddress } = setup();
    expect((await route(remove)).status).toBe(200);
    expect(deleteAddress).toHaveBeenCalledWith("main");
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

  it("applies what else changed with the deletion, only not the list itself", async () => {
    const { route, world, applyChange, invoke } = setup();
    invoke.mockResolvedValueOnce({
      ok: true,
      changed: ["customapiCards", "switcherOrder"],
      settings: world.settings,
    });
    await route(remove);
    expect(applyChange.mock.calls).toEqual([[["switcherOrder"]]]);
  });

  it("leaves another own card on the display", async () => {
    const { route, applyChange } = setup([SOLAR, HEATING, ownCard("00000002", "Roof")], "customapi:00000001");
    await route(remove);
    // The list is what every own card is made of: with it in the change, the shown one would start again.
    expect(applyChange).toHaveBeenCalledWith([]);
  });
});

it("refuses anything else", async () => {
  const { route, invoke } = setup();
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
  expect(invoke).not.toHaveBeenCalled();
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
