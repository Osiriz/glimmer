import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../../../../src/shared/settings";
import type { CalendarEntry } from "../../../../src/sources/calendar/model";
import type { Problem, Result } from "../../api";
import type { PageState } from "../../state";
import { addCalendar, removeCalendar } from "./listChange";
import type { ListApi } from "./listChange";

const FAMILY: CalendarEntry = { id: "a".repeat(32), kind: "url", name: "Family" };
const WASTE: CalendarEntry = { id: "b".repeat(32), kind: "file", name: "Waste" };
const NETWORK: { readonly ok: false; readonly problem: Problem } = {
  ok: false,
  problem: { kind: "network" },
};
const NETWORK_SAY = { key: "web.error.network" };

/**
 * A server that has one calendar and stores another.
 * @param answers what differs
 * @returns the calls
 */
function server(
  answers: {
    call?: Result<unknown>;
    state?: typeof NETWORK;
    save?: typeof NETWORK;
    startError?: string;
    /** The list is saved, but the answer is lost. */
    lost?: boolean;
  } = {},
) {
  let settings = { ...DEFAULT_SETTINGS, calendarList: [WASTE] };
  return {
    call: vi.fn<ListApi["call"]>(
      async () => answers.call ?? { ok: true, value: { ok: true, entry: FAMILY, upcoming: 3 } },
    ),
    state: vi.fn(async () => answers.state ?? { ok: true as const, value: { settings } as PageState }),
    saveSettings: vi.fn<ListApi["saveSettings"]>(async (change) => {
      if (answers.lost) settings = { ...settings, ...change };
      if (answers.lost || answers.save) return NETWORK;
      return { ok: true, value: { changed: [], shown: null, startError: answers.startError ?? null } };
    }),
  };
}

describe("addCalendar", () => {
  it("stores the calendar, then saves the newest list with it and nothing else", async () => {
    const api = server();
    expect(await addCalendar(api, "calendar:add", ["https://a.example/", []])).toEqual({
      ok: true,
      say: null,
      upcoming: 3,
    });
    expect(api.call.mock.calls).toEqual([["calendar:add", ["https://a.example/", []]]]);
    expect(api.saveSettings.mock.calls).toEqual([[{ calendarList: [WASTE, FAMILY] }]]);
  });

  it.each([
    ["a failed call", NETWORK, NETWORK_SAY],
    ["an unreadable answer", { ok: true, value: "?" }, { key: "web.error.refused" }],
    [
      "a refusal",
      { ok: true, value: { ok: false, reason: "not-calendar" } },
      { key: "calendar.notCalendar" },
    ],
  ] satisfies [string, Result<unknown>, unknown][])("saves nothing after %s", async (_name, call, say) => {
    const api = server({ call });
    expect(await addCalendar(api, "calendar:import", [])).toEqual({ ok: false, say });
    expect(api.saveSettings).not.toHaveBeenCalled();
  });

  it("deletes the stored calendar again when the list was not saved", async () => {
    const api = server({ save: NETWORK });
    expect(await addCalendar(api, "calendar:add", [])).toEqual({ ok: false, say: NETWORK_SAY });
    expect(api.call).toHaveBeenLastCalledWith("calendar:remove", [FAMILY.id]);
  });

  it("deletes nothing while it does not know the list", async () => {
    const api = server({ state: NETWORK });
    expect(await addCalendar(api, "calendar:add", [])).toEqual({ ok: false, say: NETWORK_SAY });
    expect(api.call).toHaveBeenCalledTimes(1);
  });

  it("keeps the calendar when the list was saved and only the answer was lost", async () => {
    const api = server({ lost: true });
    expect(await addCalendar(api, "calendar:add", [])).toEqual({ ok: true, say: null, upcoming: 3 });
    expect(api.call).toHaveBeenCalledTimes(1);
  });

  it("says when the card could not start with the new list", async () => {
    const outcome = await addCalendar(server({ startError: "no page" }), "calendar:add", []);
    expect(outcome).toMatchObject({ ok: true, say: { params: { reason: "no page" } } });
  });
});

describe("removeCalendar", () => {
  it("saves the list without it, then deletes what is stored", async () => {
    const api = server({ startError: "an empty list" });
    expect(await removeCalendar(api, WASTE.id)).toEqual({ ok: true, say: { key: "calendar.noneLeft" } });
    expect(api.saveSettings.mock.calls).toEqual([[{ calendarList: [] }]]);
    expect(api.call.mock.calls).toEqual([["calendar:remove", [WASTE.id]]]);
    expect(api.saveSettings.mock.invocationCallOrder[0]).toBeLessThan(api.call.mock.invocationCallOrder[0]!);
  });

  it("says nothing about the others, only when the card could not start with them", async () => {
    expect(await removeCalendar(server(), FAMILY.id)).toEqual({ ok: true, say: null });
    const failed = await removeCalendar(server({ startError: "no page" }), FAMILY.id);
    expect(failed).toMatchObject({ ok: true, say: { params: { reason: "no page" } } });
  });

  it("deletes nothing while the list still has it", async () => {
    const api = server({ save: NETWORK });
    expect(await removeCalendar(api, WASTE.id)).toEqual({ ok: false, say: NETWORK_SAY });
    expect(api.call).not.toHaveBeenCalled();
  });

  it("says when what is stored could not be deleted", async () => {
    expect(await removeCalendar(server({ call: NETWORK }), WASTE.id)).toEqual({
      ok: false,
      say: NETWORK_SAY,
    });
  });
});
