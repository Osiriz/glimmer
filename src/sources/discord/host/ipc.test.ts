import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as TemplateSourceIpcModule from "../../../sourcekit/host/templateSourceIpc";

const { handlers, env, shared, keyStore, keyStoreArgs, service, api } = vi.hoisted(() => {
  const registry = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  return {
    handlers: registry,
    env: {
      dataDir: "data-dir",
      ipc: { handle: vi.fn((channel: string, handler: never) => registry.set(channel, handler)) },
      fetchFn: vi.fn(),
      openWebSocket: vi.fn(),
      safeStorage: { kind: "safeStorage" },
    },
    shared: {
      authorize: vi.fn(),
      publishCard: vi.fn(),
      halt: vi.fn(),
      start: vi.fn(),
      register: vi.fn(() => ({ refreshSoon: vi.fn(), stop: vi.fn() })),
      args: [] as unknown[],
    },
    keyStore: { status: vi.fn(), save: vi.fn(), clear: vi.fn(), load: vi.fn() },
    keyStoreArgs: [] as unknown[][],
    service: { options: null as Record<string, unknown> | null, start: vi.fn(), forget: vi.fn() },
    api: { args: [] as unknown[][], guilds: vi.fn(), channels: vi.fn() },
  };
});

// The real registration of the channels (sender and argument checks) around fake flows.
vi.mock("../../../sourcekit/host/templateSourceIpc", async (importOriginal) => ({
  TemplateSourceIpc: class
    extends (await importOriginal<typeof TemplateSourceIpcModule>()).TemplateSourceIpc
  {
    override authorize = shared.authorize;
    override publishCard = shared.publishCard;
    override halt = shared.halt;
    override start = shared.start;
    override register = shared.register;
    constructor(...args: ConstructorParameters<typeof TemplateSourceIpcModule.TemplateSourceIpc>) {
      super(...args);
      shared.args = args;
    }
  },
}));
vi.mock("../../../core/keyStore", () => ({
  KeyStore: class {
    status = keyStore.status;
    save = keyStore.save;
    clear = keyStore.clear;
    load = keyStore.load;
    constructor(...args: unknown[]) {
      keyStoreArgs.push(args);
    }
  },
}));
vi.mock("./service", () => ({
  DiscordService: class {
    start = service.start;
    forget = service.forget;
    constructor(options: Record<string, unknown>) {
      service.options = options;
    }
  },
}));
vi.mock("./api", () => ({
  DiscordApi: class {
    guilds = api.guilds;
    channels = api.channels;
    constructor(...args: unknown[]) {
      api.args.push(args);
    }
  },
  readList: async (request: () => Promise<unknown>, onFailure: (report: string) => void) => {
    try {
      return { ok: true, items: await request() };
    } catch {
      onFailure("network 0");
      return { ok: false, reason: "unreachable" };
    }
  },
}));

import * as path from "node:path";
import { registerDiscordIpc } from "./ipc";

const TOKEN = `${"M".repeat(26)}.${"G".repeat(6)}.${"x".repeat(38)}`;
const GUILD = "123456789012345678";
const CHANNEL = "223456789012345678";
const log = { info: vi.fn(), notice: vi.fn(), warn: vi.fn() };
const options = { host: {}, log, isMainRenderer: () => true, getMainWindow: () => null };
let handle: unknown;

// Call a registered handler.
function call(channel: string, ...args: unknown[]): Promise<unknown> {
  return Promise.resolve().then(() => handlers.get(channel)?.({}, ...args));
}

// An option the service was created with.
function serviceOption<T>(name: string): T {
  const value = service.options?.[name];
  if (value === undefined) throw new Error(`The service got no ${name}.`);
  return value as T;
}

// Run the start flow the way TemplateSourceIpc does.
async function runStart(): Promise<void> {
  const [precondition, run] = shared.start.mock.calls[0] as [() => Promise<void>, () => unknown];
  await precondition();
  await run();
}

beforeEach(() => {
  vi.clearAllMocks();
  handlers.clear();
  keyStoreArgs.length = 0;
  api.args.length = 0;
  handle = registerDiscordIpc(options as never, env as never);
});

describe("registerDiscordIpc", () => {
  it("shares the common wiring under the discord prefix and returns its handle", () => {
    expect(shared.args[0]).toBe(options);
    expect(shared.args[2]).toBe("discord");
    expect(shared.register).toHaveBeenCalledWith(expect.objectContaining({ start: service.start }));
    expect(handle).toBe(shared.register.mock.results[0]?.value);
  });

  it("keeps the bot token encrypted in the environment's data folder", () => {
    expect(String(keyStoreArgs[0]?.[0])).toContain("discord-token.bin");
    expect(keyStoreArgs[0]?.[1]).toBe(env.safeStorage);
  });

  it("registers its channels", () => {
    expect([...handlers.keys()].toSorted()).toEqual([
      "discord:channels",
      "discord:clearSecret",
      "discord:guilds",
      "discord:saveSecret",
      "discord:start",
      "discord:status",
    ]);
  });

  it.each([
    ["discord:status", []],
    ["discord:saveSecret", [TOKEN]],
    ["discord:clearSecret", []],
    ["discord:guilds", []],
    ["discord:channels", [GUILD]],
    ["discord:start", [GUILD, ""]],
  ])("%s authorizes its sender first", async (channel, args) => {
    shared.authorize.mockImplementationOnce(() => {
      throw new Error("Unauthorized renderer.");
    });
    await expect(call(channel, ...args)).rejects.toThrow();
    expect(keyStore.save).not.toHaveBeenCalled();
    expect(keyStore.clear).not.toHaveBeenCalled();
    expect(keyStore.load).not.toHaveBeenCalled();
    expect(shared.start).not.toHaveBeenCalled();
  });

  it.each([
    ["discord:status", ["x"]],
    ["discord:saveSecret", ["not a token"]],
    ["discord:clearSecret", ["x"]],
    ["discord:guilds", ["x"]],
    ["discord:channels", ["../x"]],
    ["discord:start", [GUILD]],
  ])("%s refuses malformed arguments", async (channel, args) => {
    await expect(call(channel, ...args)).rejects.toThrow();
  });
});

describe("the token", () => {
  it("reports whether a token is stored", async () => {
    keyStore.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    await expect(call("discord:status")).resolves.toEqual({ hasKey: true, encryptionAvailable: true });
  });

  it("closes the old connection before storing a new token and logs without it", async () => {
    await call("discord:saveSecret", TOKEN);
    expect(shared.halt).toHaveBeenCalledTimes(1);
    expect(service.forget).toHaveBeenCalledTimes(1);
    expect(keyStore.save).toHaveBeenCalledWith(TOKEN);
    expect(String(log.info.mock.calls[0]?.[0])).not.toContain(TOKEN);
  });

  it("deletes the token, stops the card and closes the connection", async () => {
    await call("discord:clearSecret");
    expect(shared.halt).toHaveBeenCalledWith(expect.objectContaining({ forget: service.forget }));
    expect(service.forget).toHaveBeenCalledTimes(1);
    expect(keyStore.clear).toHaveBeenCalledTimes(1);
  });
});

describe("the server and channel lists", () => {
  it("need a stored token", async () => {
    keyStore.load.mockResolvedValue(null);
    await expect(call("discord:guilds")).resolves.toEqual({ ok: false, reason: "no-token" });
    await expect(call("discord:channels", GUILD)).resolves.toEqual({ ok: false, reason: "no-token" });
    expect(api.args).toEqual([]);
  });

  it("log the reason when they cannot be read, without the token", async () => {
    keyStore.load.mockResolvedValue(TOKEN);
    api.guilds.mockRejectedValue(new Error(`failed with ${TOKEN}`));
    await expect(call("discord:guilds")).resolves.toEqual({ ok: false, reason: "unreachable" });
    keyStore.load.mockResolvedValue(null);
    await call("discord:channels", GUILD);
    expect(log.warn).toHaveBeenCalledTimes(2);
    for (const [message] of log.warn.mock.calls) expect(String(message)).not.toContain(TOKEN);
    expect(String(log.warn.mock.calls[0]?.[0])).toContain("(network 0)");
    expect(String(log.warn.mock.calls[1]?.[0])).toContain("(no-token)");
  });

  it("are read with the stored token", async () => {
    keyStore.load.mockResolvedValue(TOKEN);
    api.guilds.mockResolvedValue([{ id: GUILD, name: "Server" }]);
    api.channels.mockResolvedValue([{ id: CHANNEL, name: "general" }]);
    await expect(call("discord:guilds")).resolves.toEqual({
      ok: true,
      items: [{ id: GUILD, name: "Server" }],
    });
    await expect(call("discord:channels", GUILD)).resolves.toEqual({
      ok: true,
      items: [{ id: CHANNEL, name: "general" }],
    });
    expect(api.channels).toHaveBeenCalledWith(GUILD);
    expect(api.args[0]?.[1]).toBe(TOKEN);
    expect(api.args[0]?.[2]).toMatchObject({ aborted: false });
  });
});

describe("discord:start", () => {
  it("needs a stored token, then starts the service with the server and channel", async () => {
    keyStore.load.mockResolvedValue(TOKEN);
    await call("discord:start", GUILD, CHANNEL);
    await runStart();
    expect(service.start).toHaveBeenCalledWith(GUILD, CHANNEL);
  });

  it("starts without a channel", async () => {
    keyStore.load.mockResolvedValue(TOKEN);
    await call("discord:start", GUILD, "");
    await runStart();
    expect(service.start).toHaveBeenCalledWith(GUILD, null);
  });

  it("refuses to start without a stored token", async () => {
    keyStore.load.mockResolvedValue(null);
    await call("discord:start", GUILD, "");
    await expect(runStart()).rejects.toThrow();
    expect(service.start).not.toHaveBeenCalled();
  });
});

describe("the service", () => {
  it("loads the token from the store", async () => {
    keyStore.load.mockResolvedValue(TOKEN);
    await expect(serviceOption<() => Promise<string | null>>("loadToken")()).resolves.toBe(TOKEN);
  });

  it("shows the Connected badge only for live server data", () => {
    const onCard = serviceOption<(card: { kind: string; stale?: boolean }) => void>("onCard");
    onCard({ kind: "server", stale: false });
    onCard({ kind: "server", stale: true });
    onCard({ kind: "message" });
    expect(shared.publishCard.mock.calls.map((entry) => entry[1])).toEqual([true, false, false]);
  });

  it("uses the environment's network for requests and the gateway socket", () => {
    expect(serviceOption("fetchFn")).toBe(env.fetchFn);
    expect(serviceOption("createSocket")).toBe(env.openWebSocket);
  });

  it("logs through the source's logger", () => {
    expect(serviceOption("log")).toBe(log);
  });
});

describe("details of the wiring", () => {
  it("keeps the token file in the environment's data folder and names the secret for its error messages", () => {
    expect(path.dirname(String(keyStoreArgs[0]![0]))).toBe("data-dir");
    expect(typeof keyStoreArgs[0]?.[4]).toBe("string");
    expect(keyStoreArgs[0]?.[4]).not.toBe("");
  });

  it("logs saving and deleting the token with a non-empty text", async () => {
    await call("discord:saveSecret", TOKEN);
    await call("discord:clearSecret");
    expect(String(log.info.mock.calls[0]?.[0])).not.toBe("");
    expect(String(log.info.mock.calls[1]?.[0])).not.toBe("");
    expect(log.info.mock.calls[0]?.[0]).not.toBe(log.info.mock.calls[1]?.[0]);
  });

  it("does not log a warning for a list that was read", async () => {
    keyStore.load.mockResolvedValue(TOKEN);
    api.guilds.mockResolvedValue([]);
    api.channels.mockResolvedValue([]);
    await call("discord:guilds");
    await call("discord:channels", GUILD);
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("says in the log which list failed", async () => {
    keyStore.load.mockResolvedValue(null);
    await call("discord:guilds");
    await call("discord:channels", GUILD);
    const [servers, channels] = log.warn.mock.calls.map((entry) => String(entry[0]));
    expect(servers).toMatch(/the \S+ list/);
    expect(channels).toMatch(/the \S+ list/);
    expect(servers).not.toBe(channels);
  });

  it("fails the start precondition with a message when no token is stored", async () => {
    keyStore.load.mockResolvedValue(null);
    await call("discord:start", GUILD, "");
    await expect(runStart()).rejects.toThrow(/./);
  });
});
