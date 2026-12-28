import { describe, expect, it, vi } from "vitest";
import type { FetchLike, FetchResponse } from "../../../core/http";
import {
  CALENDAR_FILE_MAX_BYTES,
  CALENDAR_MAX,
  CALENDAR_NAME_MAX_LENGTH,
  CalendarAddedSchema,
} from "../model";
import { addAddress, addFile } from "./add";
import type { AddDeps } from "./add";
import type { StoredCalendar } from "./store";

const ADDRESS = "https://www.example.org/private-KEY/basic.ics";
const NOW = Date.UTC(2026, 11, 25, 9);

function calendar(name: string | null, days: string[] = []): string {
  const events = days.map(
    (day) => `BEGIN:VEVENT\r\nUID:${day}\r\nDTSTART;VALUE=DATE:${day}\r\nEND:VEVENT\r\n`,
  );
  return `BEGIN:VCALENDAR\r\n${name === null ? "" : `X-WR-CALNAME:${name}\r\n`}${events.join("")}END:VCALENDAR\r\n`;
}

function setup(body: string | Error = calendar("Bins", ["20261226", "20270102", "20200101"]), status = 200) {
  const stored = new Map<string, StoredCalendar>();
  const requested: string[] = [];
  const reports: string[] = [];
  const response: FetchResponse = {
    ok: status < 300,
    status,
    headers: { get: () => null },
    json: () => Promise.reject(new Error("json() must not be used")),
    arrayBuffer: () => Promise.resolve(new TextEncoder().encode(String(body)).buffer as ArrayBuffer),
  };
  const fetchFn: FetchLike = (url) => {
    requested.push(url);
    return body instanceof Error ? Promise.reject(body) : Promise.resolve(response);
  };
  const store = {
    add: vi.fn((entry: StoredCalendar): Promise<string | null> => {
      const id = String(stored.size).padStart(32, "0");
      stored.set(id, entry);
      return Promise.resolve(id);
    }),
    load: (id: string) => Promise.resolve(stored.get(id) ?? null),
  };
  const deps: AddDeps = {
    fetchFn,
    store,
    onFailure: (report) => reports.push(report),
    now: () => NOW,
    zone: () => "Europe/Berlin",
  };
  return { deps, store, stored, requested, reports };
}
const reasonOf = (answer: unknown): string => {
  const added = CalendarAddedSchema.parse(answer);
  return added.ok ? "added" : added.reason;
};

describe("addAddress", () => {
  it("checks the address, stores it and answers without it", async () => {
    const s = setup();
    const added = CalendarAddedSchema.parse(
      await addAddress(s.deps, "webcal://www.example.org/private-KEY/basic.ics", []),
    );
    expect(s.requested).toEqual([ADDRESS]);
    expect([...s.stored.values()]).toEqual([{ kind: "url", content: ADDRESS }]);
    // The event of 2020 is over.
    expect(added).toMatchObject({ ok: true, entry: { kind: "url", name: "Bins" }, upcoming: 2 });
    expect(JSON.stringify(added)).not.toContain("KEY");
  });

  it("falls back to the host for the name, never to the path", async () => {
    const added = await addAddress(setup(calendar(null)).deps, ADDRESS, []);
    expect(added).toMatchObject({ ok: true, entry: { name: "example.org" }, upcoming: 0 });
  });

  it("takes only a leading www. off the host", async () => {
    const added = await addAddress(setup(calendar(null)).deps, "https://dav.www.example.org/a.ics", []);
    expect(added).toMatchObject({ entry: { name: "dav.www.example.org" } });
  });

  it("asks nothing for an address that is none", async () => {
    const s = setup();
    expect(reasonOf(await addAddress(s.deps, "example.org", []))).toBe("invalid-url");
    expect(s.requested).toEqual([]);
  });

  it.each([
    [new Error(ADDRESS), 200, "unreachable"],
    ["", 404, "http-error"],
    ["", 429, "http-error"],
    ["<html></html>", 200, "not-calendar"],
    [" ".repeat(8 * CALENDAR_FILE_MAX_BYTES), 200, "too-large"],
  ])("stores nothing after a failure (%#)", async (body, status, reason) => {
    const s = setup(body, status);
    expect(reasonOf(await addAddress(s.deps, ADDRESS, []))).toBe(reason);
    expect(s.store.add).not.toHaveBeenCalled();
    expect(s.reports).toHaveLength(1);
    expect(s.reports[0]).not.toMatch(/KEY|example/);
  });

  it("refuses an address that is in the list, but not one that was removed from it", async () => {
    const s = setup();
    await addAddress(s.deps, ADDRESS, []);
    const [id = ""] = s.stored.keys();
    expect(reasonOf(await addAddress(s.deps, ADDRESS, [id]))).toBe("duplicate");
    expect(reasonOf(await addAddress(s.deps, `${ADDRESS}?other`, [id, "f".repeat(32)]))).toBe("added");
    expect(reasonOf(await addAddress(s.deps, ADDRESS, []))).toBe("added");
  });

  it("refuses more than the list or the store can hold", async () => {
    const s = setup();
    const listed = Array.from({ length: CALENDAR_MAX }, (_, index) => String(index).repeat(32));
    expect(reasonOf(await addAddress(s.deps, ADDRESS, listed))).toBe("full");
    expect(s.requested).toEqual([]);
    s.store.add.mockResolvedValueOnce(null);
    expect(reasonOf(await addAddress(s.deps, ADDRESS, []))).toBe("full");
  });
});

describe("addFile", () => {
  it("makes one readable line of the name of the file", async () => {
    const added = await addFile(setup().deps, "a\u202Eb\n\u0007.ics", calendar(null), []);
    expect(added).toMatchObject({ ok: true, entry: { name: "a b" } });
  });

  it("stores the text and asks nobody", async () => {
    const s = setup();
    const text = calendar(null, ["20261226"]);
    await expect(addFile(s.deps, "Waste 2027.ics", text, [])).resolves.toMatchObject({
      ok: true,
      entry: { kind: "file", name: "Waste 2027" },
      upcoming: 1,
    });
    expect([...s.stored.values()]).toEqual([{ kind: "file", content: text }]);
    expect(s.requested).toEqual([]);
  });

  it.each(["", ".ics", "   .ics"])("always finds a name (%j)", async (fileName) => {
    const added = CalendarAddedSchema.parse(await addFile(setup().deps, fileName, calendar(null), []));
    expect(added.ok && added.entry.name.length).toBeGreaterThan(0);
  });

  it("takes only the ending off the name of the file", async () => {
    const added = await addFile(setup().deps, "Team.Berlin 2027.ics", calendar(null), []);
    expect(added).toMatchObject({ entry: { name: "Team.Berlin 2027" } });
  });

  it("cuts a long name", async () => {
    const added = CalendarAddedSchema.parse(
      await addFile(setup().deps, "a.ics", calendar("n".repeat(500)), []),
    );
    expect(added.ok && added.entry.name).toHaveLength(CALENDAR_NAME_MAX_LENGTH);
  });

  it("refuses a text that is no calendar and one that is stored already", async () => {
    const s = setup();
    expect(reasonOf(await addFile(s.deps, "a.ics", "hello", []))).toBe("not-calendar");
    await addFile(s.deps, "a.ics", calendar(null), []);
    expect(reasonOf(await addFile(s.deps, "b.ics", calendar(null), [...s.stored.keys()]))).toBe("duplicate");
  });

  it("treats a bug of the reader like a text it cannot read", async () => {
    const s = setup();
    const broken = { ...s.deps, onFailure: vi.fn() };
    // Not a text: the reader throws a TypeError.
    expect(reasonOf(await addFile(broken, "a.ics", null as never, []))).toBe("not-calendar");
    expect(broken.onFailure).toHaveBeenCalledTimes(1);
  });
});
