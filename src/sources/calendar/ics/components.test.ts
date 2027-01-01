import { describe, expect, it } from "vitest";
import { firstValueOf, MAX_EVENTS, readComponents } from "./components";
import { CalendarParseError } from "./types";
import type { CalendarParseErrorKind } from "./types";

const calendar = (...lines: string[]): string =>
  ["BEGIN:VCALENDAR", ...lines, "END:VCALENDAR", ""].join("\r\n");
const titles = (text: string): string[] =>
  readComponents(text).events.map((event) => firstValueOf(event, "SUMMARY"));

function failureOf(text: string): CalendarParseErrorKind {
  try {
    readComponents(text);
  } catch (error) {
    if (error instanceof CalendarParseError) return error.kind;
    throw error;
  }
  throw new Error("Expected the text to be refused.");
}

const openEvent = (title: string, ...inside: string[]) => ["BEGIN:VEVENT", `SUMMARY:${title}`, ...inside];

describe("readComponents", () => {
  it("reads the name of the calendar, the one of most programs first", () => {
    expect(readComponents(calendar("NAME:New", "X-WR-CALNAME: Müll\\, Papier ")).name).toBe("Müll, Papier");
    expect(readComponents(calendar("NAME;LANGUAGE=en:Waste", "NAME:Second")).name).toBe("Waste");
    expect(readComponents(calendar("X-WR-CALNAME: ", "VERSION:2.0")).name).toBeNull();
  });

  it("takes only the name of the calendar itself", () => {
    expect(readComponents(calendar("BEGIN:VTODO", "NAME:No", "END:VTODO")).name).toBeNull();
  });

  it("accepts a calendar without events and names in any case", () => {
    expect(readComponents(calendar())).toEqual({ name: null, events: [], zones: [] });
    expect(titles("begin:vcalendar\nBegin:vEvent\nsummary:a\nend:vevent\nend:vcalendar")).toEqual(["a"]);
    expect(titles(calendar("BEGIN: VEVENT ", "SUMMARY:a", "END: VEVENT "))).toEqual(["a"]);
  });

  it("keeps the lines that matter, repeated ones together", () => {
    const [event] = readComponents(
      calendar("BEGIN:VEVENT", "EXDATE:1", "DESCRIPTION:x", "SUMMARY", "EXDATE:2", "END:VEVENT"),
    ).events;
    expect([...(event?.keys() ?? [])]).toEqual(["EXDATE"]);
    expect(event?.get("EXDATE")?.map(({ value }) => value)).toEqual(["1", "2"]);
    expect(event && firstValueOf(event, "UID")).toBe("");
  });

  it("does not mix an alarm, a task or a journal into an event", () => {
    const text = calendar(
      "BEGIN:VTODO",
      "SUMMARY:task",
      "BEGIN:VEVENT",
      "SUMMARY:inside a task",
      "END:VEVENT",
      "END:VTODO",
      "BEGIN:VEVENT",
      "BEGIN:VALARM",
      "SUMMARY:alarm",
      "END:VALARM",
      "SUMMARY:event",
      "END:VEVENT",
      "BEGIN:VJOURNAL",
      "SUMMARY:journal",
      "END:VJOURNAL",
    );
    expect(titles(text)).toEqual(["event"]);
  });

  it("closes what was left open inside an event and drops an event that never ends", () => {
    const text = calendar(
      ...openEvent("open alarm", "BEGIN:VALARM"),
      "END:VEVENT",
      ...openEvent("never closed"),
      ...openEvent("fine"),
      "END:VEVENT",
      "END:VEVENT",
      "END:NOTHING",
      ...openEvent("at the end"),
    );
    expect(titles(text)).toEqual(["open alarm", "fine"]);
  });

  it("reads several calendars in one file", () => {
    const one = calendar("BEGIN:VEVENT", "SUMMARY:a", "END:VEVENT");
    expect(titles(one + one)).toEqual(["a", "a"]);
  });

  it("reads time zones with their parts", () => {
    const text = calendar(
      "BEGIN:VTIMEZONE",
      "TZID: Somewhere ",
      "BEGIN:DAYLIGHT",
      "TZOFFSETTO:+0200",
      "END:DAYLIGHT",
      "BEGIN:STANDARD",
      "TZOFFSETTO:+0100",
      "TZNAME:CET",
      "END:STANDARD",
      "END:VTIMEZONE",
      "BEGIN:VTIMEZONE",
      "TZID:Empty",
      "END:VTIMEZONE",
    );
    const zones = readComponents(text).zones.map(({ id, observances }) => [
      id,
      observances.map((part) => firstValueOf(part, "TZOFFSETTO")),
    ]);
    expect(zones).toEqual([
      ["Somewhere", ["+0200", "+0100"]],
      ["Empty", []],
    ]);
  });

  it("refuses what is no calendar", () => {
    for (const text of [
      "",
      "<!DOCTYPE html><html></html>",
      "BEGIN:VCARD\nEND:VCARD",
      "BEGIN:VEVENT\nEND:VEVENT",
      // Inside of something else it is no calendar either.
      "BEGIN:VCARD\nBEGIN:VCALENDAR\nEND:VCALENDAR\nEND:VCARD",
    ]) {
      expect(failureOf(text)).toBe("not-calendar");
    }
    expect(failureOf('BEGIN;X="VCALENDAR:')).toBe("not-calendar");
  });

  it("finds no calendar in one that stands inside something else, also with an event", () => {
    const text = "BEGIN:VCARD\nBEGIN:VCALENDAR\nBEGIN:VEVENT\nEND:VEVENT\nEND:VCALENDAR\nEND:VCARD";
    expect(failureOf(text)).toBe("not-calendar");
  });

  it("counts only the events of the calendar against the limit", () => {
    const passedOver = calendar("BEGIN:VTODO", ...Array<string>(MAX_EVENTS + 1).fill("BEGIN:VEVENT"));
    expect(readComponents(passedOver).events).toEqual([]);
  });

  it("refuses more events than any calendar has", () => {
    expect(readComponents(calendar(...Array<string>(MAX_EVENTS).fill("BEGIN:VEVENT"))).events).toEqual([]);
    expect(failureOf(calendar(...Array<string>(MAX_EVENTS + 1).fill("BEGIN:VEVENT")))).toBe(
      "too-many-events",
    );
  });
});
