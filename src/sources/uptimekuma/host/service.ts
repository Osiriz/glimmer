/**
 * Polls a status page of Uptime Kuma while the content mode is active and publishes a new card whenever it changed.
 *
 * Resource budget (the app runs permanently):
 *  - Nothing runs while the mode is inactive (stop() cancels the timer and the in-flight requests).
 *  - One request for the checks every 30 seconds, and one for the names of the monitors every 5 minutes. When the
 *    checks are not those of the known monitors (one was added or taken off the page), the names are asked for at once.
 *    Uptime Kuma answers both from its cache, and the server is the user's own, so nothing is remembered over
 *    stop()/start() (D25).
 *  - Unchanged cards are not published, so the display is not touched.
 *  - A failed refresh keeps the last card; after a few failures in a row it is marked as outdated. It is then made again
 *    with every retry, because a monitor without news for some minutes must not go on being "up".
 *  - A status page that does not exist (any more) replaces the card by a message at once.
 *
 * Logs contain error kinds, HTTP statuses and cause codes only: never the address, the name of the page or a monitor.
 */

import type { FetchLike } from "../../../core/http";
import type { CardStyle } from "../../../shared/appearance/cardStyle";
import { isOlderThan } from "../../../shared/content/wallClock";
import { CardOutput } from "../../../sourcekit/host/polling/cardOutput";
import { failureReport, isCertificateFailure } from "../../../sourcekit/host/polling/failureReport";
import { OutageLog } from "../../../sourcekit/host/polling/outageLog";
import type { SourceLog } from "../../../sourcekit/host/polling/outageLog";
import { backoffDelay, PollLoop } from "../../../sourcekit/host/polling/pollLoop";
import { SectionLog } from "../../../sourcekit/host/polling/sectionLog";
import type { MissingSection } from "../../../sourcekit/host/polling/sectionLog";
import { messageCard } from "../../../sourcekit/messageCard";
import type { MessageCard } from "../../../sourcekit/messageCard";
import { UPTIMEKUMA_PAGE_INTERVAL_MS, UPTIMEKUMA_POLL_INTERVAL_MS } from "../intervals";
import { UPTIMEKUMA_DEFAULT_STYLE } from "../model";
import type { StatusPageAddress, UptimekumaBody, UptimekumaCard } from "../model";
import { buildStatus } from "./answers";
import type { ChecksById, PageMonitor, StatusPageData } from "./answers";
import { UptimekumaApi, UptimekumaApiError } from "./api";

/** First retry delay after a failure; doubles with every further failure of the same kind. */
export const RETRY_BASE_MS = 10_000;
/** Upper bound of the retry delay: a card that watches others has to come back quickly. */
export const RETRY_MAX_MS = 60_000;
/** Consecutive failures before an existing card is marked outdated. */
export const STALE_AFTER_FAILURES = 3;
/** Delay of the refresh after the system resumed from sleep. */
export const RESUME_DELAY_MS = 5000;

/** What the service needs from its environment. */
export interface UptimekumaServiceDeps {
  readonly fetchFn: FetchLike;
  /** Called with every card that differs from the previous one. */
  readonly onCard: (card: UptimekumaCard) => void;
  readonly log: SourceLog;
  /** Clock (injectable for tests). */
  readonly now?: () => number;
}

/** The monitors of the page and when they were read. */
interface Page {
  readonly monitors: readonly PageMonitor[];
  readonly at: number;
}

/** The answers a card is made of. */
interface Answers extends StatusPageData {
  /** How far the clock of the server is ahead of ours: the times of the checks are its own. */
  readonly aheadMs: number;
}

interface Run {
  readonly api: UptimekumaApi;
  readonly abort: AbortController;
  readonly loop: PollLoop;
  readonly output: CardOutput<UptimekumaCard>;
  page: Page | null;
  /** The difference between the monitors and the checks that the page was last asked about, and when. */
  asked: { readonly about: string; readonly at: number };
  /** Why the names could not be read again. */
  missing: readonly MissingSection[];
  /** The answers of the last status card (kept to show them as outdated on failures). */
  last: Answers | null;
  /** The content of the last published card (republished with a new style). */
  body: UptimekumaBody | null;
}

/** The polling service (one run at a time). */
export class UptimekumaService {
  private readonly deps: UptimekumaServiceDeps;
  private readonly now: () => number;
  private readonly outage: OutageLog;
  private readonly sections: SectionLog;
  /** The status page of the last start: another one starts a new outage in the log. */
  private address: StatusPageAddress | null = null;
  private style: CardStyle = UPTIMEKUMA_DEFAULT_STYLE;
  private run: Run | null = null;

  /** @param deps the environment (network, card sink, logger) */
  constructor(deps: UptimekumaServiceDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
    this.outage = new OutageLog(deps.log, "Uptime Kuma", this.now);
    this.sections = new SectionLog(deps.log, "Uptime Kuma");
  }

  /**
   * Start (or restart) polling; the first card arrives asynchronously through onCard.
   * @param address the status page
   * @param style the colours of the card
   */
  start(address: StatusPageAddress, style: CardStyle): void {
    this.stop();
    if (this.address?.origin !== address.origin || this.address.slug !== address.slug) {
      this.outage.reset();
      this.sections.reset();
    }
    this.address = address;
    this.style = style;
    const abort = new AbortController();
    const run: Run = {
      api: new UptimekumaApi(this.deps.fetchFn, address, abort.signal),
      abort,
      loop: new PollLoop({ cycle: () => this.cycle(run), now: this.now, internalErrors: "name" }),
      output: new CardOutput(this.deps.onCard),
      page: null,
      asked: { about: "", at: 0 },
      missing: [],
      last: null,
      body: null,
    };
    this.run = run;
    run.loop.schedule(0);
  }

  /** Stop polling and cancel the in-flight requests. */
  stop(): void {
    const run = this.run;
    if (!run) return;
    this.run = null;
    run.loop.stop();
    run.abort.abort();
  }

  /**
   * Change the colours; the card on screen is republished right away (no request).
   * @param style the new colours
   */
  setStyle(style: CardStyle): void {
    this.style = style;
    const run = this.run;
    if (run?.body) this.publish(run, run.body);
  }

  /** Refresh shortly (after the system resumed from sleep), without cutting a running backoff short. */
  refreshSoon(): void {
    this.run?.loop.refreshSoon(RESUME_DELAY_MS);
  }

  private publish(run: Run, body: UptimekumaBody): void {
    run.body = body;
    run.output.publish({ style: this.style, body });
  }

  private async cycle(run: Run): Promise<void> {
    try {
      const answers = await this.load(run);
      if (this.run !== run) return;
      // Built first: only an answer that makes a card is a success and may be shown again later.
      const body = this.bodyOf(answers, false);
      run.last = body.kind === "status" ? answers : null;
      run.loop.succeeded();
      this.outage.answered();
      this.sections.report(run.missing);
      this.publish(run, body);
      run.loop.schedule(UPTIMEKUMA_POLL_INTERVAL_MS);
    } catch (error) {
      if (this.run !== run) return;
      this.handleFailure(run, error);
    }
  }

  /**
   * Read the checks, and the names when they are due or are not those of the checks.
   * @param run the run
   * @returns the answers
   * @throws UptimekumaApiError when there is nothing to make a card of
   */
  private async load(run: Run): Promise<Answers> {
    const known = run.page;
    const due = known === null || isOlderThan(known.at, UPTIMEKUMA_PAGE_INTERVAL_MS, this.now());
    // At the same time, and both to their end: what the one says explains why the other failed.
    const [names, beats] = await Promise.allSettled([due ? this.readPage(run) : known, run.api.heartbeats()]);
    let page =
      names.status === "fulfilled"
        ? names.value
        : keepPage(run, names.reason, beats.status === "fulfilled" ? beats.value.checks : null);
    if (beats.status === "rejected") throw beats.reason;
    const { checks, serverTime } = beats.value;
    const now = this.now();
    const aheadMs = serverTime === null ? 0 : serverTime - now;

    const about = difference(page.monitors, checks);
    const asked = run.asked.about === about && !isOlderThan(run.asked.at, UPTIMEKUMA_PAGE_INTERVAL_MS, now);
    if (about !== "" && !asked) {
      run.asked = { about, at: now };
      run.abort.signal.throwIfAborted();
      if (!due) page = await this.readPage(run).catch((error: unknown) => keepPage(run, error, checks));
    }
    return { monitors: page.monitors, checks, aheadMs };
  }

  private async readPage(run: Run): Promise<Page> {
    const page = { monitors: await run.api.page(), at: this.now() };
    run.page = page;
    run.missing = [];
    return page;
  }

  private handleFailure(run: Run, error: unknown): void {
    const { kind, report } = run.loop.noteFailure(error);
    this.outage.failed(kind, report);
    run.loop.countFailure();
    // Planned before the card: nothing that goes wrong with it can end the retries.
    run.loop.backOff(backoffDelay(RETRY_BASE_MS, RETRY_MAX_MS, run.loop.kindFailures));
    if (kind === "notFound") {
      run.page = null;
      run.last = null;
    }
    if (run.last === null) {
      this.publish(run, failureMessage(kind, error));
    } else if (run.loop.failures >= STALE_AFTER_FAILURES) {
      this.publish(run, this.bodyOf(run.last, true));
    }
  }

  /**
   * The content of the card for the answers, as of now.
   * @param answers the answers
   * @param stale true when they are from an earlier refresh
   * @returns the status, or a message when the page has no monitors
   */
  private bodyOf(answers: Answers, stale: boolean): UptimekumaBody {
    return (
      buildStatus(answers, this.now() + answers.aheadMs, stale) ??
      messageCard(
        "idle",
        "No monitors yet",
        "Add monitors to the status page in Uptime Kuma. Checking again automatically.",
      )
    );
  }
}

/**
 * Which monitors have checks but no name, or a name but no checks. Uptime Kuma sends a list, even an empty one, for
 * every monitor of the page, so both mean that the page was changed.
 * @param monitors the known monitors of the page
 * @param checks the checks
 * @returns the ids as a text to compare, empty when they are the same monitors
 */
function difference(monitors: readonly PageMonitor[], checks: ChecksById): string {
  const named = new Set(monitors.map(({ id }) => id));
  const added = [...checks.keys()].filter((id) => !named.has(id));
  const removed = [...named].filter((id) => !checks.has(id));
  return [...added.map((id) => `+${id}`), ...removed.map((id) => `-${id}`)].join();
}

/**
 * Go on with the known names when the page could not be read: the checks count.
 * @param run the run
 * @param error why it could not be read
 * @param checks the checks when the server sent them, else null
 * @returns the known page
 * @throws UptimekumaApiError when none is known, or when the page does not exist (any more); a bug is passed through
 */
function keepPage(run: Run, error: unknown, checks: ChecksById | null): Page {
  const failure = explained(error, checks);
  if (run.page === null || !(failure instanceof UptimekumaApiError) || failure.kind === "notFound") {
    throw failure;
  }
  run.missing = [{ name: "monitors", kind: failure.kind, report: failureReport(failure) }];
  return run.page;
}

/**
 * What a page request without an answer means when the server sent the checks: it is not unreachable. Uptime Kuma 1.23
 * never answers for a page it does not have, and has no checks for it.
 * @param error why the page could not be read
 * @param checks the checks, null when the server did not send them either
 * @returns the failure to report
 */
function explained(error: unknown, checks: ChecksById | null): unknown {
  if (checks === null || !(error instanceof UptimekumaApiError) || error.kind !== "network") return error;
  return new UptimekumaApiError(checks.size === 0 ? "notFound" : "server", 0, error.causeCode);
}

/**
 * The message for a failure without anything to show.
 * @param kind the failure category
 * @param error the failure itself (a certificate problem gets a text of its own)
 * @returns the message card
 */
function failureMessage(kind: string, error: unknown): MessageCard {
  if (isCertificateFailure(error)) {
    return messageCard(
      "offline",
      "Trusted certificate needed",
      "The certificate of this address is not trusted. Set up a trusted one. Retrying automatically.",
    );
  }
  switch (kind) {
    case "notFound":
      return messageCard(
        "not-found",
        "Status page not found",
        "Check the address under Content → Uptime Kuma. Retrying automatically.",
      );
    case "network":
      return messageCard(
        "offline",
        "Uptime Kuma unreachable",
        "Check the address and the network. Retrying automatically.",
      );
    case "shape":
    case "internal":
      return messageCard("internal", "Uptime Kuma unavailable", "Unexpected answer. Retrying automatically.");
    default:
      return messageCard("unresponsive", "Uptime Kuma is not responding", "Retrying automatically.");
  }
}
