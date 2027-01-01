import { describe, expect, it, vi } from "vitest";
import type { FetchInit, FetchLike, FetchResponse } from "../../../core/http";
import { unreadBody } from "../../../testUtils";
import type * as Reader from "../ics/calendar";
import { CalendarApiError, fetchCalendar, readCalendar } from "./api";

const reader = vi.hoisted(() => ({ parse: null as (() => never) | null }));
vi.mock("../ics/calendar", async (importOriginal) => {
  const real = await importOriginal<typeof Reader>();
  return { ...real, parseCalendar: (text: string) => (reader.parse ?? (() => real.parseCalendar(text)))() };
});

const ADDRESS = "https://example.org/private-KEY/basic.ics";
const TEXT = "BEGIN:VCALENDAR\r\nX-WR-CALNAME:Bins\r\nEND:VCALENDAR\r\n";

function response(
  status: number,
  body: string | Error = TEXT,
  headers: Record<string, string> = {},
): FetchResponse {
  return {
    ok: status < 300,
    status,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    json: () => Promise.reject(new Error("json() must not be used")),
    arrayBuffer: () =>
      body instanceof Error
        ? Promise.reject(body)
        : Promise.resolve(new TextEncoder().encode(body).buffer as ArrayBuffer),
  };
}
async function failure(promise: Promise<unknown>): Promise<CalendarApiError> {
  const error = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  if (!(error instanceof CalendarApiError)) throw new Error("expected a CalendarApiError");
  expect(error.message).not.toMatch(/KEY|example/);
  return error;
}

// A request without an answer that ends with its signal.
const untilAborted: FetchLike = (_url, init) =>
  new Promise((_resolve, reject) => {
    init.signal.addEventListener("abort", () => reject(new Error("aborted")));
  });

// Why a text is refused, "none" when it is not.
const kindOf = (text: string): string => {
  try {
    readCalendar(text);
  } catch (error) {
    return (error as CalendarApiError).kind;
  }
  return "none";
};

describe("fetchCalendar", () => {
  it("asks once, without credentials, and reads the answer", async () => {
    const requests: { url: string; init: FetchInit }[] = [];
    const fetchFn: FetchLike = (url, init) => {
      requests.push({ url, init });
      return Promise.resolve(response(200));
    };
    await expect(fetchCalendar(fetchFn, ADDRESS)).resolves.toMatchObject({ name: "Bins" });
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe(ADDRESS);
    expect(requests[0]?.init.redirect).toBe("follow");
    expect(requests[0]?.init.headers).toEqual({
      "User-Agent": "Glimmer",
      Accept: expect.stringContaining("text/calendar") as unknown,
    });
  });

  it("gives up after 15 seconds", async () => {
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
    const asked = failure(fetchCalendar(untilAborted, ADDRESS));
    expect(timeout).toHaveBeenCalledWith(15_000);
    timeout.mockRestore();
    limit.abort();
    expect((await asked).kind).toBe("network");
  });

  it("ends the request with the signal of the run", async () => {
    const abort = new AbortController();
    const asked = failure(fetchCalendar(untilAborted, ADDRESS, abort.signal));
    abort.abort();
    expect((await asked).kind).toBe("network");
  });

  it.each([
    [199, "http"],
    [300, "http"],
    [304, "http"],
    [404, "http"],
    [429, "rate"],
    [500, "http"],
  ])("HTTP %i is a failure of the kind %s", async (status, kind) => {
    expect(await failure(fetchCalendar(() => Promise.resolve(response(status)), ADDRESS))).toMatchObject({
      kind,
      status,
    });
  });

  it("releases the body of a refused answer", async () => {
    const refused = unreadBody(response(403));
    await failure(fetchCalendar(() => Promise.resolve(refused.response), ADDRESS));
    expect(refused.released()).toBe(1);
  });

  it("tells no answer, a dropped one, a large one and a page apart", async () => {
    const offline = Object.assign(new Error(`connect ${ADDRESS}`), { code: "ECONNREFUSED" });
    expect(await failure(fetchCalendar(() => Promise.reject(offline), ADDRESS))).toMatchObject({
      kind: "network",
      causeCode: "ECONNREFUSED",
    });
    const kind = async (answer: FetchResponse) =>
      (await failure(fetchCalendar(() => Promise.resolve(answer), ADDRESS))).kind;
    await expect(kind(response(200, new Error("dropped")))).resolves.toBe("network");
    await expect(kind(response(200, TEXT, { "content-length": "9000000" }))).resolves.toBe("too-large");
    await expect(kind(response(200, "<html>Please log in</html>"))).resolves.toBe("shape");
  });
});

describe("readCalendar", () => {
  it("passes a bug of the reader on instead of calling the text no calendar", () => {
    reader.parse = () => {
      throw new TypeError("bug");
    };
    try {
      expect(() => readCalendar(TEXT)).toThrow(TypeError);
    } finally {
      reader.parse = null;
    }
  });

  it("tells a text that is no calendar from one with too many events", () => {
    expect(kindOf("")).toBe("shape");
    const event = "BEGIN:VEVENT\nDTSTART:20260101\nEND:VEVENT\n";
    expect(kindOf(`BEGIN:VCALENDAR\n${event.repeat(50_001)}END:VCALENDAR`)).toBe("too-large");
  });
});
