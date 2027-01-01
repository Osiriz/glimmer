import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DiscordCardSchema } from "../model";
import type { DiscordCard, DiscordServerCard } from "../model";
import type { FetchLike, FetchResponse } from "./api";
import type { GatewaySocket } from "../../../sourcekit/host/gatewaySocket";
import { DiscordService, LINGER_MS } from "./service";

// Placeholder until a promise hands out its settle function.
const noop = (): void => undefined;

const TOKEN = `${"M".repeat(26)}.${"G".repeat(6)}.${"x".repeat(38)}`;
const GUILD = "123456789012345678";
const OTHER_GUILD = "290926798626999999";
const TEXT = "100000000000000001";
const VOICE = "100000000000000002";
const HASH = "8342729096ea3675442027381ff50dfe";
const uid = (n: number) => `2000000000000000${String(n).padStart(2, "0")}`;

// A JSON response.
function json(status: number, body: unknown): FetchResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => "application/json" },
    json: () => Promise.reject(new Error("json() must not be used")),
    arrayBuffer: () => Promise.resolve(new TextEncoder().encode(JSON.stringify(body)).buffer),
  };
}

// A PNG response.
function png(): FetchResponse {
  return {
    ok: true,
    status: 200,
    headers: { get: () => "image/png" },
    json: () => Promise.reject(new Error("json() must not be used")),
    arrayBuffer: () => Promise.resolve(new Uint8Array([1, 2, 3]).buffer),
  };
}

// A promise that can be released from outside.
function deferred(): { promise: Promise<void>; release: () => void } {
  let release: () => void = noop;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

// A socket that records what is sent and lets the test emit frames and closes.
class FakeSocket implements GatewaySocket {
  readonly sent: { op: number; d: unknown }[] = [];
  readonly closedWith: (number | undefined)[] = [];
  private readonly listeners = new Map<string, ((event: unknown) => void)[]>();

  send(data: string): void {
    const payload = JSON.parse(data) as { op: number; d: unknown };
    this.sent.push(payload);
    // A healthy server acknowledges every heartbeat.
    if (payload.op === 1) this.emit({ op: 11 });
  }

  close(code?: number): void {
    this.closedWith.push(code);
  }

  addEventListener(type: "message" | "close", listener: (event: unknown) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  emit(payload: unknown): void {
    for (const listener of this.listeners.get("message") ?? []) listener({ data: JSON.stringify(payload) });
  }

  dispatch(t: string, d: unknown): void {
    this.emit({ op: 0, t, d });
  }

  closeFromServer(code: number): void {
    for (const listener of this.listeners.get("close") ?? []) listener({ code });
  }
}

// The GUILD_CREATE of the watched server.
function guild(extra: Record<string, unknown> = {}) {
  return {
    id: GUILD,
    name: "Server",
    icon: HASH,
    member_count: 12,
    channels: [
      { id: TEXT, type: 0, name: "general", position: 0 },
      { id: VOICE, type: 2, name: "Lounge", position: 1 },
    ],
    members: [
      { user: { id: uid(1), username: "luca", avatar: HASH } },
      { user: { id: uid(2), username: "mira" } },
    ],
    presences: [
      { user: { id: uid(1) }, status: "online", activities: [{ name: "Valorant", type: 0 }] },
      { user: { id: uid(2) }, status: "idle", activities: [] },
    ],
    voice_states: [{ user_id: uid(1), channel_id: VOICE }],
    ...extra,
  };
}

// The newest message of the channel.
const latest = {
  id: "300000000000000001",
  channel_id: TEXT,
  author: { id: uid(2), username: "mira" },
  content: "hello",
  timestamp: "2026-12-09T12:00:00.000Z",
};

interface World {
  token: string | null;
  gateway: () => FetchResponse | Error;
  messages: () => FetchResponse | Error;
  /** While set, image downloads wait for it. */
  imageGate: Promise<void> | null;
  /** While set, the message request waits for it. */
  messageGate: Promise<void> | null;
}

// A service on a fake Discord (with a fixed heartbeat jitter unless the default is wanted).
function setup(options: { defaultRandom?: boolean } = {}) {
  const world: World = {
    token: TOKEN,
    gateway: () =>
      json(200, {
        url: "wss://gateway.discord.gg",
        session_start_limit: { remaining: 1000, reset_after: 0 },
      }),
    messages: () => json(200, [latest]),
    imageGate: null,
    messageGate: null,
  };
  const calls: URL[] = [];
  const signals: { readonly url: URL; readonly signal: AbortSignal }[] = [];
  let tokenReads = 0;
  const cards: DiscordCard[] = [];
  const sockets: FakeSocket[] = [];
  const log = { info: vi.fn(), notice: vi.fn(), warn: vi.fn() };
  const fetchFn: FetchLike = async (href, init) => {
    const url = new URL(href);
    calls.push(url);
    signals.push({ url, signal: init.signal });
    if (init.signal.aborted) throw new Error("aborted");
    if (url.hostname === "cdn.discordapp.com") {
      if (world.imageGate) await world.imageGate;
      return png();
    }
    const answer = url.pathname.endsWith("/gateway/bot")
      ? world.gateway()
      : await (async () => {
          if (world.messageGate) await world.messageGate;
          return world.messages();
        })();
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const service = new DiscordService({
    loadToken: () => {
      tokenReads += 1;
      return Promise.resolve(world.token);
    },
    fetchFn,
    createSocket: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
    onCard: (card) => cards.push(DiscordCardSchema.parse(card)),
    log,
    ...(options.defaultRandom ? {} : { random: () => 0.5 }),
  });
  const last = (): FakeSocket => {
    const socket = sockets.at(-1);
    if (!socket) throw new Error("no socket yet");
    return socket;
  };
  const lastCard = (): DiscordCard | undefined => cards.at(-1);
  const server = (): DiscordServerCard => {
    const card = lastCard();
    if (card?.kind !== "server") throw new Error("no server card");
    return card;
  };
  const count = (path: string) => calls.filter((url) => url.pathname.endsWith(path)).length;
  const reads = () => tokenReads;
  return { world, service, cards, sockets, log, last, lastCard, server, count, signals, reads };
}

type Setup = ReturnType<typeof setup>;

// Let the pending promises and short timers run (a zero delay set inside a fake timer runs a tick later).
async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) await vi.advanceTimersByTimeAsync(1);
}

// Hello and READY on the current socket.
function session(world: Setup, guilds = [{ id: GUILD }]): FakeSocket {
  const socket = world.last();
  socket.emit({ op: 10, d: { heartbeat_interval: 40_000 } });
  socket.dispatch("READY", { session_id: "s", resume_gateway_url: "wss://resume.discord.gg", guilds });
  return socket;
}

// Start and let the server arrive.
async function live(world: Setup, channelId: string | null = TEXT): Promise<FakeSocket> {
  world.service.start(GUILD, channelId);
  await settle();
  const socket = session(world);
  socket.dispatch("GUILD_CREATE", guild());
  await settle();
  return socket;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.UTC(2026, 11, 9, 12, 5));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("DiscordService live card", () => {
  it("shows the server with avatars, voice and the newest message", async () => {
    const world = setup();
    const socket = await live(world);
    expect(socket.sent[0]).toMatchObject({
      op: 2,
      d: { token: TOKEN, intents: 1 | 2 | 128 | 256 | 512 | 32768 },
    });
    const card = world.server();
    expect(card).toMatchObject({ name: "Server", online: 2, total: 12, stale: false });
    expect(card.icon).toMatch(/^data:image\/png;base64,/);
    expect(card.people.map((person) => person.name)).toEqual(["luca", "mira"]);
    expect(card.voice[0]?.members[0]?.avatar).toMatch(/^data:image\/png;base64,/);
    expect(card.channel?.message).toMatchObject({ author: "mira", text: "hello" });
    expect(world.count("/messages")).toBe(1);
  });

  it("works with the default heartbeat jitter", async () => {
    const world = setup({ defaultRandom: true });
    await live(world);
    expect(world.server().name).toBe("Server");
  });

  it("asks for fewer intents and no message without a channel", async () => {
    const world = setup();
    const socket = await live(world, null);
    expect(socket.sent[0]).toMatchObject({ op: 2, d: { intents: 1 | 2 | 128 | 256 } });
    expect(world.server().channel).toBeNull();
    expect(world.count("/messages")).toBe(0);
  });

  it("publishes changes at most every three seconds and skips unchanged cards", async () => {
    const world = setup();
    const socket = await live(world);
    const published = world.cards.length;
    socket.dispatch("GUILD_UPDATE", { id: GUILD, name: "Server", icon: HASH });
    await settle();
    expect(world.cards).toHaveLength(published);
    socket.dispatch("GUILD_UPDATE", { id: GUILD, name: "Renamed", icon: HASH });
    await settle();
    expect(world.cards).toHaveLength(published);
    await vi.advanceTimersByTimeAsync(3000);
    await settle();
    expect(world.server().name).toBe("Renamed");
    socket.dispatch("TYPING_START", { guild_id: GUILD });
    await settle();
    expect(world.cards).toHaveLength(published + 1);
  });

  it("builds once more when something changed during a build", async () => {
    const world = setup();
    const gate = deferred();
    world.world.imageGate = gate.promise;
    const socket = await live(world);
    expect(world.cards).toHaveLength(0);
    socket.dispatch("GUILD_UPDATE", { id: GUILD, name: "Renamed", icon: HASH });
    await settle();
    gate.release();
    world.world.imageGate = null;
    await settle();
    await vi.advanceTimersByTimeAsync(3000);
    await settle();
    expect(world.server().name).toBe("Renamed");
  });

  it("asks the gateway for members without a name, throttled", async () => {
    const world = setup();
    const socket = await live(world);
    const requests = () => socket.sent.filter((payload) => payload.op === 8);
    socket.dispatch("PRESENCE_UPDATE", { guild_id: GUILD, user: { id: uid(3) }, status: "online" });
    expect(requests()).toHaveLength(1);
    expect(requests()[0]?.d).toMatchObject({ guild_id: GUILD, user_ids: [uid(3)] });
    socket.dispatch("PRESENCE_UPDATE", { guild_id: GUILD, user: { id: uid(3) }, status: "idle" });
    socket.dispatch("PRESENCE_UPDATE", { guild_id: GUILD, user: { id: uid(4) }, status: "online" });
    socket.dispatch("PRESENCE_UPDATE", { guild_id: GUILD, user: { id: uid(5) }, status: "online" });
    expect(requests()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(requests()).toHaveLength(2);
    expect(requests()[1]?.d).toMatchObject({ user_ids: [uid(4), uid(5)] });
  });
});

describe("DiscordService message cards", () => {
  it("asks for a token and connects once one is stored", async () => {
    const world = setup();
    world.world.token = null;
    world.service.start(GUILD, TEXT);
    await settle();
    expect(world.lastCard()).toMatchObject({ kind: "message", reason: "no-credential" });
    expect(world.sockets).toHaveLength(0);
    world.world.token = TOKEN;
    await vi.advanceTimersByTimeAsync(30_000);
    await settle();
    expect(world.sockets).toHaveLength(1);
  });

  it("reads the token again when the mode is shown again", async () => {
    const world = setup();
    world.world.token = null;
    world.service.start(GUILD, TEXT);
    await settle();
    world.service.stop();
    world.world.token = TOKEN;
    world.service.start(GUILD, TEXT);
    await settle();
    expect(world.sockets).toHaveLength(1);
  });

  it("explains a rejected token and tries again after ten minutes", async () => {
    const world = setup();
    world.world.gateway = () => json(401, {});
    world.service.start(GUILD, TEXT);
    await settle();
    expect(world.lastCard()).toMatchObject({ kind: "message", reason: "unauthorized" });
    expect(world.log.warn).toHaveBeenCalled();
    for (const [message] of world.log.warn.mock.calls) expect(String(message)).not.toContain(TOKEN);
    world.world.gateway = () =>
      json(200, { url: "wss://gateway.discord.gg", session_start_limit: { remaining: 1, reset_after: 0 } });
    await vi.advanceTimersByTimeAsync(600_000);
    await settle();
    expect(world.sockets).toHaveLength(1);
  });

  it("retries a refused connection at once when the mode is shown again", async () => {
    const world = setup();
    world.service.start(GUILD, TEXT);
    await settle();
    session(world).closeFromServer(4014);
    await settle();
    expect(world.lastCard()).toMatchObject({ kind: "message", reason: "forbidden" });
    world.service.stop();
    world.service.start(GUILD, TEXT);
    await settle();
    expect(world.sockets).toHaveLength(2);
  });

  it("restarts a refused gateway of the shown server", async () => {
    const world = setup();
    world.service.start(GUILD, TEXT);
    await settle();
    session(world).closeFromServer(4010);
    await settle();
    expect(world.lastCard()).toMatchObject({ kind: "message", reason: "internal" });
    world.service.start(GUILD, TEXT);
    await settle();
    expect(world.sockets).toHaveLength(2);
  });

  it("says when the bot is not on the server", async () => {
    const world = setup();
    world.service.start(GUILD, TEXT);
    await settle();
    session(world, [{ id: OTHER_GUILD }]);
    await settle();
    expect(world.lastCard()).toMatchObject({ kind: "message", reason: "not-found" });
  });

  it.each([
    [() => new Error("offline"), "offline"],
    [() => json(429, {}), "rate-limited"],
    [() => json(503, {}), "unresponsive"],
  ] as const)("explains trouble before any data arrived (%#)", async (answer, reason) => {
    const world = setup();
    world.world.gateway = answer;
    world.service.start(GUILD, TEXT);
    await settle();
    expect(world.lastCard()).toMatchObject({ kind: "message", reason });
  });

  it("logs the same trouble once", async () => {
    const world = setup();
    world.world.gateway = () => new Error("offline");
    world.service.start(GUILD, TEXT);
    await settle();
    await vi.advanceTimersByTimeAsync(1000);
    await settle();
    expect(world.log.warn).toHaveBeenCalledTimes(1);
  });

  it("shows nothing while the first data is on its way", async () => {
    const world = setup();
    world.service.start(GUILD, TEXT);
    await settle();
    session(world);
    await settle();
    expect(world.cards).toEqual([]);
  });
});

describe("DiscordService connection loss", () => {
  it("marks the card stale after 30 s and live again after the resume", async () => {
    const world = setup();
    const socket = await live(world);
    socket.closeFromServer(1006);
    await settle();
    expect(world.server().stale).toBe(false);
    await vi.advanceTimersByTimeAsync(30_000);
    await settle();
    expect(world.server().stale).toBe(true);
    const next = world.last();
    expect(next).not.toBe(socket);
    next.emit({ op: 10, d: { heartbeat_interval: 40_000 } });
    expect(next.sent[0]?.op).toBe(6);
    next.dispatch("RESUMED", null);
    await vi.advanceTimersByTimeAsync(3000);
    await settle();
    expect(world.server().stale).toBe(false);
  });

  it("does not mark the card stale when the resume is quick", async () => {
    const world = setup();
    const socket = await live(world);
    socket.closeFromServer(1006);
    await vi.advanceTimersByTimeAsync(1000);
    world.last().emit({ op: 10, d: { heartbeat_interval: 40_000 } });
    world.last().dispatch("RESUMED", null);
    await vi.advanceTimersByTimeAsync(60_000);
    await settle();
    expect(world.cards.every((card) => card.kind !== "server" || !card.stale)).toBe(true);
  });

  it("resumes soon after the system woke up", async () => {
    const world = setup();
    const socket = await live(world);
    world.service.refreshSoon();
    expect(socket.closedWith).toEqual([4000]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(world.sockets).toHaveLength(2);
    expect(world.count("/gateway/bot")).toBe(1);
  });
});

describe("DiscordService newest message", () => {
  it("reads the next newest message when the shown one is deleted", async () => {
    const world = setup();
    const socket = await live(world);
    socket.dispatch("MESSAGE_DELETE", { id: latest.id, channel_id: TEXT, guild_id: GUILD });
    await settle();
    expect(world.count("/messages")).toBe(2);
  });

  it("reads the message once while a read is in flight", async () => {
    const world = setup();
    const gate = deferred();
    world.world.messageGate = gate.promise;
    const socket = await live(world);
    socket.dispatch("GUILD_UPDATE", { id: GUILD, name: "Renamed", icon: HASH });
    await settle();
    expect(world.count("/messages")).toBe(1);
    gate.release();
    await settle();
  });

  it("gives up on a channel it cannot read", async () => {
    const world = setup();
    world.world.messages = () => json(403, {});
    const socket = await live(world);
    expect(world.log.warn).toHaveBeenCalledTimes(1);
    socket.dispatch("GUILD_UPDATE", { id: GUILD, name: "Renamed", icon: HASH });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(world.count("/messages")).toBe(1);
    expect(world.server().channel?.message).toBeNull();
  });

  it("tries again a minute after a passing failure", async () => {
    const world = setup();
    world.world.messages = () => json(500, {});
    const socket = await live(world);
    socket.dispatch("GUILD_UPDATE", { id: GUILD, name: "Renamed", icon: HASH });
    await settle();
    expect(world.count("/messages")).toBe(1);
    world.world.messages = () => json(200, [latest]);
    await vi.advanceTimersByTimeAsync(60_000);
    await settle();
    expect(world.count("/messages")).toBe(2);
    await vi.advanceTimersByTimeAsync(3000);
    expect(world.server().channel?.message?.text).toBe("hello");
  });

  it("drops a message that arrives after the run ended", async () => {
    const world = setup();
    const gate = deferred();
    world.world.messageGate = gate.promise;
    await live(world);
    world.service.forget();
    gate.release();
    await settle();
    expect(world.log.warn).not.toHaveBeenCalled();
    world.world.messages = () => json(500, {});
    const other = setup();
    other.world.messageGate = gate.promise;
    await live(other);
    expect(other.count("/messages")).toBe(1);
  });

  it("drops a failure that arrives after the run ended", async () => {
    const world = setup();
    const gate = deferred();
    world.world.messageGate = gate.promise;
    world.world.messages = () => json(500, {});
    await live(world);
    world.service.forget();
    gate.release();
    await settle();
    expect(world.log.warn).not.toHaveBeenCalled();
  });
});

describe("DiscordService stop, linger and switch", () => {
  it("keeps the connection after stop and shows the card again at once", async () => {
    const world = setup();
    const socket = await live(world);
    const published = world.cards.length;
    world.service.stop();
    world.service.stop();
    socket.dispatch("GUILD_UPDATE", { id: GUILD, name: "While hidden", icon: HASH });
    await vi.advanceTimersByTimeAsync(5000);
    expect(world.cards).toHaveLength(published);
    world.service.start(GUILD, TEXT);
    await settle();
    expect(world.cards).toHaveLength(published + 1);
    expect(world.server().name).toBe("While hidden");
    expect(world.sockets).toHaveLength(1);
    expect(world.count("/gateway/bot")).toBe(1);
  });

  it("drops a planned publish when the mode is left", async () => {
    const world = setup();
    const socket = await live(world);
    const published = world.cards.length;
    socket.dispatch("GUILD_UPDATE", { id: GUILD, name: "Renamed", icon: HASH });
    world.service.stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(world.cards).toHaveLength(published);
  });

  it("closes the connection when the linger time is over", async () => {
    const world = setup();
    const socket = await live(world);
    world.service.stop();
    await vi.advanceTimersByTimeAsync(LINGER_MS - 1);
    expect(socket.closedWith).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(socket.closedWith).toEqual([1000]);
    world.service.start(GUILD, TEXT);
    await settle();
    expect(world.sockets).toHaveLength(2);
  });

  it("closes at once when nothing is worth keeping", async () => {
    const world = setup();
    world.world.token = null;
    world.service.start(GUILD, TEXT);
    await settle();
    world.service.stop();
    world.world.token = TOKEN;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(world.sockets).toHaveLength(0);
    world.service.stop();
  });

  it("closes the old connection for another server or channel", async () => {
    const world = setup();
    const socket = await live(world);
    world.service.start(GUILD, null);
    expect(socket.closedWith).toEqual([1000]);
    await settle();
    expect(world.sockets).toHaveLength(2);
  });

  it("drops the token read of a run that was replaced", async () => {
    const world = setup();
    world.service.start(GUILD, TEXT);
    world.service.start(OTHER_GUILD, TEXT);
    await settle();
    expect(world.sockets).toHaveLength(1);
  });

  it("drops a card that is ready after stop", async () => {
    const world = setup();
    const gate = deferred();
    world.world.imageGate = gate.promise;
    await live(world);
    world.service.stop();
    gate.release();
    await settle();
    expect(world.cards).toEqual([]);
  });

  it("forgets everything at once and does nothing without a run", async () => {
    const world = setup();
    world.service.forget();
    world.service.stop();
    world.service.refreshSoon();
    const socket = await live(world);
    world.service.forget();
    expect(socket.closedWith).toEqual([1000]);
  });
});

/**
 * The heartbeats a socket sent.
 * @param socket the fake socket
 * @returns the payloads with op 1
 */
const heartbeats = (socket: FakeSocket) => socket.sent.filter((payload) => payload.op === 1);

/**
 * The member requests a socket sent.
 * @param socket the fake socket
 * @returns the payloads with op 8
 */
const requests = (socket: FakeSocket) => socket.sent.filter((payload) => payload.op === 8);

describe("DiscordService starting and showing again", () => {
  it("closes the old connection when another server with the same channel is picked", async () => {
    const world = setup();
    const socket = await live(world);
    world.service.start(OTHER_GUILD, TEXT);
    expect(socket.closedWith).toEqual([1000]);
    await settle();
    expect(world.sockets).toHaveLength(2);
  });

  it("keeps a lingering connection that was shown again, also after the linger time", async () => {
    const world = setup();
    const socket = await live(world);
    world.service.stop();
    world.service.start(GUILD, TEXT);
    await vi.advanceTimersByTimeAsync(LINGER_MS + 1000);
    expect(socket.closedWith).toEqual([]);
    expect(world.sockets).toHaveLength(1);
  });

  it("connects once when started again before the token was read", async () => {
    const world = setup();
    world.service.start(GUILD, TEXT);
    world.service.start(GUILD, TEXT);
    await settle();
    expect(world.sockets).toHaveLength(1);
    expect(world.reads()).toBe(1);
  });

  it("opens one gateway when started twice while a stored token is being read", async () => {
    const world = setup();
    world.world.token = null;
    world.service.start(GUILD, TEXT);
    await settle();
    world.world.token = TOKEN;
    world.service.start(GUILD, TEXT);
    world.service.start(GUILD, TEXT);
    await settle();
    expect(world.sockets).toHaveLength(1);
  });

  it("does not call a card stale before the first session event", async () => {
    const world = setup();
    world.service.start(GUILD, TEXT);
    await settle();
    const socket = world.last();
    socket.emit({ op: 10, d: { heartbeat_interval: 40_000 } });
    socket.dispatch("GUILD_CREATE", guild());
    await settle();
    expect(world.server().stale).toBe(false);
  });

  it("does not read the token or restart the gateway again for a connection that is up", async () => {
    const world = setup();
    await live(world);
    world.service.start(GUILD, TEXT);
    await settle();
    expect(world.reads()).toBe(1);
    expect(world.sockets).toHaveLength(1);
  });

  it("tries a refused connection again without reading the token again", async () => {
    const world = setup();
    world.service.start(GUILD, TEXT);
    await settle();
    session(world).closeFromServer(4014);
    await settle();
    world.service.start(GUILD, TEXT);
    await settle();
    expect(world.sockets).toHaveLength(2);
    expect(world.reads()).toBe(1);
  });

  it("keeps one retry timer when the missing token is asked for again", async () => {
    const world = setup();
    world.world.token = null;
    world.service.start(GUILD, TEXT);
    await settle();
    world.service.start(GUILD, TEXT);
    await settle();
    expect(vi.getTimerCount()).toBe(1);
  });

  it("drops the token read of a run that was replaced without asking Discord anything", async () => {
    const world = setup();
    world.service.start(GUILD, TEXT);
    world.service.start(OTHER_GUILD, TEXT);
    await settle();
    expect(world.count("/gateway/bot")).toBe(1);
  });

  it("does not throw when told to resume while there is no gateway", async () => {
    const world = setup();
    world.world.token = null;
    world.service.start(GUILD, TEXT);
    await settle();
    expect(() => world.service.refreshSoon()).not.toThrow();
  });

  it("passes its random source on to the gateway", async () => {
    const spy = vi.spyOn(Math, "random").mockReturnValue(0.9);
    try {
      const world = setup();
      const socket = await live(world);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(heartbeats(socket)).toHaveLength(1);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("DiscordService timers and cleanup", () => {
  it("leaves only the heartbeat once the first card is out", async () => {
    const world = setup();
    await live(world);
    await vi.advanceTimersByTimeAsync(3000);
    expect(vi.getTimerCount()).toBe(1);
  });

  it("leaves nothing behind after forget, not even a planned publish or the linger timer", async () => {
    const world = setup();
    const socket = await live(world);
    socket.dispatch("GUILD_UPDATE", { id: GUILD, name: "Renamed", icon: HASH });
    expect(vi.getTimerCount()).toBeGreaterThan(1);
    world.service.forget();
    expect(vi.getTimerCount()).toBe(0);
    const lingering = setup();
    await live(lingering);
    lingering.service.stop();
    lingering.service.forget();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("aborts the requests of a run that was closed", async () => {
    const world = setup();
    await live(world);
    expect(world.signals.some((entry) => entry.url.pathname.endsWith("/gateway/bot"))).toBe(true);
    expect(world.signals.every((entry) => !entry.signal.aborted)).toBe(true);
    world.service.forget();
    const gateway = world.signals.filter((entry) => entry.url.pathname.endsWith("/gateway/bot"));
    expect(gateway.every((entry) => entry.signal.aborted)).toBe(true);
  });

  it("downloads the avatars again for a new run after forget", async () => {
    const world = setup();
    await live(world);
    const first = world.count(".png");
    expect(first).toBeGreaterThan(0);
    world.service.forget();
    await live(world);
    expect(world.count(".png")).toBe(2 * first);
  });

  it("drops a planned publish at stop and plans none while the mode is not shown", async () => {
    const world = setup();
    const socket = await live(world);
    await vi.advanceTimersByTimeAsync(3000);
    const idle = vi.getTimerCount();
    socket.dispatch("GUILD_UPDATE", { id: GUILD, name: "Renamed", icon: HASH });
    expect(vi.getTimerCount()).toBe(idle + 1);
    world.service.stop();
    // Only the linger timer is added: the publish timer is gone.
    expect(vi.getTimerCount()).toBe(idle + 1);
    socket.dispatch("GUILD_UPDATE", { id: GUILD, name: "Renamed again", icon: HASH });
    expect(vi.getTimerCount()).toBe(idle + 1);
  });

  it("plans one publish at a time", async () => {
    const world = setup();
    const socket = await live(world);
    socket.dispatch("GUILD_UPDATE", { id: GUILD, name: "One", icon: HASH });
    const planned = vi.getTimerCount();
    socket.dispatch("GUILD_UPDATE", { id: GUILD, name: "Two", icon: HASH });
    expect(vi.getTimerCount()).toBe(planned);
  });

  it("plans nothing when a session is resumed and the card was not stale", async () => {
    const world = setup();
    const socket = await live(world);
    const before = vi.getTimerCount();
    socket.dispatch("RESUMED", null);
    expect(vi.getTimerCount()).toBe(before);
  });

  it("closes at once when the mode is left after the gateway gave up", async () => {
    const world = setup();
    world.service.start(GUILD, TEXT);
    await settle();
    session(world).closeFromServer(4014);
    await settle();
    world.service.stop();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(LINGER_MS + 600_000);
    expect(world.sockets).toHaveLength(1);
  });
});

describe("DiscordService building the card", () => {
  it("does not build two cards at once: a change during a build waits for the throttle", async () => {
    const world = setup();
    const gate = deferred();
    world.world.imageGate = gate.promise;
    const socket = await live(world);
    socket.dispatch("GUILD_UPDATE", { id: GUILD, name: "Renamed", icon: HASH });
    await settle();
    gate.release();
    world.world.imageGate = null;
    await settle();
    expect(world.cards).toHaveLength(1);
    expect(world.server().name).toBe("Server");
    await vi.advanceTimersByTimeAsync(3000);
    await settle();
    expect(world.cards).toHaveLength(2);
    expect(world.server().name).toBe("Renamed");
    // Nothing is planned any more: the build that followed was the last one.
    expect(vi.getTimerCount()).toBe(1);
  });

  it("publishes a card that did not change only once", async () => {
    const world = setup();
    const socket = await live(world);
    await vi.advanceTimersByTimeAsync(3000);
    await settle();
    const published = world.cards.length;
    socket.dispatch("GUILD_UPDATE", { id: GUILD, name: "Server", icon: HASH });
    await vi.advanceTimersByTimeAsync(3000);
    await settle();
    expect(world.cards).toHaveLength(published);
  });

  it("drops a card that is ready after the run was closed", async () => {
    const world = setup();
    const gate = deferred();
    world.world.imageGate = gate.promise;
    await live(world);
    world.service.forget();
    gate.release();
    await settle();
    expect(world.cards).toEqual([]);
  });

  it("does not use a message that arrives after the run was closed", async () => {
    const world = setup();
    const gate = deferred();
    world.world.messageGate = gate.promise;
    await live(world);
    world.service.forget();
    const downloads = world.count(".png");
    gate.release();
    await settle();
    await vi.advanceTimersByTimeAsync(3000);
    expect(world.count(".png")).toBe(downloads);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("DiscordService newest message failures", () => {
  it("gives up on a channel that is gone and logs the kind", async () => {
    const world = setup();
    world.world.messages = () => json(404, {});
    const socket = await live(world);
    expect(String(world.log.warn.mock.calls[0]?.[0])).toContain("not-found");
    socket.dispatch("GUILD_UPDATE", { id: GUILD, name: "Renamed", icon: HASH });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(world.count("/messages")).toBe(1);
  });

  it("logs the kind of a passing failure and retries", async () => {
    const world = setup();
    world.world.messages = () => json(500, {});
    await live(world);
    expect(String(world.log.warn.mock.calls[0]?.[0])).toContain("server");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(world.count("/messages")).toBe(2);
  });
});

describe("DiscordService connection problems", () => {
  it("logs the kind of a connection problem and of a refusal", async () => {
    const world = setup();
    world.world.gateway = () => new Error("offline");
    world.service.start(GUILD, TEXT);
    await settle();
    expect(String(world.log.warn.mock.calls[0]?.[0])).toContain("network");
    const refused = setup();
    refused.service.start(GUILD, TEXT);
    await settle();
    session(refused).closeFromServer(4014);
    await settle();
    expect(String(refused.log.warn.mock.calls[0]?.[0])).toContain("intents");
  });

  it("asks for a name again after a new session", async () => {
    const world = setup();
    const socket = await live(world);
    socket.dispatch("PRESENCE_UPDATE", { guild_id: GUILD, user: { id: uid(3) }, status: "online" });
    expect(requests(socket)).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(11_000);
    socket.closeFromServer(1006);
    await vi.advanceTimersByTimeAsync(1000);
    const next = world.last();
    expect(next).not.toBe(socket);
    next.emit({ op: 10, d: { heartbeat_interval: 40_000 } });
    next.dispatch("RESUMED", null);
    next.dispatch("PRESENCE_UPDATE", { guild_id: GUILD, user: { id: uid(3) }, status: "idle" });
    expect(requests(next)).toHaveLength(1);
  });

  it("plans one member request at a time while waiting for the pause", async () => {
    const world = setup();
    const socket = await live(world);
    socket.dispatch("PRESENCE_UPDATE", { guild_id: GUILD, user: { id: uid(3) }, status: "online" });
    socket.dispatch("PRESENCE_UPDATE", { guild_id: GUILD, user: { id: uid(4) }, status: "online" });
    const planned = vi.getTimerCount();
    socket.dispatch("PRESENCE_UPDATE", { guild_id: GUILD, user: { id: uid(5) }, status: "online" });
    expect(vi.getTimerCount()).toBe(planned);
  });

  it("gives every problem card a title and a text of its own", async () => {
    const cards: DiscordCard[] = [];
    const collect = async (prepare: (world: Setup) => void, finish?: (world: Setup) => void) => {
      const world = setup();
      prepare(world);
      world.service.start(GUILD, TEXT);
      await settle();
      finish?.(world);
      await settle();
      const card = world.lastCard();
      if (card) cards.push(card);
    };
    await collect((world) => {
      world.world.token = null;
    });
    await collect(noop, (world) => session(world, [{ id: OTHER_GUILD }]));
    await collect((world) => {
      world.world.gateway = () => json(401, {});
    });
    await collect(noop, (world) => session(world).closeFromServer(4014));
    await collect(noop, (world) => session(world).closeFromServer(4010));
    await collect((world) => {
      world.world.gateway = () => new Error("offline");
    });
    await collect((world) => {
      world.world.gateway = () => json(429, {});
    });
    await collect((world) => {
      world.world.gateway = () => json(503, {});
    });
    expect(cards).toHaveLength(8);
    for (const card of cards) {
      expect(card.kind).toBe("message");
      if (card.kind === "message") {
        expect(card.title).not.toBe("");
        expect(card.detail).not.toBe("");
      }
    }
    const titles = cards.map((card) => (card.kind === "message" ? card.title : ""));
    expect(new Set(titles).size).toBe(8);
  });
});

describe("DiscordService after the system clock was set back", () => {
  const HOUR = 60 * 60_000;

  it("publishes a change within the throttle, not an hour later", async () => {
    const world = setup();
    const socket = await live(world);
    vi.setSystemTime(Date.now() - HOUR);
    socket.dispatch("GUILD_UPDATE", { id: GUILD, name: "Renamed", icon: HASH });
    await vi.advanceTimersByTimeAsync(3000);
    await settle();
    expect(world.server().name).toBe("Renamed");
  });

  it("asks for unknown members again within the request gap, not an hour later", async () => {
    const world = setup();
    const socket = await live(world);
    const memberRequests = () => socket.sent.filter((payload) => payload.op === 8);
    socket.dispatch("PRESENCE_UPDATE", { guild_id: GUILD, user: { id: uid(3) }, status: "online" });
    expect(memberRequests()).toHaveLength(1);
    vi.setSystemTime(Date.now() - HOUR);
    socket.dispatch("PRESENCE_UPDATE", { guild_id: GUILD, user: { id: uid(4) }, status: "online" });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(memberRequests()).toHaveLength(2);
  });
});

describe("DiscordService: what the log tells", () => {
  it("reports a message that cannot be read once, and that it can be read again", async () => {
    const world = setup();
    world.world.messages = () => json(500, {});
    await live(world);
    await vi.advanceTimersByTimeAsync(180_000);
    expect(world.count("/messages")).toBeGreaterThan(2);
    expect(world.log.warn).toHaveBeenCalledTimes(1);
    expect(String(world.log.warn.mock.calls[0]?.[0])).toContain("(server 500)");
    world.world.messages = () => json(200, [latest]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(world.log.notice).toHaveBeenCalledTimes(1);
  });

  it("reports the unreadable message again for another channel only", async () => {
    const world = setup();
    world.world.messages = () => json(500, {});
    await live(world);
    expect(world.log.warn).toHaveBeenCalledTimes(1);
    world.service.start(GUILD, null);
    await live(world);
    expect(world.log.warn).toHaveBeenCalledTimes(2);
    // The rotation comes back after the connection was closed: the same channel, so nothing new.
    world.service.stop();
    await vi.advanceTimersByTimeAsync(3_600_000);
    await live(world);
    expect(world.log.warn).toHaveBeenCalledTimes(2);
  });

  it("reports a lost connection once and its end, and both failures again after a new token", async () => {
    const world = setup();
    world.world.messages = () => json(500, {});
    const gateway = world.world.gateway;
    world.world.gateway = () => new Error("offline");
    world.service.start(GUILD, TEXT);
    await settle();
    expect(world.log.warn).toHaveBeenCalledTimes(1);
    world.service.forget();
    world.service.start(GUILD, TEXT);
    await settle();
    expect(world.log.warn).toHaveBeenCalledTimes(2);
    expect(world.log.notice).not.toHaveBeenCalled();

    world.world.gateway = gateway;
    await vi.advanceTimersByTimeAsync(60_000);
    session(world).dispatch("GUILD_CREATE", guild());
    await settle();
    expect(world.log.notice).toHaveBeenCalledTimes(1);
    expect(world.log.warn).toHaveBeenCalledTimes(3);
    world.service.forget();
    await live(world);
    expect(world.log.warn).toHaveBeenCalledTimes(4);
  });
});

describe("DiscordService with a channel without messages", () => {
  it("shows the server without a message, asks once and logs nothing", async () => {
    const world = setup();
    world.world.messages = () => json(200, []);
    await live(world);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(world.server().channel?.message).toBeNull();
    expect(world.count("/messages")).toBe(1);
    expect(world.log.warn).not.toHaveBeenCalled();
  });
});

describe("DiscordService closed while the token is read", () => {
  it("opens no connection afterwards", async () => {
    const world = setup();
    world.service.start(GUILD, TEXT);
    world.service.forget();
    await settle();
    expect(world.sockets).toHaveLength(0);
    expect(world.count("/gateway/bot")).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
