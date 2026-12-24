import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventHub, HEARTBEAT_MS, MAX_LISTENERS } from "./eventHub";
import type { EventStream } from "./eventHub";

/**
 * A stream that records what is written to it.
 * @returns the stream and its record
 */
function stream() {
  const written: string[] = [];
  const closers: (() => void)[] = [];
  const fake = {
    headers: {} as Record<string, string>,
    ended: false,
    failWrites: false,
    written,
    writeHead: vi.fn((_status: number, headers: Record<string, string>) => {
      fake.headers = headers;
    }),
    write: vi.fn((chunk: string) => {
      if (fake.failWrites) throw new Error("EPIPE");
      written.push(chunk);
    }),
    end: vi.fn(() => {
      fake.ended = true;
    }),
    on: vi.fn((_event: "close", listener: () => void) => {
      closers.push(listener);
    }),
    hangUp: () => closers.forEach((listener) => listener()),
  };
  return fake satisfies EventStream & Record<string, unknown>;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("EventHub", () => {
  it("sends the numbers of a transfer along", () => {
    const hub = new EventHub();
    const page = stream();
    hub.subscribe(page);
    hub.publish("transfer", { bytes: 6 });
    expect(page.written.at(-1)).toBe('event: transfer\ndata: {"bytes":6}\n\n');
    hub.close();
  });

  it("answers with the headers a proxy needs and a first line", () => {
    const hub = new EventHub();
    const page = stream();
    expect(hub.subscribe(page)).toBe(true);
    expect(page.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
    expect(page.headers["Content-Type"]).toContain("text/event-stream");
    expect(page.headers["Cache-Control"]).toContain("no-cache");
    expect(page.headers["X-Accel-Buffering"]).toBe("no");
    expect(page.headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(page.headers["Cross-Origin-Resource-Policy"]).toBe("same-origin");
    expect(page.headers.Connection).toBe("keep-alive");
    expect(page.written[0]).toBe("retry: 3000\n\n");
    hub.close();
  });

  it("tells every page what changed, without any data", () => {
    const hub = new EventHub();
    const [one, two] = [stream(), stream()];
    hub.subscribe(one);
    hub.subscribe(two);
    hub.publish("state");
    expect(one.written.at(-1)).toBe("event: state\ndata: {}\n\n");
    expect(two.written.at(-1)).toBe("event: state\ndata: {}\n\n");
    hub.close();
  });

  it("sends a heartbeat every 15 seconds while a page listens, and stops when none does", () => {
    const hub = new EventHub();
    const page = stream();
    hub.subscribe(page);
    vi.advanceTimersByTime(HEARTBEAT_MS * 2);
    expect(page.written.filter((chunk) => chunk.startsWith(": heartbeat"))).toHaveLength(2);
    page.hangUp();
    expect(hub.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps the heartbeat running for the pages that stay when one hangs up", () => {
    const hub = new EventHub();
    const [leaving, staying] = [stream(), stream()];
    hub.subscribe(leaving);
    hub.subscribe(staying);
    leaving.hangUp();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(HEARTBEAT_MS);
    expect(staying.written.filter((chunk) => chunk.startsWith(": heartbeat"))).toHaveLength(1);
    hub.close();
  });

  it("shares one timer between pages", () => {
    const hub = new EventHub();
    hub.subscribe(stream());
    hub.subscribe(stream());
    expect(vi.getTimerCount()).toBe(1);
    hub.close();
  });

  it("refuses a page beyond the limit without writing to it", () => {
    const hub = new EventHub();
    for (let i = 0; i < MAX_LISTENERS; i++) expect(hub.subscribe(stream())).toBe(true);
    const extra = stream();
    expect(hub.subscribe(extra)).toBe(false);
    expect(extra.writeHead).not.toHaveBeenCalled();
    hub.close();
  });

  it("drops a page whose connection broke and keeps the others", () => {
    const hub = new EventHub();
    const [broken, fine] = [stream(), stream()];
    hub.subscribe(broken);
    hub.subscribe(fine);
    broken.failWrites = true;
    hub.publish("frame");
    expect(hub.size).toBe(1);
    expect(fine.written.at(-1)).toContain("event: frame");
    hub.close();
  });

  it("ends every stream on close and has no timer left", () => {
    const hub = new EventHub();
    const page = stream();
    hub.subscribe(page);
    hub.close();
    expect(page.ended).toBe(true);
    expect(hub.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    hub.close();
  });
});
