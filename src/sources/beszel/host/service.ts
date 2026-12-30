/**
 * Polls a Beszel hub while the Beszel content mode is active and publishes a new card whenever it changed.
 *
 * Resource budget (the app runs permanently):
 *  - Nothing runs while the mode is inactive (stop() cancels the timer and the in-flight requests).
 *  - ONE small request every 20 seconds: the list of the servers. Only when it says that the server has new values (once a
 *    minute), or when the cards need others, up to five more. The hub is the user's own, so nothing is remembered over a
 *    stop but the token (D25): a hub allows ten logins a minute.
 *  - Unchanged cards are not published, so the display is not touched.
 *  - A failed refresh keeps showing the last numbers; after a few failures in a row they are marked outdated. It never
 *    gives up: a hub that restarts, moves or replaces its keys is found again without the user.
 *  - Only a login the hub itself refuses stops the polling: the user has to fix it, start() runs again after saving.
 *
 * Logs contain error kinds, HTTP statuses and cause codes only — never the login, the token, addresses, names or values.
 */

import type { FetchLike } from "../../../core/http";
import type { CardStyle } from "../../../shared/appearance/cardStyle";
import { CardOutput } from "../../../sourcekit/host/polling/cardOutput";
import { isCertificateFailure } from "../../../sourcekit/host/polling/failureReport";
import { OutageLog } from "../../../sourcekit/host/polling/outageLog";
import type { SourceLog } from "../../../sourcekit/host/polling/outageLog";
import { backoffDelay, PollLoop } from "../../../sourcekit/host/polling/pollLoop";
import { SectionLog } from "../../../sourcekit/host/polling/sectionLog";
import { messageCard } from "../../../sourcekit/messageCard";
import type { MessageCard } from "../../../sourcekit/messageCard";
import { BESZEL_POLL_INTERVAL_MS } from "../intervals";
import { BESZEL_DEFAULT_LAYOUT, BESZEL_DEFAULT_STYLE } from "../model";
import type { BeszelBody, BeszelCard, BeszelLayout, BeszelSystemState } from "../model";
import { beszelGraphCard } from "../view";
import type { SystemDetail } from "./answers";
import { BeszelApi } from "./api";
import type { BeszelSession, DetailRequest } from "./api";
import { buildBeszelStatus } from "./status";
import type { BeszelData } from "./status";

/** Interval between two successful refreshes. */
export const POLL_INTERVAL_MS = BESZEL_POLL_INTERVAL_MS;
/** First retry delay after a failure; doubles with every further failure of the same kind. */
export const RETRY_BASE_MS = 10_000;
/** First retry delay when the hub limits the logins or accepts no password: more attempts would not help. */
export const LOGIN_RETRY_BASE_MS = 60_000;
/** Upper bound of the retry delay: a hub that is back is on the display soon. */
export const RETRY_MAX_MS = 120_000;
/** Consecutive failures before an existing card is marked outdated. */
export const STALE_AFTER_FAILURES = 3;
/** Delay of the refresh after the system resumed from sleep. */
export const RESUME_DELAY_MS = 3000;

/** What the service needs from its environment. */
export interface BeszelServiceDeps {
  /** Whether the display is round now (its view shows more than the chosen cards). */
  readonly isRound?: (() => boolean) | undefined;
  /** Reads the stored login (`email:password`, null when none). */
  readonly loadLogin: () => Promise<string | null>;
  readonly fetchFn: FetchLike;
  /** Called with every card that differs from the previous one. */
  readonly onCard: (card: BeszelCard) => void;
  readonly log: SourceLog;
  /** Clock (injectable for tests). */
  readonly now?: () => number;
}

/** A good answer and the parts of the server it was asked for. */
interface Answer {
  readonly data: BeszelData;
  readonly asked: DetailRequest;
}

interface Run {
  readonly origin: string;
  readonly systemId: string;
  readonly abort: AbortController;
  readonly loop: PollLoop;
  readonly output: CardOutput<BeszelCard>;
  /** The last good answers (kept to show them as outdated on failures). */
  last: Answer | null;
  /** Which values and parts the details in `last` are, null when a part of them could not be read. */
  detailKey: string | null;
  /** What is wrong since the last answer. */
  failure: MessageCard | null;
  /** The content of the last published card (republished with a new style). */
  body: BeszelBody | null;
}

/** The message for a server without any values to show. */
const NO_VALUES: Readonly<Record<BeszelSystemState, MessageCard>> = {
  up: messageCard("idle", "Waiting for values", "Beszel has no values of this server yet."),
  pending: messageCard("idle", "Waiting for the server", "Beszel has not reached this server yet."),
  down: messageCard("unresponsive", "Server is down", "Beszel cannot reach this server."),
  paused: messageCard("idle", "Monitoring is paused", "Resume this server in Beszel to see its values."),
};

/** The polling service (one run at a time). */
export class BeszelService {
  private readonly deps: BeszelServiceDeps;
  private readonly now: () => number;
  private readonly outage: OutageLog;
  private readonly sections: SectionLog;
  /** The hub of the last login and its token. */
  private origin: string | null = null;
  private session: BeszelSession = { token: null };
  private run: Run | null = null;
  private style: CardStyle = BESZEL_DEFAULT_STYLE;
  private layout: BeszelLayout = BESZEL_DEFAULT_LAYOUT;
  private historyOn = true;

  /**
   * @param deps the environment (login, network, card sink, logger)
   */
  constructor(deps: BeszelServiceDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
    this.outage = new OutageLog(deps.log, "Beszel", this.now);
    this.sections = new SectionLog(deps.log, "Beszel");
  }

  /**
   * Start (or restart) polling; the first card arrives asynchronously through onCard.
   * @param target the hub and the server
   * @param target.origin the normalized origin of the hub (`http://host[:port]`)
   * @param target.systemId the id of the server
   * @param style the colours of the card
   * @param layout the cards on the screen
   * @param history whether the history graphs are drawn
   */
  start(
    { origin, systemId }: { readonly origin: string; readonly systemId: string },
    style: CardStyle,
    layout: BeszelLayout,
    history: boolean,
  ): void {
    this.stop();
    this.useHub(origin);
    this.style = style;
    this.layout = layout;
    this.historyOn = history;
    const run: Run = {
      origin,
      systemId,
      abort: new AbortController(),
      loop: new PollLoop({ cycle: () => this.cycle(run), now: this.now, internalErrors: "message" }),
      output: new CardOutput(this.deps.onCard),
      last: null,
      detailKey: null,
      failure: null,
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
   * A client for a hub, with the token of its last login.
   * @param origin the origin of the hub
   * @param login the login
   * @param signal aborts its requests
   * @returns the client
   */
  client(origin: string, login: string, signal: AbortSignal): BeszelApi {
    this.useHub(origin);
    return new BeszelApi(this.deps.fetchFn, origin, login, signal, this.session);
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

  /**
   * Change the cards on the screen; the card is rebuilt from the last answer right away, and asked for what it lacks.
   * @param layout the new cards
   */
  setLayout(layout: BeszelLayout): void {
    this.layout = layout;
    this.rebuild();
  }

  /**
   * Turn the history graphs on or off.
   * @param history whether they are drawn
   */
  setHistory(history: boolean): void {
    this.historyOn = history;
    this.rebuild();
  }

  /** The login or the hub changed: sign in anew, and the next failure is a new one in the log. */
  secretChanged(): void {
    // A new object: a request that is under way keeps the old one.
    this.session = { token: null };
    this.outage.reset();
    this.sections.reset();
  }

  /** Refresh shortly (after the system resumed from sleep), without cutting a running backoff short. */
  refreshSoon(): void {
    this.run?.loop.refreshSoon(RESUME_DELAY_MS);
  }

  /**
   * Forget the token when another hub is asked than before.
   * @param origin the origin of the hub
   */
  private useHub(origin: string): void {
    if (this.origin === origin) return;
    this.origin = origin;
    this.secretChanged();
  }

  /** The cards or the graphs changed: show what is known and ask for the rest. */
  private rebuild(): void {
    const run = this.run;
    if (!run?.body) return;
    const { body, last } = run;
    this.publish(run, last === null ? body : this.olderBody(run, last));
    run.loop.refreshSoon(0);
  }

  private publish(run: Run, body: BeszelBody): void {
    run.body = body;
    run.output.publish({ style: this.style, layout: this.layout, body });
  }

  private async cycle(run: Run): Promise<void> {
    try {
      const login = await this.deps.loadLogin();
      if (this.run !== run) return;
      if (login === null) {
        this.publish(
          run,
          messageCard("no-credential", "No login", "Please enter the Beszel login under Content → Beszel."),
        );
        return;
      }
      const api = this.client(run.origin, login, run.abort.signal);
      const systems = await api.systems();
      if (this.run !== run) return;
      const system = systems.find(({ id }) => id === run.systemId);
      if (system === undefined) {
        this.answered(run);
        run.last = null;
        this.publish(run, missingServer(systems.length));
        return;
      }
      const request = this.request();
      const key = JSON.stringify([system.status, system.updated, request]);
      let detail: SystemDetail;
      let complete = true;
      if (run.last !== null && run.detailKey === key) {
        ({ detail } = run.last.data);
      } else {
        detail = await api.detail(run.systemId, request);
        if (this.run !== run) return;
        this.sections.report(api.missing);
        complete = api.missing.length === 0;
      }
      const answer = { data: { system, systems, detail }, asked: request };
      // Built first: only an answer that makes a card is a success and may be shown again later.
      const body = this.bodyOf(answer, false, null);
      run.last = answer;
      run.detailKey = complete ? key : null;
      this.answered(run);
      this.publish(run, body);
      // The cards were changed while the hub answered: ask for what they need now.
      if (JSON.stringify(this.request()) !== JSON.stringify(request)) run.loop.schedule(0);
    } catch (error) {
      if (this.run !== run) return;
      this.handleFailure(run, error);
    }
  }

  /**
   * The hub answered: the failures are over and the next refresh is planned.
   * @param run the run
   */
  private answered(run: Run): void {
    run.failure = null;
    run.loop.succeeded();
    this.outage.answered();
    run.loop.schedule(POLL_INTERVAL_MS);
  }

  /** @returns whether a chosen card shows the newest values of the server */
  private cardsShowStats(): boolean {
    return this.layout.some((id) => id !== "containers" && id !== "systems");
  }

  /** @returns the parts the cards on the screen need, and on a round display those of its view */
  private request(): DetailRequest {
    const { layout } = this;
    const graphs = this.historyOn && layout.some((id) => beszelGraphCard(id));
    const round = this.deps.isRound?.() === true;
    const spare = (["containers", "smart"] as const).filter(
      (part) => round && !layout.includes(part === "smart" ? "drives" : part),
    );
    return {
      stats: round || this.cardsShowStats(),
      // Besides the graphs: the highest speed of the network and the range of the temperatures.
      history: graphs || layout.includes("network") || layout.includes("temperatures"),
      details: layout.includes("cpu"),
      containers: round || layout.includes("containers"),
      smart: round || layout.includes("drives"),
      ...(spare.length > 0 ? { spare } : {}),
    };
  }

  /**
   * What the card shows for the last answer, which may be older than a failure.
   * @param run the run
   * @param last its last answer
   * @returns the numbers, or what is wrong when no card on the screen has any
   */
  private olderBody(run: Run, last: Answer): BeszelBody {
    return this.bodyOf(last, run.loop.failures >= STALE_AFTER_FAILURES, run.failure);
  }

  /**
   * What the card shows for an answer.
   * @param answer the answer
   * @param stale whether it is outdated
   * @param failure what is wrong since then
   * @returns the numbers, or a message when no card on the screen has any
   */
  private bodyOf(answer: Answer, stale: boolean, failure: MessageCard | null): BeszelBody {
    const { data, asked } = answer;
    const status = buildBeszelStatus(data, stale, this.layout, this.historyOn);
    const empty =
      this.cardsShowStats() &&
      data.detail.stats === null &&
      status.systems === null &&
      (status.containers === null || status.containers.length === 0);
    if (!empty) return status;
    if (failure !== null) return failure;
    // Values nobody has asked for yet are no values the hub lacks: they are on their way.
    return asked.stats ? NO_VALUES[data.system.status] : status;
  }

  private handleFailure(run: Run, error: unknown): void {
    const { kind, report } = run.loop.noteFailure(error);
    if (kind === "auth") {
      this.outage.failed(kind, report, "stopped until the login is saved or the card is loaded again");
      // Retrying with the same login is pointless; the user has to fix it (saving restarts the service).
      this.publish(
        run,
        messageCard(
          "unauthorized",
          "Login rejected",
          "Beszel refused the e-mail address or the password. Check both, then save the login again.",
        ),
      );
      this.stop();
      return;
    }

    this.outage.failed(kind, report);
    run.loop.countFailure();
    // Planned before the card: nothing that goes wrong with it can end the retries.
    const base = kind === "rate" || kind === "disabled" ? LOGIN_RETRY_BASE_MS : RETRY_BASE_MS;
    run.loop.backOff(backoffDelay(base, RETRY_MAX_MS, run.loop.kindFailures));
    run.failure = failureMessage(kind, error);
    if (run.last === null) {
      this.publish(run, run.failure);
    } else if (run.loop.failures >= STALE_AFTER_FAILURES) {
      this.publish(run, this.olderBody(run, run.last));
    }
  }
}

/**
 * The message for a server that is not in the answer of the hub.
 * @param others how many servers the user may see
 * @returns the message card
 */
function missingServer(others: number): MessageCard {
  return others === 0
    ? messageCard("not-found", "No server shared", "Share a server with this user in Beszel.")
    : messageCard(
        "not-found",
        "Server not found",
        "It was deleted or is no longer shared with this user. Pick one under Content → Beszel.",
      );
}

/**
 * The message card for a failure before any data arrived.
 * @param kind the failure category (not auth)
 * @param error the failure itself (a certificate problem gets a card of its own)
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
    case "network":
      return messageCard(
        "offline",
        "Beszel unreachable",
        "Check the address and the network. Retrying automatically.",
      );
    case "disabled":
      return messageCard(
        "forbidden",
        "Password login not possible",
        "Beszel wants a second factor or allows no passwords. Use a user that can sign in with a password alone.",
      );
    case "rate":
      return messageCard("rate-limited", "Beszel is limiting logins", "Retrying automatically.");
    case "shape":
    case "internal":
      return messageCard("internal", "Beszel unavailable", "Unexpected answer. Retrying automatically.");
    default:
      return messageCard("unresponsive", "Beszel is not responding", "Retrying automatically.");
  }
}
