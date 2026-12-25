import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../../../src/shared/settings";
import { CALENDAR_MAX } from "../../../../src/sources/calendar/model";
import { checkCalendar, checkCalendarAddress } from "./check";

describe("checkCalendar", () => {
  it("sends the look and never the list, which is saved on its own", () => {
    const { calendarTheme, calendarUseAppColors, calendarHue, calendarHue2 } = DEFAULT_SETTINGS;
    expect(checkCalendar(DEFAULT_SETTINGS, 1)).toEqual({
      ok: true,
      patch: { calendarTheme, calendarUseAppColors, calendarHue, calendarHue2 },
      secrets: [],
    });
  });

  it("asks for a calendar when there is none", () => {
    expect(checkCalendar(DEFAULT_SETTINGS, 0)).toEqual({
      ok: false,
      errors: { calendarList: "calendar.empty" },
    });
  });
});

describe("checkCalendarAddress", () => {
  it("normalizes an address", () => {
    expect(checkCalendarAddress(" webcal://example.com/a.ics#x ", CALENDAR_MAX - 1)).toEqual({
      ok: true,
      url: "https://example.com/a.ics",
    });
  });

  it("refuses what is no address, and everything when the list is full", () => {
    expect(checkCalendarAddress("nope", 0)).toEqual({ ok: false, say: { key: "calendar.invalidUrl" } });
    expect(checkCalendarAddress("https://example.com/", CALENDAR_MAX)).toEqual({
      ok: false,
      say: { key: "calendar.listFull", params: { max: CALENDAR_MAX } },
    });
  });
});
