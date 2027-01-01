/**
 * Runs the Discord source while its mode is active: one gateway connection for the picked server,
 * the server state built from its events, and a new card whenever what the card shows changed.
 *
 * Resource budget (the app runs permanently):
 *  - Live: no polling. The gateway pushes events; the card is rebuilt at most every
 *    DISCORD_UPDATE_MIN_MS (a full repaint of the display takes about two seconds) and only
 *    published when it differs from the last one.
 *  - REST is used once per connection (GET /gateway/bot, which also reports the identify budget),
 *    once per start for the newest message of the picked channel (again only when it is deleted),
 *    and member requests go over the gateway (op 8) for names it did not send, at most every 10 s.
 *  - Discord allows 1000 identifies a day. The Content Source Switcher leaves and re-enters the
 *    mode every few minutes (D25), so stop() keeps the connection open for LINGER_MS without
 *    publishing: a start inside that time shows the current card at once and costs nothing. After
 *    a drop the session is resumed (no new identify). forget() closes everything.
 *  - Avatars are downloaded once and cached.
 *
 * Logs contain error kinds, HTTP statuses, close codes and cause codes only — never tokens, names or messages.
 */

import { buildDiscordCard, discordIntents, selectionImageUrls } from "../model";
import { messageCard } from "../../../sourcekit/messageCard";
import type { DiscordCard } from "../model";
import { DISCORD_UPDATE_MIN_MS } from "../intervals";
import { timeSince } from "../../../shared/content/wallClock";
import { ImageCache } from "../../../sourcekit/host/imageCache";
import { DiscordApi, errorKind } from "./api";
import type { FetchLike } from "./api";
import { Gateway } from "./gateway";
import type { GatewayFatal, GatewayTrouble } from "./gateway";
import type { GatewaySocket } from "../../../sourcekit/host/gatewaySocket";
import { GuildState } from "./guildState";
import { isDiscordImageUrl } from "./wire";
import { failureReport } from "../../../sourcekit/host/polling/failureReport";
import { OutageLog } from "../../../sourcekit/host/polling/outageLog";
import type { SourceLog } from "../../../sourcekit/host/polling/outageLog";

/** How long the connection stays open after the mode was left (see the module comment). */
export const LINGER_MS = 600_000;
/** A lost connection marks the card stale after this time (a resume usually takes a second). */
const STALE_AFTER_MS = 30_000;
/** Re-check interval while no token is stored (local read, no network). */
const NO_TOKEN_RETRY_MS = 30_000;
/** A rejected token or missing intents are tried again this slowly (the user may fix them meanwhile). */
const FATAL_RETRY_MS = 600_000;
const RESUME_DELAY_MS = 5000;
/** The least time between two member requests. */
const MEMBER_REQUEST_GAP_MS = 10_000;
/** A failed read of the newest message is repeated after this time. */
const MESSAGE_RETRY_MS = 60_000;
/** Avatars of the listed members, the voice channels and the message author, plus the icon. */
const IMAGE_CACHE_ENTRIES = 128;

/** What the service needs from its environment. */
export interface DiscordServiceDeps {
  /** Reads the stored bot token (null when none). */
  readonly loadToken: () => Promise<string | null>;
  readonly fetchFn: FetchLike;
  readonly createSocket: (url: string) => GatewaySocket;
  /** Called with every card that differs from the previous one. */
  readonly onCard: (card: DiscordCard) => void;
  readonly log: SourceLog;
  /** Random number in [0, 1) for the gateway's heartbeat jitter (default Math.random). */
  readonly random?: () => number;
}

interface Run {
  readonly guildId: string;
  readonly channelId: string | null;
  readonly abort: AbortController;
  readonly state: GuildState;
  readonly requested: Set<string>;
  /** The mode is shown (false while lingering after stop). */
  active: boolean;
  api: DiscordApi | null;
  gateway: Gateway | null;
  noToken: boolean;
  fatal: GatewayFatal | null;
  trouble: GatewayTrouble | null;
  stale: boolean;
  lastJson: string | null;
  lastPublishAt: number;
  building: boolean;
  rebuild: boolean;
  messageFetching: boolean;
  lastMemberRequestAt: number;
  timers: {
    publish: ReturnType<typeof setTimeout> | null;
    stale: ReturnType<typeof setTimeout> | null;
    retry: ReturnType<typeof setTimeout> | null;
    linger: ReturnType<typeof setTimeout> | null;
    members: ReturnType<typeof setTimeout> | null;
    message: ReturnType<typeof setTimeout> | null;
  };
}

/** The Discord source (one server at a time). */
export class DiscordService {
  private readonly deps: DiscordServiceDeps;
  private readonly images: ImageCache;
  private readonly outage: OutageLog;
  /** The newest message is read on its own: it can fail while the connection is fine. */
  private readonly messageOutage: OutageLog;
  /** The channel of the last start. */
  private channelId: string | null = null;
  private run: Run | null = null;

  /**
   * @param deps the environment (token, network, socket, card sink, logger)
   */
  constructor(deps: DiscordServiceDeps) {
    this.deps = deps;
    this.images = new ImageCache(deps.fetchFn, isDiscordImageUrl, IMAGE_CACHE_ENTRIES);
    this.outage = new OutageLog(deps.log, "Discord", Date.now);
    this.messageOutage = new OutageLog(deps.log, "Discord newest message", Date.now);
  }

  /**
   * Show a server (and optionally the newest message of one of its channels). A connection that
   * still lingers for the same server and channel is taken over: its card is shown at once.
   * @param guildId the server ID
   * @param channelId the channel ID, or null for none
   */
  start(guildId: string, channelId: string | null): void {
    const current = this.run;
    if (current && current.guildId === guildId && current.channelId === channelId) {
      if (current.timers.linger) clearTimeout(current.timers.linger);
      current.timers.linger = null;
      current.active = true;
      // Publish again even when nothing changed: the view was closed meanwhile.
      current.lastJson = null;
      current.lastPublishAt = 0;
      if (current.noToken || current.fatal !== null) this.retryNow(current);
      this.markDirty(current);
      return;
    }
    // Another channel is another request; the connection to Discord stays the same matter.
    if (this.channelId !== channelId) this.messageOutage.reset();
    this.channelId = channelId;
    this.close();
    const run: Run = {
      guildId,
      channelId,
      abort: new AbortController(),
      state: new GuildState(guildId, channelId),
      requested: new Set(),
      active: true,
      api: null,
      gateway: null,
      noToken: false,
      fatal: null,
      trouble: null,
      stale: false,
      lastJson: null,
      lastPublishAt: 0,
      building: false,
      rebuild: false,
      messageFetching: false,
      lastMemberRequestAt: 0,
      timers: { publish: null, stale: null, retry: null, linger: null, members: null, message: null },
    };
    this.run = run;
    void this.connect(run);
  }

  /** Leave the mode: stop publishing and close the connection after LINGER_MS (see the module comment). */
  stop(): void {
    const run = this.run;
    if (!run || !run.active) return;
    run.active = false;
    if (run.timers.publish) clearTimeout(run.timers.publish);
    run.timers.publish = null;
    // Without a running connection there is nothing worth keeping.
    if (!run.gateway || run.fatal !== null) {
      this.close();
      return;
    }
    // close() clears this timer, so it only fires for the current run.
    run.timers.linger = setTimeout(() => this.close(), LINGER_MS);
  }

  /** Close the connection at once and drop the cached avatars (the token was changed or deleted). */
  forget(): void {
    this.outage.reset();
    this.messageOutage.reset();
    this.close();
  }

  /** Reconnect soon after the system woke up (the socket may be dead); the session is resumed. */
  refreshSoon(): void {
    this.run?.gateway?.reconnectSoon(RESUME_DELAY_MS);
  }

  /**
   * End the run: connection, timers, requests and cached images. The stopped gateway calls none of
   * its callbacks afterwards, and every timer of the run is cleared, so those need no check of
   * whether their run is still the current one.
   */
  private close(): void {
    const run = this.run;
    if (!run) return;
    this.run = null;
    for (const timer of Object.values(run.timers)) if (timer) clearTimeout(timer);
    run.abort.abort();
    run.gateway?.stop();
    this.images.clear();
  }

  /**
   * Read the token and open the gateway.
   * @param run the run
   */
  private async connect(run: Run): Promise<void> {
    const token = await this.deps.loadToken();
    // Another read that started meanwhile (start() during a retry) may have opened the gateway already.
    if (this.run !== run || run.gateway) return;
    if (!token) {
      run.noToken = true;
      run.timers.retry = setTimeout(() => {
        run.timers.retry = null;
        this.retryNow(run);
      }, NO_TOKEN_RETRY_MS);
      this.markDirty(run);
      return;
    }
    run.noToken = false;
    const api = new DiscordApi(this.deps.fetchFn, token, run.abort.signal);
    run.api = api;
    run.gateway = new Gateway({
      token,
      intents: discordIntents(run.channelId !== null),
      createSocket: this.deps.createSocket,
      loadGateway: () => api.gateway(),
      onDispatch: (type, data) => this.event(run, type, data),
      onConnected: () => this.connected(run),
      onTrouble: (kind, report) => this.trouble(run, kind, report),
      onFatal: (kind, report) => this.fatal(run, kind, report),
      ...(this.deps.random ? { random: this.deps.random } : {}),
    });
    run.gateway.start();
  }

  /**
   * Try again now: read the token again (it may have been stored) or restart a gateway that gave up.
   * @param run the run
   */
  private retryNow(run: Run): void {
    if (run.timers.retry) clearTimeout(run.timers.retry);
    run.timers.retry = null;
    if (run.noToken || !run.gateway) {
      void this.connect(run);
      return;
    }
    run.fatal = null;
    run.gateway.start();
  }

  /**
   * A gateway event.
   * @param run the run
   * @param type the event name
   * @param data the payload
   */
  private event(run: Run, type: string, data: unknown): void {
    if (this.run !== run || !run.state.apply(type, data)) return;
    this.markDirty(run);
    this.fetchMessageIfWanted(run);
    this.requestUnknownMembers(run);
  }

  /**
   * The session is up (READY or RESUMED).
   * @param run the run
   */
  private connected(run: Run): void {
    if (run.timers.stale) clearTimeout(run.timers.stale);
    run.timers.stale = null;
    run.trouble = null;
    this.outage.answered();
    // A new session sends every member again: names asked for before may be asked again.
    run.requested.clear();
    if (run.stale) {
      run.stale = false;
      this.markDirty(run);
    }
  }

  /**
   * The connection is lost or cannot be made; the gateway keeps trying.
   * @param run the run
   * @param kind what went wrong
   * @param report the text for the log
   */
  private trouble(run: Run, kind: GatewayTrouble, report: string): void {
    this.outage.failed(kind, report);
    run.trouble = kind;
    run.timers.stale ??= setTimeout(() => {
      run.timers.stale = null;
      run.stale = true;
      this.markDirty(run);
    }, STALE_AFTER_MS);
    this.markDirty(run);
  }

  /**
   * The gateway gave up; it is tried again slowly.
   * @param run the run
   * @param kind why
   * @param report the text for the log
   */
  private fatal(run: Run, kind: GatewayFatal, report: string): void {
    this.outage.failed(kind, report, "tried again every 10 minutes until it is fixed");
    run.fatal = kind;
    run.timers.retry = setTimeout(() => {
      run.timers.retry = null;
      this.retryNow(run);
    }, FATAL_RETRY_MS);
    this.markDirty(run);
  }

  /**
   * Plan a rebuild of the card (throttled; nothing while the mode is not shown).
   * @param run the run
   */
  private markDirty(run: Run): void {
    if (!run.active || run.timers.publish) return;
    const delay = Math.max(0, DISCORD_UPDATE_MIN_MS - timeSince(run.lastPublishAt, Date.now()));
    run.timers.publish = setTimeout(() => {
      run.timers.publish = null;
      void this.build(run);
    }, delay);
  }

  /**
   * Build the card and publish it when it changed.
   * @param run the run
   */
  private async build(run: Run): Promise<void> {
    // The publish timer is cleared by stop() and close(): the run is current and shown here.
    if (run.building) {
      run.rebuild = true;
      return;
    }
    run.building = true;
    try {
      const card = await this.makeCard(run);
      if (this.run !== run || !run.active || card === null) return;
      const json = JSON.stringify(card);
      if (json === run.lastJson) return;
      run.lastJson = json;
      run.lastPublishAt = Date.now();
      this.deps.onCard(card);
    } finally {
      run.building = false;
      if (run.rebuild) {
        run.rebuild = false;
        this.markDirty(run);
      }
    }
  }

  /**
   * The card for the current situation: a message for a problem, else the server card.
   * @param run the run
   * @returns the card, or null while the first data is still on its way
   */
  private async makeCard(run: Run): Promise<DiscordCard | null> {
    if (run.noToken) {
      return messageCard(
        "no-credential",
        "No bot token",
        "Please enter a bot token under Content → Discord.",
      );
    }
    if (run.fatal !== null) return fatalCard(run.fatal);
    const state = run.state;
    if (state.missing) {
      return messageCard(
        "not-found",
        "Bot is not on this server",
        "Invite the bot to the server, or pick another server under Content → Discord.",
      );
    }
    if (!state.available) return run.trouble === null ? null : troubleCard(run.trouble);
    const selection = state.selection();
    const urls = selectionImageUrls(selection);
    const images = await Promise.all(urls.map((url) => this.images.get(url, run.abort.signal)));
    return buildDiscordCard(selection, new Map(urls.map((url, i) => [url, images[i]!])), run.stale);
  }

  /**
   * Read the newest message of the picked channel when the state asks for it.
   * @param run the run
   */
  private fetchMessageIfWanted(run: Run): void {
    const { api, channelId, state } = run;
    if (!api || channelId === null || !state.messageWanted || !state.available) return;
    if (run.messageFetching || run.timers.message) return;
    run.messageFetching = true;
    void api
      .latestMessage(channelId)
      .then((message) => {
        if (this.run !== run) return;
        this.messageOutage.answered();
        if (state.setLatestMessage(message)) this.markDirty(run);
      })
      .catch((error: unknown) => {
        if (this.run !== run) return;
        const kind = errorKind(error);
        this.messageOutage.failed(kind, failureReport(error));
        if (kind === "forbidden" || kind === "not-found") {
          // No access to the channel (or it is gone): new messages still arrive live.
          state.setLatestMessage(null);
          return;
        }
        run.timers.message = setTimeout(() => {
          run.timers.message = null;
          this.fetchMessageIfWanted(run);
        }, MESSAGE_RETRY_MS);
      })
      .finally(() => {
        run.messageFetching = false;
      });
  }

  /**
   * Ask the gateway for members that are online or in voice but have no name yet (throttled).
   * @param run the run
   */
  private requestUnknownMembers(run: Run): void {
    const gateway = run.gateway;
    if (!gateway?.connected || run.timers.members) return;
    const ids = run.state.unknownMemberIds().filter((id) => !run.requested.has(id));
    if (ids.length === 0) return;
    const now = Date.now();
    // The clock was set back: count the last request as made just now, so the gap (checked again
    // when the timer fires) still ends instead of lasting until the clock has caught up.
    if (run.lastMemberRequestAt > now) run.lastMemberRequestAt = now;
    const wait = run.lastMemberRequestAt + MEMBER_REQUEST_GAP_MS - now;
    if (wait > 0) {
      run.timers.members = setTimeout(() => {
        run.timers.members = null;
        this.requestUnknownMembers(run);
      }, wait);
      return;
    }
    for (const id of ids) run.requested.add(id);
    run.lastMemberRequestAt = Date.now();
    gateway.requestMembers(run.guildId, ids);
  }
}

/**
 * The card of a problem the user has to fix.
 * @param kind why the gateway gave up
 * @returns the message card
 */
function fatalCard(kind: GatewayFatal): DiscordCard {
  switch (kind) {
    case "auth":
      return messageCard(
        "unauthorized",
        "Bot token invalid",
        "Discord rejected the token. Please check it under Content → Discord.",
      );
    case "intents":
      return messageCard(
        "forbidden",
        "Intents not enabled",
        "Turn on the Presence and Server Members intents (and Message Content for a channel) on the bot's page in the Developer Portal.",
      );
    default:
      return messageCard("internal", "Discord refused the connection", "Retrying in 10 minutes.");
  }
}

/**
 * The card of a passing problem before any data arrived.
 * @param kind what went wrong
 * @returns the message card
 */
function troubleCard(kind: GatewayTrouble): DiscordCard {
  switch (kind) {
    case "network":
      return messageCard("offline", "No connection to Discord", "Retrying automatically.");
    case "rate":
      return messageCard("rate-limited", "Discord asks to wait", "Retrying automatically.");
    default:
      return messageCard("unresponsive", "Discord is not responding", "Retrying automatically.");
  }
}
