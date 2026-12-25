import { describe, expect, it, vi } from "vitest";
import { isMessageKey } from "../../shared/i18n/messages";
import { calendarRejectText, readCalendarFile } from "./addCalendar";
import { CALENDAR_FILE_MAX_BYTES, CALENDAR_MAX, CALENDAR_REJECT_REASONS } from "./model";

describe("calendarRejectText", () => {
  it("has a text of its own for every reason", () => {
    const keys = CALENDAR_REJECT_REASONS.map((reason) => calendarRejectText(reason).key);
    for (const key of keys) expect(isMessageKey(key)).toBe(true);
    expect(new Set(keys).size).toBe(CALENDAR_REJECT_REASONS.length);
  });

  it("names the limit of the list, and only there", () => {
    expect(calendarRejectText("full").params).toEqual({ max: CALENDAR_MAX });
    expect(calendarRejectText("duplicate")).not.toHaveProperty("params");
  });
});

// A file that was moved since it was picked.
const gone = (): Promise<ArrayBuffer> => Promise.reject(new Error("C:/secret/a.ics is gone"));

describe("readCalendarFile", () => {
  it("reads the name and the text", async () => {
    const file = new File(["SUMMARY:Müll"], "waste.ics");
    expect(await readCalendarFile(file)).toEqual({ ok: true, name: "waste.ics", text: "SUMMARY:Müll" });
  });

  it("cuts a very long name", async () => {
    const read = await readCalendarFile(new File([""], "x".repeat(300)));
    expect(read.ok && read.name).toHaveLength(260);
  });

  it("refuses a file above the limit without reading it, and takes one of the limit", async () => {
    const arrayBuffer = vi.fn(async () => new ArrayBuffer(0));
    const refused = await readCalendarFile({ name: "a", size: CALENDAR_FILE_MAX_BYTES + 1, arrayBuffer });
    expect(refused).toEqual({ ok: false, say: { key: "calendar.fileTooLarge" } });
    expect(arrayBuffer).not.toHaveBeenCalled();
    expect((await readCalendarFile({ name: "a", size: CALENDAR_FILE_MAX_BYTES, arrayBuffer })).ok).toBe(true);
  });

  it("says so when the file is gone", async () => {
    expect(await readCalendarFile({ name: "a", size: 1, arrayBuffer: gone })).toEqual({
      ok: false,
      say: { key: "calendar.fileUnreadable" },
    });
  });
});
