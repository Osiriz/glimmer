/**
 * Server-sent events for the configuration page: the page opens one connection and
 * learns at once when the state changed, so that two browsers show the same thing. An event only says *what*
 * changed; the page asks for the details itself, so no secret and no settings travel through here. The exceptions are
 * `regions` and `transfer`: they come with every picture, so they carry their few numbers (sizes, times, rectangles).
 *
 * Behind a reverse proxy the stream needs `Cache-Control: no-cache`, `X-Accel-Buffering: no` (Nginx would buffer it
 * otherwise) and a heartbeat comment every 15 s so that no proxy closes an idle connection.
 */

import { PROTECTION_HEADERS } from "./requestGuard";

/** The events of the page. */
export type PageEvent = "state" | "display" | "frame" | "status" | "regions" | "transfer";

/** The part of a response the hub writes to. */
export interface EventStream {
  writeHead(status: number, headers: Record<string, string>): unknown;
  write(chunk: string): unknown;
  end(): unknown;
  on(event: "close", listener: () => void): unknown;
}

/** How often an idle stream gets a comment line. */
export const HEARTBEAT_MS = 15_000;

/** How many pages may listen at once; more are refused (a runaway page must not exhaust the sockets). */
export const MAX_LISTENERS = 16;

/** The open streams. */
export class EventHub {
  /** The streams and the login each belongs to. */
  private readonly streams = new Map<EventStream, string>();
  private timer: ReturnType<typeof setInterval> | null = null;

  /** @returns how many pages listen */
  get size(): number {
    return this.streams.size;
  }

  /**
   * Let a page listen.
   * @param stream the response of the request
   * @param session the login of the page
   * @returns false when too many pages listen already (nothing was written)
   */
  subscribe(stream: EventStream, session: string): boolean {
    if (this.streams.size >= MAX_LISTENERS) return false;
    stream.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
      ...PROTECTION_HEADERS,
      Connection: "keep-alive",
    });
    // The page reconnects after three seconds, and the first line makes proxies pass the headers on.
    stream.write("retry: 3000\n\n");
    this.streams.set(stream, session);
    stream.on("close", () => this.drop(stream));
    this.timer ??= setInterval(() => this.broadcast(": heartbeat\n\n"), HEARTBEAT_MS);
    return true;
  }

  /**
   * Tell every page that something changed.
   * @param event what changed
   * @param data the numbers of a `regions` or `transfer` event
   */
  publish(event: PageEvent, data: object = {}): void {
    this.broadcast(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  /**
   * End the streams of a login that is over: its pages must learn nothing any more.
   * @param session the login
   */
  endSession(session: string): void {
    for (const [stream, owner] of this.streams) {
      if (owner !== session) continue;
      stream.end();
      this.drop(stream);
    }
  }

  /** End every stream (the server stops). */
  close(): void {
    for (const stream of this.streams.keys()) stream.end();
    this.streams.clear();
    this.stopTimer();
  }

  /**
   * Write to every stream; one that fails is dropped.
   * @param text the text of the event
   */
  private broadcast(text: string): void {
    for (const stream of this.streams.keys()) {
      try {
        stream.write(text);
      } catch {
        this.drop(stream);
      }
    }
  }

  /**
   * Forget a stream.
   * @param stream the stream
   */
  private drop(stream: EventStream): void {
    this.streams.delete(stream);
    if (this.streams.size === 0) this.stopTimer();
  }

  /** Stop the heartbeat. */
  private stopTimer(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }
}
