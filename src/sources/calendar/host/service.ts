/**
 * Reads the calendars of the list and publishes a new card whenever the next events changed.
 *
 * Resource budget (the app runs permanently):
 *  - Nothing runs while the mode is inactive (stop() cancels every timer and in-flight request).
 *  - Every address has its own timer and is asked once every 15 minutes (CALENDAR_POLL_INTERVAL_MS); a file is read
 *    from the store once.
 *  - The first card waits until every calendar answered (or failed) once, so a start paints the screen once.
 *  - Between the requests the card is made again when an event begins or ends and at midnight. Unchanged cards are not
 *    published, so the display is not touched.
 *  - What was read survives stop()/start() (the Content Source Switcher leaves and re-enters the mode every few minutes,
 *    D25): an address asked less than 15 minutes ago is not asked again and shows at once.
 *  - A failing calendar keeps its last events; the retry backs off up to the poll interval (an HTTP 429 waits longer).
 *
 * Logs contain error kinds, HTTP statuses, cause codes and the position of the calendar in the list only: never an
 * address, a name or an event.
 */

import type { FetchLike } from "../../../core/http";
import type { CardStyle } from "../../../shared/appearance/cardStyle";
import { messageCard } from "../../../sourcekit/messageCard";
import { CardOutput } from "../../../sourcekit/host/polling/cardOutput";
import { OutageLog } from "../../../sourcekit/host/polling/outageLog";
import type { SourceLog } from "../../../sourcekit/host/polling/outageLog";
import { backoffDelay, PollLoop } from "../../../sourcekit/host/polling/pollLoop";
import type { PollState } from "../../../sourcekit/host/polling/pollLoop";
import { upcomingEvents } from "../ics/calendar";
import type { ParsedCalendar } from "../ics/calendar";
import { CALENDAR_POLL_INTERVAL_MS } from "../intervals";
import { CALENDAR_DAYS_AHEAD, CALENDAR_DEFAULT_STYLE } from "../model";
import type { CalendarBody, CalendarCard, CalendarEntry } from "../model";
import { buildAgenda } from "./agenda";
import { CalendarApiError, fetchCalendar, readCalendar } from "./api";
import type { CalendarStore } from "./store";

/** First retry delay after a failure; doubles with every further failure of the same kind. */
export const RETRY_BASE_MS = 30_000;
/** Retry delay after HTTP 429 (the server asks for fewer requests). */
export const RATE_LIMIT_DELAY_MS = 3_600_000;
/** Consecutive failures before the events of a calendar count as out of date. */
export const STALE_AFTER_FAILURES = 2;
/** Delay of the refresh after the system resumed from sleep. */
export const RESUME_DELAY_MS = 5000;
/** The card is made again at least this often: the clock or the time zone of the host may have been changed. */
export const RENEW_AT_LEAST_MS = 900_000;
/** Not more often than this: a calendar with an event every second must not keep the display busy. */
export const RENEW_AT_MOST_MS = 10_000;

/** What the service needs from its environment. */
export interface CalendarServiceDeps {
  readonly fetchFn: FetchLike;
  readonly store: Pick<CalendarStore, "load">;
  /** Called with every card that differs from the previous one. */
  readonly onCard: (card: CalendarCard) => void;
  readonly log: SourceLog;
  /** The IANA name of the host's time zone. */
  readonly zone: () => string;
  /** Clock (injectable for tests). */
  readonly now?: () => number;
}

/** Events taken from a calendar: more than the card holds, because whole days that began earlier move back in it. */
const EVENTS_PER_CALENDAR = 500;

/** What survives stop()/start() for a calendar. */
interface Memo {
  readonly calendar: ParsedCalendar;
  readonly poll: PollState;
}

interface CalendarState {
  readonly entry: CalendarEntry;
  readonly loop: PollLoop;
  readonly outage: OutageLog;
  /** What was read last. */
  calendar: ParsedCalendar | null;
  /** Whether the calendar was read or failed once in this run (the first card waits for all). */
  settled: boolean;
}

interface Run {
  readonly abort: AbortController;
  readonly calendars: CalendarState[];
  readonly output: CardOutput<CalendarCard>;
  /** The content of the last published card (republished with a new style). */
  body: CalendarBody | null;
  /** Makes the card again when time alone changes it. */
  timer: ReturnType<typeof setTimeout> | null;
}

/** The service (one run at a time). */
export class CalendarService {
  private readonly deps: CalendarServiceDeps;
  private readonly now: () => number;
  private run: Run | null = null;
  private memo = new Map<string, Memo>();
  /** What the log said about every calendar of the list, in its order. */
  private outages: readonly { readonly id: string; readonly outage: OutageLog }[] = [];
  private style: CardStyle = CALENDAR_DEFAULT_STYLE;

  /** @param deps the environment (network, store, card sink, logger) */
  constructor(deps: CalendarServiceDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
  }

  /**
   * Start (or restart); the first card arrives through onCard, at once when nothing has to be read.
   * @param entries the calendars of the list (at least one)
   * @param style the colours of the card
   */
  start(entries: readonly CalendarEntry[], style: CardStyle): void {
    this.stop();
    this.style = style;
    // Only the calendars of this list stay remembered.
    const ids = new Set(entries.map(({ id }) => id));
    this.memo = new Map([...this.memo].filter(([id]) => ids.has(id)));
    // The log names a calendar by its position, so one that moved in the list starts anew.
    const known = this.outages;
    const opened = entries.map((entry, index) => {
      const { id } = entry;
      const before = known[index];
      const outage =
        before?.id === id ? before.outage : new OutageLog(this.deps.log, `Calendar ${index + 1}`, this.now);
      return { id, entry, outage };
    });
    this.outages = opened;
    const run: Run = {
      abort: new AbortController(),
      calendars: [],
      output: new CardOutput(this.deps.onCard),
      body: null,
      timer: null,
    };
    this.run = run;
    for (const { entry, outage } of opened) run.calendars.push(this.open(run, entry, outage));
    this.publish(run);
  }

  /** Stop everything and cancel the in-flight requests (what was read is remembered). */
  stop(): void {
    const run = this.run;
    if (!run) return;
    this.run = null;
    run.abort.abort();
    if (run.timer) clearTimeout(run.timer);
    for (const { entry, loop, calendar } of run.calendars) {
      loop.stop();
      if (calendar) this.memo.set(entry.id, { calendar, poll: loop.snapshot() });
    }
  }

  /**
   * Forget a calendar that was deleted.
   * @param id its id
   */
  forget(id: string): void {
    this.memo.delete(id);
    const run = this.run;
    const index = run?.calendars.findIndex(({ entry }) => entry.id === id) ?? -1;
    if (!run || index < 0) return;
    for (const { loop } of run.calendars.splice(index, 1)) loop.stop();
    this.publish(run);
  }

  /**
   * Change the colours; the card on screen is republished right away (no request).
   * @param style the new colours
   */
  setStyle(style: CardStyle): void {
    this.style = style;
    const run = this.run;
    if (run?.body) this.publishBody(run, run.body);
  }

  /** Refresh shortly (after the system resumed from sleep), without cutting a running backoff short. */
  refreshSoon(): void {
    const run = this.run;
    if (!run) return;
    for (const { entry, loop } of run.calendars) if (entry.kind === "url") loop.refreshSoon(RESUME_DELAY_MS);
    // The day may be another one: what is known already is shown in order at once.
    this.publish(run);
  }

  /**
   * Open a calendar: read it at once, or when the remembered answer has expired.
   * @param run the run
   * @param entry the calendar
   * @param outage what the log said about it
   * @returns its state; settled when nothing has to be read now
   */
  private open(run: Run, entry: CalendarEntry, outage: OutageLog): CalendarState {
    const memo = this.memo.get(entry.id);
    // A file never changes: it is read once.
    const fresh = memo !== undefined && (entry.kind === "file" || memo.poll.nextPollAt > this.now());
    const state: CalendarState = {
      entry,
      loop: new PollLoop({ cycle: () => this.cycle(run, state), now: this.now, internalErrors: "name" }),
      outage,
      calendar: memo?.calendar ?? null,
      settled: fresh,
    };
    if (!fresh) state.loop.schedule(0);
    else if (entry.kind === "url") state.loop.resume(memo.poll);
    return state;
  }

  private async cycle(run: Run, state: CalendarState): Promise<void> {
    try {
      const calendar = await this.read(state.entry, run.abort.signal);
      if (!this.isOpen(run, state)) return;
      state.calendar = calendar;
      state.loop.succeeded();
      state.outage.answered();
      if (state.entry.kind === "url") state.loop.schedule(CALENDAR_POLL_INTERVAL_MS);
    } catch (error) {
      if (!this.isOpen(run, state)) return;
      const { kind, report } = state.loop.noteFailure(error);
      state.outage.failed(kind, report);
      state.loop.countFailure();
      state.loop.backOff(
        kind === "rate"
          ? RATE_LIMIT_DELAY_MS
          : backoffDelay(RETRY_BASE_MS, CALENDAR_POLL_INTERVAL_MS, state.loop.kindFailures),
      );
    }
    state.settled = true;
    this.publish(run);
  }

  /**
   * Whether an answer still counts: the run goes on and the calendar was not deleted meanwhile.
   * @param run the run
   * @param state the calendar
   * @returns true when it does
   */
  private isOpen(run: Run, state: CalendarState): boolean {
    return this.run === run && run.calendars.includes(state);
  }

  private async read(entry: CalendarEntry, signal: AbortSignal): Promise<ParsedCalendar> {
    const stored = await this.deps.store.load(entry.id);
    if (stored === null) throw new CalendarApiError("missing", 0);
    return stored.kind === "url"
      ? fetchCalendar(this.deps.fetchFn, stored.content, signal)
      : readCalendar(stored.content);
  }

  /**
   * Make the card of the current time and publish it, once every calendar has settled.
   * @param run the run
   */
  private publish(run: Run): void {
    const { calendars } = run;
    if (calendars.length === 0 || calendars.some(({ settled }) => !settled)) return;
    const now = this.now();
    const zone = this.deps.zone();
    const range = {
      from: now,
      to: now + CALENDAR_DAYS_AHEAD * 86_400_000,
      zone,
      limit: EVENTS_PER_CALENDAR,
    };
    const items = calendars.flatMap(({ entry, calendar }) =>
      calendar === null
        ? []
        : upcomingEvents(calendar, range).map((occurrence) => ({ occurrence, calendar: entry.name })),
    );
    const { body, changesIn } = buildAgenda(items, now, zone, {
      calendars: calendars.length,
      stale: calendars.some(
        ({ calendar, loop }) => calendar === null || loop.failures >= STALE_AFTER_FAILURES,
      ),
    });
    if (run.timer) clearTimeout(run.timer);
    run.timer = setTimeout(
      () => this.publish(run),
      Math.max(RENEW_AT_MOST_MS, Math.min(changesIn, RENEW_AT_LEAST_MS)),
    );
    this.publishBody(run, body ?? this.messageFor(calendars));
  }

  private publishBody(run: Run, body: CalendarBody): void {
    run.body = body;
    run.output.publish({ style: this.style, body });
  }

  /**
   * The message for a screen without events.
   * @param calendars the calendars of the run
   * @returns the message card
   */
  private messageFor(calendars: readonly CalendarState[]): CalendarBody {
    const unread = calendars.find(({ calendar }) => calendar === null);
    if (!unread)
      return messageCard("idle", "No upcoming events", "Nothing is planned for the next 12 months.");
    switch (unread.loop.lastErrorKind) {
      case "network":
        return messageCard("offline", "No connection", "Check the network. Retrying automatically.");
      case "rate":
        return messageCard(
          "rate-limited",
          "Too many requests",
          "The calendar server is throttling the queries.",
        );
      case "missing":
        return messageCard(
          "no-credential",
          "Calendar not found",
          "The stored calendar cannot be read. Remove it and add it again.",
        );
      case "shape":
      case "too-large":
      case "internal":
        return messageCard("internal", "Unexpected answer", "An address no longer answers with a calendar.");
      default:
        return messageCard("unresponsive", "Calendar is not responding", "Retrying automatically.");
    }
  }
}
