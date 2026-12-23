import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as TemplateSourceIpcModule from "../../../sourcekit/host/templateSourceIpc";

const { handlers, env, shared, keyStore, keyStoreArgs, service } = vi.hoisted(() => {
  const registry = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  return {
    handlers: registry,
    env: {
      ipc: {
        handle: vi.fn((channel: string, handler: never) => registry.set(channel, handler)),
        on: vi.fn(),
      },
      fetchFn: vi.fn(),
      safeStorage: { kind: "safeStorage" },
      dataDir: "data-dir",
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
    service: {
      options: null as Record<string, unknown> | null,
      start: vi.fn(),
      forget: vi.fn(),
      secretChanged: vi.fn(),
    },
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
  SteamService: class {
    start = service.start;
    secretChanged = service.secretChanged;
    forget = service.forget;
    constructor(options: Record<string, unknown>) {
      service.options = options;
    }
  },
}));

import * as path from "node:path";
import { registerSteamIpc } from "./ipc";

const STEAM_ID = "76561198000000000";
const KEY = "0123456789ABCDEF0123456789ABCDEF";
const log = { info: vi.fn(), notice: vi.fn(), warn: vi.fn() };
const options = { host: {}, log, isMainRenderer: () => true, getMainWindow: () => null };
let handle: unknown;

/**
 * Call a registered handler.
 * @param channel the IPC channel
 * @param args the arguments after the event
 * @returns the handler's result
 */
function call(channel: string, ...args: unknown[]): Promise<unknown> {
  return Promise.resolve().then(() => handlers.get(channel)?.({}, ...args));
}

beforeEach(() => {
  vi.clearAllMocks();
  handlers.clear();
  keyStoreArgs.length = 0;
  handle = registerSteamIpc(options as never, env as never);
});

describe("registerSteamIpc", () => {
  it("shares the common wiring under the steam prefix and returns its handle", () => {
    expect(shared.args[0]).toBe(options);
    expect(shared.args[1]).toBe(env.ipc);
    expect(shared.args[2]).toBe("steam");
    expect(shared.register).toHaveBeenCalledWith(expect.objectContaining({ start: service.start }));
    expect(handle).toBe(shared.register.mock.results[0]!.value);
  });

  it("keeps the API key encrypted in the environment's data folder", () => {
    expect(keyStoreArgs[0]![0]).toBe(path.join("data-dir", "steam-key.bin"));
    expect(keyStoreArgs[0]![1]).toBe(env.safeStorage);
  });

  it("registers the four channels", () => {
    expect([...handlers.keys()].toSorted()).toEqual([
      "steam:clearSecret",
      "steam:saveSecret",
      "steam:start",
      "steam:status",
    ]);
  });

  it.each([
    ["steam:status", []],
    ["steam:saveSecret", [KEY]],
    ["steam:clearSecret", []],
    ["steam:start", [STEAM_ID]],
  ])("%s authorizes its sender first", async (channel, args) => {
    shared.authorize.mockImplementationOnce(() => {
      throw new Error("Unauthorized renderer.");
    });
    await expect(call(channel, ...args)).rejects.toThrow("Unauthorized");
    expect(keyStore.save).not.toHaveBeenCalled();
    expect(keyStore.clear).not.toHaveBeenCalled();
    expect(shared.start).not.toHaveBeenCalled();
  });

  it.each([
    ["steam:status", ["x"]],
    ["steam:saveSecret", ["short"]],
    ["steam:clearSecret", ["x"]],
    ["steam:start", ["nope"]],
  ])("%s refuses malformed arguments", async (channel, args) => {
    await expect(call(channel, ...args)).rejects.toThrow();
  });
});

describe("the key", () => {
  it("reports whether a key is stored", async () => {
    keyStore.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    await expect(call("steam:status")).resolves.toEqual({ hasKey: true, encryptionAvailable: true });
  });

  it("stores a new key and logs it without the key", async () => {
    await call("steam:saveSecret", KEY);
    expect(keyStore.save).toHaveBeenCalledWith(KEY);
    expect(log.info).toHaveBeenCalledTimes(1);
    expect(String(log.info.mock.calls[0]![0])).not.toContain(KEY);
    expect(service.secretChanged).toHaveBeenCalledTimes(1);
  });

  it("deletes the key, stops the card and forgets its data", async () => {
    await call("steam:clearSecret");
    expect(shared.halt).toHaveBeenCalledWith(expect.objectContaining({ forget: service.forget }));
    expect(service.forget).toHaveBeenCalledTimes(1);
    expect(keyStore.clear).toHaveBeenCalledTimes(1);
  });
});

/**
 * Run the start flow the way TemplateSourceIpc does.
 * @returns the outcome
 */
async function runStart(): Promise<void> {
  const [precondition, run] = shared.start.mock.calls[0] as [() => Promise<void>, () => unknown];
  await precondition();
  await run();
}

describe("steam:start", () => {
  it("needs a stored key, then starts the service for the SteamID", async () => {
    keyStore.load.mockResolvedValue(KEY);
    await call("steam:start", STEAM_ID);
    await runStart();
    expect(service.start).toHaveBeenCalledWith(STEAM_ID);
  });

  it("refuses to start without a stored key", async () => {
    keyStore.load.mockResolvedValue(null);
    await call("steam:start", STEAM_ID);
    await expect(runStart()).rejects.toThrow();
    expect(service.start).not.toHaveBeenCalled();
  });
});

describe("the service", () => {
  it("loads the key from the store", async () => {
    keyStore.load.mockResolvedValue(KEY);
    await expect((service.options!["loadKey"] as () => Promise<string | null>)()).resolves.toBe(KEY);
  });

  it("shows the Connected badge only for real profile data", () => {
    const onCard = service.options!["onCard"] as (card: { kind: string }) => void;
    onCard({ kind: "profile" });
    onCard({ kind: "error" });
    expect(shared.publishCard.mock.calls.map((entry) => entry[1])).toEqual([true, false]);
  });

  it("fetches with the environment's fetch function", () => {
    expect(service.options!["fetchFn"]).toBe(env.fetchFn);
  });

  it("logs through the source's logger", () => {
    expect(service.options!["log"]).toBe(log);
  });
});

describe("details of the wiring", () => {
  it("logs that the key was saved and that it was deleted", async () => {
    await call("steam:saveSecret", KEY);
    await call("steam:clearSecret");
    expect(log.info).toHaveBeenCalledTimes(2);
    const lines = log.info.mock.calls.map((entry) => String(entry[0]));
    expect(lines.every((line) => line !== "")).toBe(true);
    expect(new Set(lines).size).toBe(2);
  });

  it("explains why it cannot start without a key", async () => {
    keyStore.load.mockResolvedValue(null);
    await call("steam:start", STEAM_ID);
    const message = await runStart().then(
      () => "",
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    );
    expect(message).not.toBe("");
  });
});
