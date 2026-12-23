import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as TemplateSourceIpcModule from "../../../sourcekit/host/templateSourceIpc";

const { handlers, env, shared, keyStore, keyStoreArgs, service } = vi.hoisted(() => {
  const registry = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  return {
    handlers: registry,
    env: {
      dataDir: "data-dir",
      ipc: { handle: vi.fn((channel: string, handler: never) => registry.set(channel, handler)) },
      fetchFn: vi.fn(),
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
  OpenrouterService: class {
    start = service.start;
    forget = service.forget;
    constructor(options: Record<string, unknown>) {
      service.options = options;
    }
  },
}));

import * as path from "node:path";
import { registerOpenrouterIpc } from "./ipc";

const KEY = `sk-or-v1-${"a1B2_-".repeat(10)}`;
const log = { info: vi.fn(), notice: vi.fn(), warn: vi.fn() };
const options = { host: {}, log, isMainRenderer: () => true, getMainWindow: () => null };
let handle: unknown;

// Call a registered handler.
function call(channel: string, ...args: unknown[]): Promise<unknown> {
  return Promise.resolve().then(() => handlers.get(channel)?.({}, ...args));
}

beforeEach(() => {
  vi.clearAllMocks();
  handlers.clear();
  keyStoreArgs.length = 0;
  handle = registerOpenrouterIpc(options as never, env as never);
});

describe("registerOpenrouterIpc", () => {
  it("shares the common wiring under the openrouter prefix and returns its handle", () => {
    expect(shared.args[0]).toBe(options);
    expect(shared.args[2]).toBe("openrouter");
    expect(shared.register).toHaveBeenCalledWith(expect.objectContaining({ start: service.start }));
    expect(handle).toBe(shared.register.mock.results[0]!.value);
  });

  it("keeps the key encrypted in the environment's data folder and checks its shape", () => {
    expect(String(keyStoreArgs[0]![0])).toContain("openrouter-key.bin");
    expect(keyStoreArgs[0]![1]).toBe(env.safeStorage);
    const pattern = keyStoreArgs[0]![3] as RegExp;
    expect(pattern.test(KEY)).toBe(true);
    expect(pattern.test("not a key")).toBe(false);
  });

  it("registers the four channels", () => {
    expect([...handlers.keys()].toSorted()).toEqual([
      "openrouter:clearSecret",
      "openrouter:saveSecret",
      "openrouter:start",
      "openrouter:status",
    ]);
  });

  it.each([
    ["openrouter:status", []],
    ["openrouter:saveSecret", [KEY]],
    ["openrouter:clearSecret", []],
    ["openrouter:start", [25]],
  ])("%s authorizes its sender first", async (channel, args) => {
    shared.authorize.mockImplementationOnce(() => {
      throw new Error("Unauthorized renderer.");
    });
    await expect(call(channel, ...args)).rejects.toThrow("Unauthorized");
    expect(keyStore.save).not.toHaveBeenCalled();
    expect(keyStore.clear).not.toHaveBeenCalled();
    expect(shared.start).not.toHaveBeenCalled();
    expect(service.forget).not.toHaveBeenCalled();
  });

  it.each([
    ["openrouter:status", ["x"]],
    ["openrouter:saveSecret", [""]],
    ["openrouter:saveSecret", ["sk-or-short"]],
    ["openrouter:clearSecret", ["x"]],
    ["openrouter:start", ["25"]],
    ["openrouter:start", [0]],
    ["openrouter:start", [-3]],
    ["openrouter:start", [1e12]],
  ])("%s refuses malformed arguments", async (channel, args) => {
    await expect(call(channel, ...args)).rejects.toThrow();
    expect(keyStore.save).not.toHaveBeenCalled();
    expect(shared.start).not.toHaveBeenCalled();
  });
});

describe("the key", () => {
  it("reports whether a key is stored", async () => {
    keyStore.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    await expect(call("openrouter:status")).resolves.toEqual({ hasKey: true, encryptionAvailable: true });
  });

  it("stores a new key, drops what the old one showed and logs without the key", async () => {
    await call("openrouter:saveSecret", KEY);
    expect(keyStore.save).toHaveBeenCalledWith(KEY);
    expect(service.forget).toHaveBeenCalledTimes(1);
    expect(log.info).toHaveBeenCalledTimes(1);
    expect(String(log.info.mock.calls[0]![0])).not.toContain(KEY);
  });

  it("keeps the old numbers when the key could not be stored", async () => {
    keyStore.save.mockRejectedValueOnce(new Error("encryption unavailable"));
    await expect(call("openrouter:saveSecret", KEY)).rejects.toThrow();
    expect(service.forget).not.toHaveBeenCalled();
  });

  it("deletes the key, stops the card and forgets the numbers", async () => {
    await call("openrouter:clearSecret");
    expect(shared.halt).toHaveBeenCalledWith(expect.objectContaining({ start: service.start }));
    expect(service.forget).toHaveBeenCalledTimes(1);
    expect(keyStore.clear).toHaveBeenCalledTimes(1);
  });
});

// Run the start flow the way TemplateSourceIpc does.
async function runStart(): Promise<void> {
  const [precondition, run] = shared.start.mock.calls[0] as [() => Promise<void>, () => unknown];
  await precondition();
  await run();
}

describe("openrouter:start", () => {
  it("needs a stored key, then starts the service with the budget", async () => {
    keyStore.load.mockResolvedValue(KEY);
    await call("openrouter:start", 25.5);
    await runStart();
    expect(service.start).toHaveBeenCalledWith(25.5);
  });

  it("starts without a budget when there is none", async () => {
    keyStore.load.mockResolvedValue(KEY);
    await call("openrouter:start", null);
    await runStart();
    expect(service.start).toHaveBeenCalledWith(null);
  });

  it("refuses to start without a stored key", async () => {
    keyStore.load.mockResolvedValue(null);
    await call("openrouter:start", null);
    await expect(runStart()).rejects.toThrow();
    expect(service.start).not.toHaveBeenCalled();
  });
});

describe("the service", () => {
  it("loads the key from the store", async () => {
    keyStore.load.mockResolvedValue(KEY);
    await expect((service.options!["loadKey"] as () => Promise<string | null>)()).resolves.toBe(KEY);
  });

  it("shows the Connected badge only for fresh usage data", () => {
    const onCard = service.options!["onCard"] as (card: { kind: string; stale?: boolean }) => void;
    onCard({ kind: "usage", stale: false });
    onCard({ kind: "usage", stale: true });
    onCard({ kind: "message" });
    expect(shared.publishCard.mock.calls.map((entry) => entry[1])).toEqual([true, false, false]);
  });

  it("fetches with the environment's fetch function", () => {
    (service.options!["fetchFn"] as (url: string, init: unknown) => unknown)("https://x", { method: "GET" });
    expect(env.fetchFn).toHaveBeenCalledWith("https://x", { method: "GET" });
  });

  it("logs through the source's logger", () => {
    expect(service.options!["log"]).toBe(log);
  });
});

describe("details of the wiring", () => {
  it("keeps the key file in the environment's data folder", () => {
    expect(path.dirname(String(keyStoreArgs[0]![0]))).toBe("data-dir");
  });

  it("names the secret in the key store's messages", () => {
    expect(typeof keyStoreArgs[0]![4]).toBe("string");
    expect(keyStoreArgs[0]![4]).not.toBe("");
  });

  it("logs that the key was saved and that it was deleted", async () => {
    await call("openrouter:saveSecret", KEY);
    await call("openrouter:clearSecret");
    expect(log.info).toHaveBeenCalledTimes(2);
    const lines = log.info.mock.calls.map((entry) => String(entry[0]));
    expect(lines.every((line) => line !== "")).toBe(true);
    expect(new Set(lines).size).toBe(2);
  });

  it("explains why it cannot start without a key", async () => {
    keyStore.load.mockResolvedValue(null);
    await call("openrouter:start", null);
    const message = await runStart().then(
      () => "",
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    );
    expect(message).not.toBe("");
  });
});
