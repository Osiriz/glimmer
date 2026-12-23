import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";
import { DiscordApiError } from "./api";
import type { GatewayInfo } from "./api";
import { Gateway } from "./gateway";
import type { GatewayDeps } from "./gateway";
import type { GatewaySocket } from "../../../sourcekit/host/gatewaySocket";

// Placeholder until a promise hands out its settle function.
const noop = (): void => undefined;

const TOKEN = `${"M".repeat(26)}.${"G".repeat(6)}.${"x".repeat(38)}`;
const GATEWAY_URL = "wss://gateway.discord.gg";
const RESUME_URL = "wss://resume.discord.gg/";
const INTERVAL = 40_000;

// A socket that records what is sent and lets the test emit frames and closes.
class FakeSocket implements GatewaySocket {
  readonly url: string;
  readonly sent: { op: number; d: unknown }[] = [];
  readonly closedWith: (number | undefined)[] = [];
  failSend = false;
  private readonly listeners = new Map<string, ((event: unknown) => void)[]>();

  constructor(url: string) {
    this.url = url;
  }

  send(data: string): void {
    if (this.failSend) throw new Error("closing");
    this.sent.push(JSON.parse(data) as { op: number; d: unknown });
  }

  // Like a real WebSocket: the close event follows later, not inside close().
  close(code?: number): void {
    this.closedWith.push(code);
    queueMicrotask(() => this.closeFromServer({ code: code ?? 1005 }));
  }

  addEventListener(type: "message" | "close", listener: (event: unknown) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  emit(payload: unknown): void {
    this.raw({ data: JSON.stringify(payload) });
  }

  raw(event: unknown): void {
    for (const listener of this.listeners.get("message") ?? []) listener(event);
  }

  closeFromServer(event: unknown): void {
    for (const listener of this.listeners.get("close") ?? []) listener(event);
  }

  ops(): number[] {
    return this.sent.map((payload) => payload.op);
  }
}

// A gateway on fake sockets with every callback recorded.
function setup(
  overrides: {
    createSocket?: GatewayDeps["createSocket"];
    loadGateway?: Mock<GatewayDeps["loadGateway"]>;
    /** Use the default jitter source instead of a fixed 0.5. */
    defaultRandom?: boolean;
  } = {},
) {
  const sockets: FakeSocket[] = [];
  let info: GatewayInfo | Error = { url: GATEWAY_URL, remaining: 1000, resetAfterMs: 0 };
  const deps = {
    loadGateway:
      overrides.loadGateway ??
      vi.fn<GatewayDeps["loadGateway"]>(() =>
        info instanceof Error ? Promise.reject(info) : Promise.resolve(info),
      ),
    onDispatch: vi.fn<GatewayDeps["onDispatch"]>(),
    onConnected: vi.fn<GatewayDeps["onConnected"]>(),
    onTrouble: vi.fn<GatewayDeps["onTrouble"]>(),
    onFatal: vi.fn<GatewayDeps["onFatal"]>(),
  };
  const createSocket =
    overrides.createSocket ??
    ((url: string) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    });
  const gateway = new Gateway({
    token: TOKEN,
    intents: 387,
    createSocket,
    ...deps,
    ...(overrides.defaultRandom ? {} : { random: () => 0.5 }),
  });
  const last = (): FakeSocket => {
    const socket = sockets.at(-1);
    if (!socket) throw new Error("no socket yet");
    return socket;
  };
  return {
    gateway,
    deps,
    sockets,
    last,
    setInfo: (value: GatewayInfo | Error) => {
      info = value;
    },
  };
}

// Run the planned connection attempt.
const flush = () => vi.advanceTimersByTimeAsync(0);

// Start, say Hello and send READY: a running session.
async function ready(world: ReturnType<typeof setup>): Promise<FakeSocket> {
  world.gateway.start();
  await flush();
  const socket = world.last();
  socket.emit({ op: 10, d: { heartbeat_interval: INTERVAL } });
  socket.emit({ op: 0, s: 1, t: "READY", d: { session_id: "session", resume_gateway_url: RESUME_URL } });
  return socket;
}

/**
 * Whether a drop after READY with this resume address is answered by a resume (no new gateway lookup).
 * @param resumeUrl the resume_gateway_url of READY
 * @returns true when the gateway resumes on that address
 */
async function resumesWith(resumeUrl: string): Promise<boolean> {
  const world = setup();
  world.gateway.start();
  await flush();
  world.last().emit({ op: 10, d: { heartbeat_interval: INTERVAL } });
  world.last().emit({ op: 0, s: 1, t: "READY", d: { session_id: "s", resume_gateway_url: resumeUrl } });
  world.last().closeFromServer({ code: 1006 });
  await vi.advanceTimersByTimeAsync(1000);
  const resumed = world.deps.loadGateway.mock.calls.length === 1;
  world.gateway.stop();
  return resumed;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Gateway connection", () => {
  it("connects to the gateway address with v10 JSON and identifies on Hello", async () => {
    const world = setup();
    world.gateway.start();
    world.gateway.start();
    await flush();
    expect(world.sockets).toHaveLength(1);
    const socket = world.last();
    expect(socket.url).toBe(`${GATEWAY_URL}/?v=10&encoding=json`);
    socket.emit({ op: 10, d: { heartbeat_interval: INTERVAL } });
    expect(socket.sent[0]).toMatchObject({
      op: 2,
      d: { token: TOKEN, intents: 387, large_threshold: 250 },
    });
    expect(world.gateway.connected).toBe(false);
  });

  it("reports READY and RESUMED and hands every event on", async () => {
    const world = setup();
    await ready(world);
    expect(world.gateway.connected).toBe(true);
    expect(world.deps.onConnected).toHaveBeenLastCalledWith(true);
    world.last().emit({ op: 0, s: 2, t: "GUILD_CREATE", d: { id: "1" } });
    expect(world.deps.onDispatch).toHaveBeenLastCalledWith("GUILD_CREATE", { id: "1" });
    world.last().emit({ op: 0, s: 3, t: null, d: null });
    expect(world.deps.onDispatch).toHaveBeenLastCalledWith("", null);
    world.last().emit({ op: 0, t: "RESUMED", d: null });
    expect(world.deps.onConnected).toHaveBeenLastCalledWith(false);
  });

  it("beats with jitter first, then at the interval, with the last sequence number", async () => {
    const world = setup();
    const socket = await ready(world);
    await vi.advanceTimersByTimeAsync(INTERVAL / 2 - 1);
    expect(socket.ops()).toEqual([2]);
    await vi.advanceTimersByTimeAsync(1);
    expect(socket.sent.at(-1)).toEqual({ op: 1, d: 1 });
    socket.emit({ op: 11 });
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(socket.ops()).toEqual([2, 1, 1]);
  });

  it("beats at once when the server asks", async () => {
    const world = setup();
    const socket = await ready(world);
    socket.emit({ op: 1, d: null });
    expect(socket.sent.at(-1)).toEqual({ op: 1, d: 1 });
  });

  it("uses Math.random for the jitter by default", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const world = setup({ defaultRandom: true });
    await ready(world);
    await flush();
    expect(world.last().ops()).toEqual([2, 1]);
  });
});

describe("Gateway resume", () => {
  it("resumes on a new socket when no ACK arrives (zombie connection)", async () => {
    const world = setup();
    const socket = await ready(world);
    await vi.advanceTimersByTimeAsync(INTERVAL / 2);
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(socket.closedWith).toEqual([4000]);
    expect(world.gateway.connected).toBe(false);
    // A zero delay set inside a fake timer callback runs one tick later.
    await vi.advanceTimersByTimeAsync(1);
    const next = world.last();
    expect(next).not.toBe(socket);
    expect(next.url).toBe(`${RESUME_URL.replace(/\/$/, "")}/?v=10&encoding=json`);
    next.emit({ op: 10, d: { heartbeat_interval: INTERVAL } });
    expect(next.sent[0]).toEqual({ op: 6, d: { token: TOKEN, session_id: "session", seq: 1 } });
    expect(world.deps.loadGateway).toHaveBeenCalledTimes(1);
  });

  it("resumes after Reconnect and after a resumable Invalid Session", async () => {
    const world = setup();
    const socket = await ready(world);
    socket.emit({ op: 7 });
    await flush();
    world.last().emit({ op: 10, d: { heartbeat_interval: INTERVAL } });
    expect(world.last().sent[0]?.op).toBe(6);
    world.last().emit({ op: 9, d: true });
    await vi.advanceTimersByTimeAsync(2999);
    expect(world.sockets).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    world.last().emit({ op: 10, d: { heartbeat_interval: INTERVAL } });
    expect(world.last().sent[0]?.op).toBe(6);
  });

  it("identifies anew after a non-resumable Invalid Session", async () => {
    const world = setup();
    const socket = await ready(world);
    socket.emit({ op: 9, d: false });
    await vi.advanceTimersByTimeAsync(3000);
    expect(world.deps.loadGateway).toHaveBeenCalledTimes(2);
    world.last().emit({ op: 10, d: { heartbeat_interval: INTERVAL } });
    expect(world.last().sent[0]?.op).toBe(2);
  });

  it("identifies anew when READY carries no usable session", async () => {
    const world = setup();
    world.gateway.start();
    await flush();
    world.last().emit({ op: 10, d: { heartbeat_interval: INTERVAL } });
    world.last().emit({ op: 0, t: "READY", d: { session_id: "s", resume_gateway_url: "https://evil.test" } });
    expect(world.gateway.connected).toBe(true);
    world.last().closeFromServer({ code: 1006 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(world.deps.loadGateway).toHaveBeenCalledTimes(2);
  });

  it("takes over only a wss:// resume address of host and optional port, nothing before or after", async () => {
    for (const good of ["wss://resume.discord.gg", "wss://resume.discord.gg/", "wss://r-1.discord.gg:8443"]) {
      expect(await resumesWith(good), good).toBe(true);
    }
    for (const bad of [
      "xwss://resume.discord.gg",
      "wss://resume.discord.gg/path",
      "wss://resume.discord.gg:abc",
      "wss://resume.discord.gg:",
      "wss://resume.discord.gg?x=1",
      "ws://resume.discord.gg",
      // The token goes to this address: only Discord's own hosts.
      "wss://evil.example",
      "wss://evildiscord.gg",
      "wss://discord.gg.evil.example",
    ]) {
      expect(await resumesWith(bad), bad).toBe(false);
    }
  });

  it("resumes after a drop and backs off while the network is gone", async () => {
    const world = setup();
    const socket = await ready(world);
    socket.closeFromServer({ code: 1006 });
    expect(world.deps.onTrouble).toHaveBeenLastCalledWith("network", expect.any(String));
    await vi.advanceTimersByTimeAsync(1000);
    expect(world.last().url).toContain("resume.discord.gg");
    world.last().closeFromServer(null);
    await vi.advanceTimersByTimeAsync(1999);
    expect(world.sockets).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(world.sockets).toHaveLength(3);
    world.last().emit({ op: 10, d: { heartbeat_interval: INTERVAL } });
    world.last().emit({ op: 0, t: "RESUMED", d: null });
    world.last().closeFromServer({ code: 1001 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(world.sockets).toHaveLength(4);
  });

  it("reconnects earlier when asked during the backoff", async () => {
    const world = setup();
    const socket = await ready(world);
    socket.closeFromServer(1006);
    world.gateway.reconnectSoon(0);
    await flush();
    expect(world.sockets).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(world.sockets).toHaveLength(2);
  });

  it("starts a new session after the close codes that end it", async () => {
    const world = setup();
    const socket = await ready(world);
    socket.closeFromServer({ code: 4009 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(world.deps.loadGateway).toHaveBeenCalledTimes(2);
    expect(world.last().url).toContain("gateway.discord.gg");
  });
});

describe("Gateway giving up", () => {
  it.each([
    [4004, "auth"],
    [4010, "internal"],
    [4011, "internal"],
    [4012, "internal"],
    [4013, "intents"],
    [4014, "intents"],
  ] as const)("stops after close code %i", async (code, kind) => {
    const world = setup();
    const socket = await ready(world);
    socket.closeFromServer({ code });
    expect(world.deps.onFatal).toHaveBeenCalledWith(kind, `${kind} close ${code}`);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(world.sockets).toHaveLength(1);
    expect(world.gateway.connected).toBe(false);
  });

  it("stops when the token is refused by REST", async () => {
    const world = setup();
    world.setInfo(new DiscordApiError("auth", 401));
    world.gateway.start();
    await flush();
    expect(world.deps.onFatal).toHaveBeenCalledWith("auth", expect.any(String));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(world.deps.loadGateway).toHaveBeenCalledTimes(1);
  });
});

describe("Gateway rate limits and REST trouble", () => {
  it("waits for the identify budget to reset", async () => {
    const world = setup();
    world.setInfo({ url: GATEWAY_URL, remaining: 0, resetAfterMs: 90_000 });
    world.gateway.start();
    await flush();
    expect(world.deps.onTrouble).toHaveBeenCalledWith("rate", expect.any(String));
    expect(world.sockets).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(89_999);
    expect(world.deps.loadGateway).toHaveBeenCalledTimes(1);
    world.setInfo({ url: GATEWAY_URL, remaining: 0, resetAfterMs: 5 });
    await vi.advanceTimersByTimeAsync(1);
    expect(world.deps.loadGateway).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(world.deps.loadGateway).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(world.deps.loadGateway).toHaveBeenCalledTimes(3);
  });

  it("waits at least a minute after a REST rate limit", async () => {
    const world = setup();
    world.setInfo(new DiscordApiError("rate", 429));
    world.gateway.start();
    await flush();
    expect(world.deps.onTrouble).toHaveBeenCalledWith("rate", expect.any(String));
    await vi.advanceTimersByTimeAsync(59_999);
    expect(world.deps.loadGateway).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(world.deps.loadGateway).toHaveBeenCalledTimes(2);
  });

  it("tells network trouble from server trouble and backs off", async () => {
    const world = setup();
    world.setInfo(new DiscordApiError("network", 0));
    world.gateway.start();
    await flush();
    expect(world.deps.onTrouble).toHaveBeenLastCalledWith("network", expect.any(String));
    world.setInfo(new DiscordApiError("server", 502));
    await vi.advanceTimersByTimeAsync(1000);
    expect(world.deps.onTrouble).toHaveBeenLastCalledWith("server", expect.any(String));
    world.setInfo(new Error("odd"));
    await vi.advanceTimersByTimeAsync(2000);
    expect(world.deps.onTrouble).toHaveBeenLastCalledWith("server", expect.any(String));
    expect(world.deps.loadGateway).toHaveBeenCalledTimes(3);
  });

  it("caps the backoff at a minute", async () => {
    const world = setup();
    world.setInfo(new DiscordApiError("server", 500));
    world.gateway.start();
    await flush();
    await vi.advanceTimersByTimeAsync(1000 + 2000 + 4000 + 8000 + 16_000 + 32_000);
    expect(world.deps.loadGateway).toHaveBeenCalledTimes(7);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(world.deps.loadGateway).toHaveBeenCalledTimes(7);
    await vi.advanceTimersByTimeAsync(1);
    expect(world.deps.loadGateway).toHaveBeenCalledTimes(8);
  });

  it("retries when the socket cannot be created", async () => {
    let fail = true;
    const sockets: FakeSocket[] = [];
    const world = setup({
      createSocket: (url: string) => {
        if (fail) throw new Error("bad url");
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket;
      },
    });
    world.gateway.start();
    await flush();
    expect(world.deps.onTrouble).toHaveBeenCalledWith("network", expect.any(String));
    fail = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(sockets).toHaveLength(1);
  });
});

describe("Gateway robustness", () => {
  it("ignores frames it cannot read and odd ops", async () => {
    const world = setup();
    world.gateway.start();
    await flush();
    const socket = world.last();
    socket.raw({ data: new ArrayBuffer(2) });
    socket.raw(null);
    socket.raw({ data: "not json" });
    socket.raw({ data: JSON.stringify({ op: "x" }) });
    socket.emit({ op: 42, d: null });
    expect(socket.sent).toEqual([]);
    expect(world.deps.onDispatch).not.toHaveBeenCalled();
  });

  it("tries again when a socket never says Hello", async () => {
    const world = setup();
    world.gateway.start();
    await flush();
    await vi.advanceTimersByTimeAsync(29_999);
    expect(world.last().closedWith).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(world.last().closedWith).toEqual([4000]);
    expect(world.deps.onTrouble.mock.calls).toEqual([["network", "network no Hello"]]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(world.sockets).toHaveLength(2);
    world.gateway.stop();
  });

  it("gives up a session that cannot be resumed after five attempts", async () => {
    const world = setup();
    (await ready(world)).closeFromServer({ code: 1006 });
    for (let attempt = 1; attempt <= 5; attempt++) {
      await vi.advanceTimersByTimeAsync(1000 * 2 ** (attempt - 1));
      expect(world.last().url).toContain("resume.discord.gg");
      expect(world.sockets).toHaveLength(attempt + 1);
      world.last().closeFromServer({ code: 1006 });
    }
    await vi.advanceTimersByTimeAsync(32_000);
    expect(world.last().url).toContain("gateway.discord.gg");
    expect(world.deps.loadGateway).toHaveBeenCalledTimes(2);
    world.gateway.stop();
  });

  it("reconnects when Hello is malformed", async () => {
    const world = setup();
    world.gateway.start();
    await flush();
    const socket = world.last();
    socket.emit({ op: 10, d: { heartbeat_interval: 10_000_000 } });
    expect(socket.closedWith).toEqual([4000]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(world.sockets).toHaveLength(2);
  });

  it("replaces the heartbeat on a second Hello", async () => {
    const world = setup();
    const socket = await ready(world);
    socket.emit({ op: 10, d: { heartbeat_interval: INTERVAL } });
    await vi.advanceTimersByTimeAsync(INTERVAL / 2);
    expect(socket.ops().filter((op) => op === 1)).toHaveLength(1);
  });

  it("ignores events of a replaced socket", async () => {
    const world = setup();
    const old = await ready(world);
    old.emit({ op: 7 });
    await flush();
    world.deps.onDispatch.mockClear();
    old.emit({ op: 0, t: "GUILD_CREATE", d: {} });
    old.closeFromServer({ code: 4004 });
    expect(world.deps.onDispatch).not.toHaveBeenCalled();
    expect(world.deps.onFatal).not.toHaveBeenCalled();
  });

  it("leaves the new session alone when the old socket's close event arrives after a restart", async () => {
    // Bug this catches: the close listener does not check that its socket is still the current
    // one; the late close of the stopped socket then tears down the new connection.
    const world = setup();
    const old = await ready(world);
    world.gateway.stop();
    world.gateway.start();
    await flush();
    const fresh = world.last();
    expect(fresh).not.toBe(old);
    await vi.advanceTimersByTimeAsync(0);
    expect(fresh.closedWith).toEqual([]);
    expect(world.deps.onTrouble).not.toHaveBeenCalled();
    expect(world.deps.onFatal).not.toHaveBeenCalled();
  });

  it("swallows a send on a closing socket", async () => {
    const world = setup();
    world.gateway.start();
    await flush();
    world.last().failSend = true;
    expect(() => world.last().emit({ op: 10, d: { heartbeat_interval: INTERVAL } })).not.toThrow();
  });

  it("asks for members only while the session is up", async () => {
    const world = setup();
    world.gateway.requestMembers("1", ["2"]);
    const socket = await ready(world);
    world.gateway.requestMembers("1", []);
    expect(socket.ops()).toEqual([2]);
    const ids = Array.from({ length: 150 }, (_, i) => String(i));
    world.gateway.requestMembers("1", ids);
    const request = socket.sent.at(-1) as {
      op: number;
      d: { guild_id: string; user_ids: string[]; presences: boolean };
    };
    expect(request.op).toBe(8);
    expect(request.d.guild_id).toBe("1");
    expect(request.d.user_ids).toHaveLength(100);
    expect(request.d.presences).toBe(false);
  });
});

describe("Gateway stop", () => {
  it("closes the socket, ends the session and plans nothing", async () => {
    const world = setup();
    const socket = await ready(world);
    world.gateway.stop();
    expect(socket.closedWith).toEqual([1000]);
    expect(world.gateway.connected).toBe(false);
    world.gateway.reconnectSoon(0);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(world.sockets).toHaveLength(1);
    world.gateway.start();
    await flush();
    world.last().emit({ op: 10, d: { heartbeat_interval: INTERVAL } });
    expect(world.last().sent[0]?.op).toBe(2);
  });

  it("drops a gateway address that arrives after a stop", async () => {
    let release: (info: GatewayInfo) => void = noop;
    const world = setup({
      loadGateway: vi.fn<GatewayDeps["loadGateway"]>(
        () =>
          new Promise<GatewayInfo>((resolve) => {
            release = resolve;
          }),
      ),
    });
    world.gateway.start();
    await flush();
    world.gateway.stop();
    release({ url: GATEWAY_URL, remaining: 1, resetAfterMs: 0 });
    await flush();
    expect(world.sockets).toHaveLength(0);
  });

  it("opens one socket when it restarts while the address is loading", async () => {
    const pending: ((info: GatewayInfo) => void)[] = [];
    const world = setup({
      loadGateway: vi.fn<GatewayDeps["loadGateway"]>(
        () =>
          new Promise<GatewayInfo>((resolve) => {
            pending.push(resolve);
          }),
      ),
    });
    world.gateway.start();
    await flush();
    world.gateway.stop();
    world.gateway.start();
    await flush();
    for (const resolve of pending) resolve({ url: GATEWAY_URL, remaining: 1, resetAfterMs: 0 });
    await flush();
    expect(world.sockets).toHaveLength(1);
  });

  it("drops a failure that arrives after a stop", async () => {
    let fail: (error: Error) => void = noop;
    const world = setup({
      loadGateway: vi.fn<GatewayDeps["loadGateway"]>(
        () =>
          new Promise<GatewayInfo>((_resolve, reject) => {
            fail = reject;
          }),
      ),
    });
    world.gateway.start();
    await flush();
    world.gateway.stop();
    fail(new DiscordApiError("auth", 401));
    await flush();
    expect(world.deps.onFatal).not.toHaveBeenCalled();
    expect(world.deps.onTrouble).not.toHaveBeenCalled();
  });

  it("does nothing when a planned attempt fires after a stop", async () => {
    const world = setup();
    world.gateway.start();
    world.gateway.stop();
    await flush();
    expect(world.deps.loadGateway).not.toHaveBeenCalled();
  });
});

describe("Gateway close codes and sessions", () => {
  it("ignores a close code that is not a number", async () => {
    const world = setup();
    const socket = await ready(world);
    socket.closeFromServer({ code: "4004" });
    expect(world.deps.onFatal).not.toHaveBeenCalled();
    expect(world.deps.onTrouble).toHaveBeenLastCalledWith("network", expect.any(String));
    await vi.advanceTimersByTimeAsync(1000);
    expect(world.sockets).toHaveLength(2);
  });

  it("forgets the session after a fatal close, so a later start identifies anew", async () => {
    const world = setup();
    const socket = await ready(world);
    socket.closeFromServer({ code: 4004 });
    expect(world.deps.onFatal).toHaveBeenCalledWith("auth", expect.any(String));
    world.gateway.start();
    await flush();
    expect(world.deps.loadGateway).toHaveBeenCalledTimes(2);
    expect(world.last().url).toContain("gateway.discord.gg");
    world.last().emit({ op: 10, d: { heartbeat_interval: INTERVAL } });
    expect(world.last().sent[0]?.op).toBe(2);
  });

  it("says in the identify payload what it is", async () => {
    const world = setup();
    world.gateway.start();
    await flush();
    world.last().emit({ op: 10, d: { heartbeat_interval: INTERVAL } });
    const identify = world.last().sent[0] as {
      d: { properties: { os: string; browser: string; device: string } };
    };
    expect(identify.d.properties.os).toBe(process.platform);
    expect(identify.d.properties.browser).not.toBe("");
    expect(identify.d.properties.device).not.toBe("");
  });

  it("is connected again after RESUMED", async () => {
    const world = setup();
    const socket = await ready(world);
    socket.closeFromServer({ code: 1006 });
    expect(world.gateway.connected).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    world.last().emit({ op: 10, d: { heartbeat_interval: INTERVAL } });
    world.last().emit({ op: 0, t: "RESUMED", d: null });
    expect(world.gateway.connected).toBe(true);
    // The successful resume resets the backoff.
    world.last().closeFromServer({ code: 1006 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(world.sockets).toHaveLength(3);
  });
});

describe("Gateway being started and stopped", () => {
  it("does not open a second socket when started again while running", async () => {
    const world = setup();
    await ready(world);
    world.gateway.start();
    await flush();
    await vi.advanceTimersByTimeAsync(1000);
    expect(world.sockets).toHaveLength(1);
    expect(world.deps.loadGateway).toHaveBeenCalledTimes(1);
  });

  it("does not even ask for an address when told to reconnect while stopped", async () => {
    const world = setup();
    await ready(world);
    world.gateway.stop();
    world.gateway.reconnectSoon(0);
    await flush();
    expect(world.deps.loadGateway).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("leaves no timer behind after a stop", async () => {
    const world = setup();
    await ready(world);
    expect(vi.getTimerCount()).toBe(1);
    world.gateway.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps only the planned reconnect when it drops a socket, not the heartbeat", async () => {
    const world = setup();
    await ready(world);
    world.gateway.reconnectSoon(10_000);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(INTERVAL / 2);
    expect(world.sockets).toHaveLength(2);
    expect(world.last().ops()).toEqual([]);
  });

  it("keeps a single heartbeat after a second Hello", async () => {
    const world = setup();
    const socket = await ready(world);
    socket.emit({ op: 10, d: { heartbeat_interval: INTERVAL } });
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(INTERVAL / 2);
    expect(socket.closedWith).toEqual([]);
    expect(world.sockets).toHaveLength(1);
  });

  it("abandons an address request that a stop and a later reconnect overtook", async () => {
    const pending: ((info: GatewayInfo) => void)[] = [];
    const world = setup({
      loadGateway: vi.fn<GatewayDeps["loadGateway"]>(
        () =>
          new Promise<GatewayInfo>((resolve) => {
            pending.push(resolve);
          }),
      ),
    });
    world.gateway.start();
    await flush();
    world.gateway.stop();
    world.gateway.start();
    world.gateway.reconnectSoon(10_000);
    pending[0]?.({ url: GATEWAY_URL, remaining: 1, resetAfterMs: 0 });
    await flush();
    expect(world.sockets).toHaveLength(0);
  });

  it("drops a failure of an address request that a restart overtook", async () => {
    const fails: ((error: Error) => void)[] = [];
    const world = setup({
      loadGateway: vi.fn<GatewayDeps["loadGateway"]>(
        () =>
          new Promise<GatewayInfo>((_resolve, reject) => {
            fails.push(reject);
          }),
      ),
    });
    world.gateway.start();
    await flush();
    world.gateway.stop();
    world.gateway.start();
    fails[0]?.(new DiscordApiError("rate", 429));
    await flush();
    expect(world.deps.onTrouble).not.toHaveBeenCalled();
    expect(world.deps.onFatal).not.toHaveBeenCalled();
  });
});

describe("Gateway frames of another type", () => {
  it("ignores a frame whose data is not text, even when it would read as a command", async () => {
    const world = setup();
    const socket = await ready(world);
    const reconnect = { toString: () => JSON.stringify({ op: 7 }) };
    socket.raw({ data: reconnect });
    await flush();
    expect(socket.closedWith).toEqual([]);
    expect(world.sockets).toHaveLength(1);
  });
});

const reconnect = async (world: ReturnType<typeof setup>): Promise<void> => {
  world.last().emit({ op: 7 });
  await flush();
};

describe("Gateway reconnects without a session", () => {
  it("counts the third one in a row as trouble and names its reason", async () => {
    const world = setup();
    await ready(world);
    await reconnect(world);
    await reconnect(world);
    expect(world.deps.onTrouble).not.toHaveBeenCalled();
    await reconnect(world);
    expect(world.deps.onTrouble).toHaveBeenCalledTimes(1);
    expect(world.deps.onTrouble).toHaveBeenCalledWith("server", "server: reconnect asked for");
    world.last().emit({ op: 9, d: false });
    expect(world.deps.onTrouble).toHaveBeenLastCalledWith("server", "server: invalid session");
  });

  it("starts counting again with every session", async () => {
    const world = setup();
    await ready(world);
    for (let round = 0; round < 4; round += 1) {
      await reconnect(world);
      await reconnect(world);
      world.last().emit({ op: 10, d: { heartbeat_interval: INTERVAL } });
      world.last().emit({ op: 0, t: "RESUMED", d: null });
    }
    expect(world.deps.onTrouble).not.toHaveBeenCalled();
  });
});

describe("Gateway reports for the log", () => {
  it("names the close code, the HTTP status and a socket that cannot be made", async () => {
    const world = setup();
    (await ready(world)).closeFromServer({ code: 1006 });
    expect(world.deps.onTrouble).toHaveBeenLastCalledWith("network", "network close 1006");

    const refused = setup();
    refused.setInfo(new DiscordApiError("server", 502));
    refused.gateway.start();
    await flush();
    expect(refused.deps.onTrouble).toHaveBeenLastCalledWith("server", "server 502");

    for (const [thrown, report] of [
      [new SyntaxError("wss://secret"), "network SyntaxError"],
      ["text", "network no socket"],
    ] as const) {
      const broken = setup({
        createSocket: () => {
          throw thrown;
        },
      });
      broken.gateway.start();
      await flush();
      expect(broken.deps.onTrouble).toHaveBeenLastCalledWith("network", report);
      broken.gateway.stop();
    }
  });
});
