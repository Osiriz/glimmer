import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IpcChannel } from "../../../shared/ipc";
import { type AppSettings, DEFAULT_SETTINGS } from "../../../shared/settings";
import type { FormParts } from "../../../sourcekit/form/formParts";
import type { CalendarEntry } from "../model";
import { ownCalendars } from "./ownCalendars";

const FAMILY: CalendarEntry = { id: "a".repeat(32), kind: "url", name: "Family" };
const WASTE: CalendarEntry = { id: "b".repeat(32), kind: "file", name: "Waste" };
const ADDRESS = "https://a.example/c.ics";

const answer = vi.fn<(channel: IpcChannel, args: readonly unknown[]) => unknown>();

// The list in the settings of a form that already has one calendar. Null from `answer` stands for a failed call.
function setup() {
  const draft: AppSettings = { ...DEFAULT_SETTINGS, calendarList: [FAMILY] };
  const parts = {
    draft,
    ask: vi.fn((channel: IpcChannel, args: readonly unknown[]) => {
      const value = answer(channel, args);
      return Promise.resolve(value === null ? { ok: false, text: "no answer" } : { ok: true, value });
    }),
    set: vi.fn((key: keyof AppSettings, value: unknown) => void Object.assign(draft, { [key]: value })),
  };
  return { draft, parts, store: ownCalendars(parts as unknown as Pick<FormParts, "draft" | "ask" | "set">) };
}

beforeEach(() => vi.resetAllMocks());

describe("adding a calendar", () => {
  it("hands it to the main process with the ids that are listed, and lists it", async () => {
    answer.mockReturnValue({ ok: true, entry: WASTE, upcoming: 3 });
    const { store } = setup();
    expect(await store.add("calendar:import", ["waste.ics", "text"])).toEqual({
      ok: true,
      text: "",
      upcoming: 3,
    });
    expect(answer).toHaveBeenCalledWith("calendar:import", ["waste.ics", "text", [FAMILY.id]]);
    expect(store.list()).toEqual([FAMILY, WASTE]);
  });

  it("keeps what was removed while the answer was on its way off the list", async () => {
    const { draft, store } = setup();
    answer.mockImplementation(() => {
      draft.calendarList = [];
      return { ok: true, entry: WASTE, upcoming: 0 };
    });
    await store.add("calendar:add", [ADDRESS]);
    expect(store.list()).toEqual([WASTE]);
  });

  it.each([
    ["the call fails", null],
    ["the calendar is refused", { ok: false, reason: "not-calendar" }],
  ])("lists nothing and says why when %s", async (_name, value) => {
    answer.mockReturnValue(value);
    const { parts, store } = setup();
    expect(await store.add("calendar:add", [ADDRESS])).toEqual({
      ok: false,
      text: expect.stringMatching(/\S/) as string,
    });
    expect(parts.set).not.toHaveBeenCalled();
  });
});

describe("removing a calendar", () => {
  it("takes it off the list before its address is deleted", async () => {
    const { draft, parts, store } = setup();
    draft.calendarList = [FAMILY, WASTE];
    expect(await store.remove(FAMILY.id)).toEqual({ ok: true, text: "" });
    expect(store.list()).toEqual([WASTE]);
    expect(answer).toHaveBeenCalledWith("calendar:remove", [FAMILY.id]);
    expect(parts.set.mock.invocationCallOrder[0]).toBeLessThan(parts.ask.mock.invocationCallOrder[0]!);
  });

  it("says why the address could not be deleted", async () => {
    answer.mockReturnValue(null);
    const { store } = setup();
    expect(await store.remove(FAMILY.id)).toEqual({ ok: false, text: "no answer" });
    expect(store.list()).toEqual([]);
  });
});

it("has nothing more to do after a change: the settings are saved already", async () => {
  await expect(setup().store.changed("", false)).resolves.toBeUndefined();
});
