/**
 * A small client for Discord's gateway (the WebSocket that pushes live events), enough for one
 * bot that watches one server: Hello → Identify (or Resume), heartbeats with the first one
 * jittered, zombie detection (no ACK), Reconnect/Invalid Session handling, resuming after a drop
 * and the close codes after which a reconnect is pointless. JSON encoding without compression.
 *
 * The socket and the REST call for the gateway address are injected, so the protocol is
 * unit-tested without a network (fake socket, fake timers). In the app the socket is Electron's
 * `net.WebSocket` (Chromium's network stack: system proxy and certificate store apply).
 *
 * The token is only ever put into the Identify and Resume payloads; it is never logged.
 */

import * as z from "zod";
import { DISCORD_GATEWAY_URL_PATTERN, errorKind } from "./api";
import type { GatewayInfo } from "./api";
import { networkCause } from "../../../core/http";
import type { GatewaySocket } from "../../../sourcekit/host/gatewaySocket";
import { failureReport } from "../../../sourcekit/host/polling/failureReport";

/** A passing problem: the gateway keeps trying. */
export type GatewayTrouble = "network" | "server" | "rate";
/** A problem only the user can fix: the gateway stops. */
export type GatewayFatal = "auth" | "intents" | "internal";

/** What the gateway needs from its environment. */
export interface GatewayDeps {
  readonly token: string;
  readonly intents: number;
  readonly createSocket: (url: string) => GatewaySocket;
  /** GET /gateway/bot (address and identify budget). */
  readonly loadGateway: () => Promise<GatewayInfo>;
  /** Every dispatch event (op 0), READY and RESUMED included. */
  readonly onDispatch: (type: string, data: unknown) => void;
  /** A session started (true: READY, a new session; false: RESUMED, the missed events follow). */
  readonly onConnected: (fresh: boolean) => void;
  /** The connection is lost or cannot be made right now; a retry is planned. The report is for the log (codes only). */
  readonly onTrouble: (kind: GatewayTrouble, report: string) => void;
  /** The gateway gave up (wrong token, intents not allowed, a protocol problem). */
  readonly onFatal: (kind: GatewayFatal, report: string) => void;
  /** Random number in [0, 1) for the heartbeat jitter (default Math.random). */
  readonly random?: () => number;
}

/** Query of every gateway connection: API version 10, JSON, no compression. */
const QUERY = "/?v=10&encoding=json";
const RETRY_BASE_MS = 1000;
const RETRY_MAX_MS = 60_000;
/** After a rate limit (REST 429 or no identify left) the next try waits at least this long. */
const RATE_LIMIT_MIN_MS = 60_000;
/** Invalid Session asks for a random wait of one to five seconds before the next try. */
const INVALID_SESSION_MIN_MS = 1000;
const INVALID_SESSION_SPAN_MS = 4000;
/** The longest heartbeat interval accepted from Hello (Discord sends about 41 s). */
const MAX_HEARTBEAT_MS = 600_000;
/** How long a new socket may take to say Hello. Without a heartbeat nothing else would notice a dead connection. */
const HELLO_TIMEOUT_MS = 30_000;
/** Failed attempts in a row after which the session is given up: its resume address may be gone for good. */
const MAX_RESUME_ATTEMPTS = 5;
/** Reconnects without a session in between after which they count as trouble: one or two are everyday life. */
const SILENT_RECONNECTS = 3;
/** Members of a server above this size are sent online only (the highest value allowed). */
const LARGE_THRESHOLD = 250;
/** Close code of a deliberate reconnect that keeps the session resumable (1000/1001 end it). */
const CLOSE_KEEP_SESSION = 4000;
const CLOSE_NORMAL = 1000;

/** Close codes after which reconnecting does not help (Discord's table: "Reconnect: false"). */
const FATAL_CLOSE_CODES: Readonly<Record<number, GatewayFatal>> = {
  4004: "auth",
  4010: "internal",
  4011: "internal",
  4012: "internal",
  4013: "intents",
  4014: "intents",
};
/** Close codes after which the session cannot be resumed (invalid seq, session timed out). */
const NEW_SESSION_CLOSE_CODES: ReadonlySet<number> = new Set([4007, 4009]);

const PayloadSchema = z.object({
  op: z.number().int(),
  d: z.unknown().optional(),
  s: z.number().int().nullable().optional(),
  t: z.string().nullable().optional(),
});
const HelloSchema = z.object({ heartbeat_interval: z.number().positive().max(MAX_HEARTBEAT_MS) });
const ReadySchema = z.object({
  session_id: z.string().min(1).max(256),
  resume_gateway_url: z.string().regex(DISCORD_GATEWAY_URL_PATTERN),
});

/**
 * The close code of a close event.
 * @param event the event of the socket
 * @returns the code, or 0 when there is none
 */
function closeCode(event: unknown): number {
  const code = (event as { code?: unknown } | null)?.code;
  return typeof code === "number" ? code : 0;
}

/** One gateway connection with its session (one per watched server). */
export class Gateway {
  private readonly deps: GatewayDeps;
  private readonly random: () => number;
  private socket: GatewaySocket | null = null;
  private running = false;
  /** True between READY/RESUMED and the end of the socket. */
  private ready = false;
  private sessionId: string | null = null;
  private resumeUrl: string | null = null;
  private seq: number | null = null;
  private acked = true;
  /** The next heartbeat; before Hello the limit for its arrival. */
  private heartbeat: ReturnType<typeof setTimeout> | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private attempts = 0;
  /** Reconnects since the last session that no close event or failed request explains. */
  private silent = 0;
  /** Counts stops and dropped sockets: a connection attempt started before one is abandoned. */
  private epoch = 0;

  /**
   * @param deps the token, intents, socket factory and callbacks
   */
  constructor(deps: GatewayDeps) {
    this.deps = deps;
    this.random = deps.random ?? Math.random;
  }

  /**
   * Whether the session is up (events arrive).
   * @returns true between READY/RESUMED and the end of the socket
   */
  get connected(): boolean {
    return this.ready;
  }

  /** Connect (no effect while running). */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.attempts = 0;
    this.silent = 0;
    this.schedule(0);
  }

  /** Close the connection and end the session. */
  stop(): void {
    this.running = false;
    this.epoch += 1;
    this.clearTimers();
    const socket = this.socket;
    this.socket = null;
    this.ready = false;
    this.sessionId = null;
    this.resumeUrl = null;
    this.seq = null;
    socket?.close(CLOSE_NORMAL);
  }

  /**
   * Reconnect soon and resume the session (the system woke up: the socket may be dead).
   * @param delayMs the wait before the new connection
   */
  reconnectSoon(delayMs: number): void {
    if (!this.running) return;
    this.dropSocket();
    this.schedule(delayMs);
  }

  /**
   * Reconnect for a reason that belongs to the protocol. Only when that goes on without a session in between, it is
   * trouble: otherwise the display would stay empty and nobody could tell why.
   * @param delayMs the wait before the new connection
   * @param cause why, for the log
   */
  private reconnectSilently(delayMs: number, cause: string): void {
    this.silent += 1;
    if (this.silent >= SILENT_RECONNECTS) this.deps.onTrouble("server", `server: ${cause}`);
    this.reconnectSoon(delayMs);
  }

  /**
   * Ask for members the gateway did not send yet (op 8, by ID; at most 100 per request).
   * @param guildId the server
   * @param userIds the members wanted
   */
  requestMembers(guildId: string, userIds: readonly string[]): void {
    if (!this.ready || userIds.length === 0) return;
    this.send({ op: 8, d: { guild_id: guildId, user_ids: userIds.slice(0, 100), presences: false } });
  }

  /**
   * Plan the next connection attempt.
   * @param delayMs the wait
   */
  private schedule(delayMs: number): void {
    if (this.retry) clearTimeout(this.retry);
    this.retry = setTimeout(() => {
      this.retry = null;
      void this.open();
    }, delayMs);
  }

  /**
   * The next wait of the exponential backoff.
   * @returns the wait in milliseconds (1 s … 60 s)
   */
  private backoff(): number {
    this.attempts += 1;
    return Math.min(RETRY_BASE_MS * 2 ** (this.attempts - 1), RETRY_MAX_MS);
  }

  /**
   * Open a socket: to the resume address with a session, else to a fresh gateway address. Only a
   * timer of schedule() calls it, and stop() clears that timer, so the gateway is running here.
   */
  private async open(): Promise<void> {
    const epoch = this.epoch;
    let base: string;
    if (this.sessionId !== null && this.resumeUrl !== null) {
      base = this.resumeUrl;
    } else {
      let info: GatewayInfo;
      try {
        info = await this.deps.loadGateway();
      } catch (error) {
        if (this.running && epoch === this.epoch) this.restFailed(error);
        return;
      }
      if (!this.running || epoch !== this.epoch) return;
      if (info.remaining === 0) {
        // The daily identify budget is used up: wait for its reset instead of losing the token.
        this.deps.onTrouble("rate", "rate: no identify left");
        this.schedule(Math.max(info.resetAfterMs, RATE_LIMIT_MIN_MS));
        return;
      }
      base = info.url;
    }
    let socket: GatewaySocket;
    try {
      socket = this.deps.createSocket(`${base.replace(/\/$/, "")}${QUERY}`);
    } catch (error) {
      this.lost(networkCause(error) ?? "no socket");
      return;
    }
    this.socket = socket;
    this.acked = true;
    // Events of a socket that was replaced meanwhile are ignored.
    socket.addEventListener("message", (event) => {
      if (this.socket === socket) this.receive(event);
    });
    socket.addEventListener("close", (event) => {
      if (this.socket === socket) this.closed(closeCode(event));
    });
    // Hello replaces this timer with the heartbeat; the end of the socket clears it.
    this.heartbeat = setTimeout(() => {
      this.dropSocket();
      this.lost("no Hello");
    }, HELLO_TIMEOUT_MS);
  }

  /**
   * The REST call for the gateway address failed.
   * @param error what it threw
   */
  private restFailed(error: unknown): void {
    const kind = errorKind(error);
    const report = failureReport(error);
    if (kind === "auth") {
      this.running = false;
      this.deps.onFatal("auth", report);
      return;
    }
    if (kind === "rate") {
      this.deps.onTrouble("rate", report);
      this.schedule(Math.max(this.backoff(), RATE_LIMIT_MIN_MS));
      return;
    }
    this.deps.onTrouble(kind === "network" ? "network" : "server", report);
    this.schedule(this.backoff());
  }

  /**
   * Handle one frame from the socket.
   * @param event the message event
   */
  private receive(event: unknown): void {
    const data = (event as { data?: unknown } | null)?.data;
    if (typeof data !== "string") return;
    let payload: z.infer<typeof PayloadSchema>;
    try {
      payload = PayloadSchema.parse(JSON.parse(data));
    } catch {
      return;
    }
    if (typeof payload.s === "number") this.seq = payload.s;
    switch (payload.op) {
      case 10:
        this.hello(payload.d);
        break;
      case 11:
        this.acked = true;
        break;
      case 1:
        this.sendHeartbeat();
        break;
      case 7:
        // Reconnect: resume on a new socket.
        this.reconnectSilently(0, "reconnect asked for");
        break;
      case 9:
        // Invalid Session: resumable only when d is true; wait 1–5 s either way.
        if (payload.d !== true) this.forgetSession();
        this.reconnectSilently(
          INVALID_SESSION_MIN_MS + Math.floor(this.random() * INVALID_SESSION_SPAN_MS),
          "invalid session",
        );
        break;
      case 0:
        this.dispatch(payload.t ?? "", payload.d);
        break;
      default:
        break;
    }
  }

  /**
   * Hello: start the heartbeat, then identify or resume.
   * @param data the Hello payload
   */
  private hello(data: unknown): void {
    const parsed = HelloSchema.safeParse(data);
    if (!parsed.success) {
      this.reconnectSilently(this.backoff(), "unreadable Hello");
      return;
    }
    const interval = parsed.data.heartbeat_interval;
    const beat = (delay: number): void => {
      this.heartbeat = setTimeout(() => {
        if (!this.acked) {
          // No ACK for the last heartbeat: the connection is a zombie. Resume on a new one.
          this.reconnectSilently(0, "no heartbeat answer");
          return;
        }
        this.sendHeartbeat();
        beat(interval);
      }, delay);
    };
    this.clearHeartbeat();
    beat(Math.floor(interval * this.random()));
    if (this.sessionId !== null) {
      this.send({ op: 6, d: { token: this.deps.token, session_id: this.sessionId, seq: this.seq } });
    } else {
      this.send({
        op: 2,
        d: {
          token: this.deps.token,
          intents: this.deps.intents,
          properties: { os: process.platform, browser: "Glimmer", device: "Glimmer" },
          large_threshold: LARGE_THRESHOLD,
        },
      });
    }
  }

  /**
   * A dispatch event: remember the session from READY, then hand the event on.
   * @param type the event name
   * @param data the event payload
   */
  private dispatch(type: string, data: unknown): void {
    if (type === "READY") {
      const parsed = ReadySchema.safeParse(data);
      if (parsed.success) {
        this.sessionId = parsed.data.session_id;
        this.resumeUrl = parsed.data.resume_gateway_url;
      }
      this.ready = true;
      this.attempts = 0;
      this.silent = 0;
      this.deps.onConnected(true);
    } else if (type === "RESUMED") {
      this.ready = true;
      this.attempts = 0;
      this.silent = 0;
      this.deps.onConnected(false);
    }
    this.deps.onDispatch(type, data);
  }

  /**
   * The socket closed by itself.
   * @param code its close code
   */
  private closed(code: number): void {
    this.socket = null;
    this.ready = false;
    this.clearHeartbeat();
    const fatal = FATAL_CLOSE_CODES[code];
    if (fatal) {
      this.running = false;
      this.forgetSession();
      this.deps.onFatal(fatal, `${fatal} close ${code}`);
      return;
    }
    if (NEW_SESSION_CLOSE_CODES.has(code)) this.forgetSession();
    this.lost(`close ${code}`);
  }

  /**
   * The connection is gone: report it and try again after the backoff (resuming when possible).
   * @param cause why, as a code for the log
   */
  private lost(cause: string): void {
    if (this.attempts >= MAX_RESUME_ATTEMPTS) this.forgetSession();
    this.deps.onTrouble("network", `network ${cause}`);
    this.schedule(this.backoff());
  }

  /** Close the current socket without ending the session (it is resumed on the next one). */
  private dropSocket(): void {
    this.epoch += 1;
    const socket = this.socket;
    this.socket = null;
    this.ready = false;
    this.clearHeartbeat();
    socket?.close(CLOSE_KEEP_SESSION);
  }

  /** The next connection identifies anew. */
  private forgetSession(): void {
    this.sessionId = null;
    this.resumeUrl = null;
    this.seq = null;
  }

  /** Send a heartbeat with the last sequence number. */
  private sendHeartbeat(): void {
    this.acked = false;
    this.send({ op: 1, d: this.seq });
  }

  /**
   * Send a payload (dropped when the socket is gone or refuses it; the close event follows then).
   * @param payload the gateway payload
   */
  private send(payload: unknown): void {
    try {
      this.socket?.send(JSON.stringify(payload));
    } catch {
      // The socket is closing; its close event starts the reconnect.
    }
  }

  /** Cancel the heartbeat, or the wait for Hello. */
  private clearHeartbeat(): void {
    if (this.heartbeat) clearTimeout(this.heartbeat);
    this.heartbeat = null;
  }

  /** Cancel the heartbeat and a planned connection attempt. */
  private clearTimers(): void {
    this.clearHeartbeat();
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
  }
}
