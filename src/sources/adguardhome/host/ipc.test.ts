import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as TemplateSourceIpcModule from "../../../sourcekit/host/templateSourceIpc";

const { handlers, listeners, env, shared, keyStore, keyStoreArgs, binding, service } = vi.hoisted(() => {
  const registry = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  const onRegistry = new Map<string, (event: unknown, ...args: unknown[]) => void>();
  return {
    handlers: registry,
    listeners: onRegistry,
    env: {
      dataDir: "data-dir",
      ipc: {
        handle: vi.fn((channel: string, handler: never) => registry.set(channel, handler)),
        on: vi.fn((channel: string, listener: never) => onRegistry.set(channel, listener)),
      },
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
    binding: { allows: vi.fn(async (_origin: string) => true), reset: vi.fn(), file: "" },
    service: {
      secretChanged: vi.fn(),
      options: null as Record<string, unknown> | null,
      start: vi.fn(),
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
vi.mock("../../../sourcekit/host/originBinding", () => ({
  OriginBinding: class {
    allows = binding.allows;
    reset = binding.reset;
    constructor(file: string) {
      binding.file = file;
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
  AdguardhomeService: class {
    start = service.start;
    secretChanged = service.secretChanged;
    constructor(options: Record<string, unknown>) {
      service.options = options;
    }
  },
}));

import { BASIC_LOGIN_PATTERN } from "../../../sourcekit/basicLogin";
import * as path from "node:path";
import { registerAdguardhomeIpc } from "./ipc";

const log = { info: vi.fn(), notice: vi.fn(), warn: vi.fn() };
const isMainRenderer = vi.fn(() => true);
const options = { host: {}, log, isMainRenderer, getMainWindow: () => null };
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

/** Run the start flow the way TemplateSourceIpc does. */
async function runStart(): Promise<void> {
  const [precondition, run] = shared.start.mock.calls.at(-1) as [() => Promise<void>, () => unknown];
  await precondition();
  await run();
}

beforeEach(() => {
  vi.clearAllMocks();
  handlers.clear();
  listeners.clear();
  keyStoreArgs.length = 0;
  isMainRenderer.mockReturnValue(true);
  handle = registerAdguardhomeIpc(options as never, env as never);
});

describe("registerAdguardhomeIpc", () => {
  it("shares the common wiring under the adguardhome prefix and returns its handle", () => {
    expect(shared.args[0]).toBe(options);
    expect(shared.args[2]).toBe("adguardhome");
    expect(shared.register).toHaveBeenCalledWith(expect.objectContaining({ start: service.start }));
    expect(handle).toBe(shared.register.mock.results[0]!.value);
  });

  it("keeps the login encrypted in the environment's data folder, checked against the login pattern", () => {
    expect(String(keyStoreArgs[0]![0])).toContain("adguardhome-login.bin");
    expect(keyStoreArgs[0]![1]).toBe(env.safeStorage);
    expect(keyStoreArgs[0]![3]).toBe(BASIC_LOGIN_PATTERN);
  });

  it("registers its channels", () => {
    expect([...handlers.keys()].toSorted()).toEqual([
      "adguardhome:clearSecret",
      "adguardhome:saveSecret",
      "adguardhome:start",
      "adguardhome:status",
    ]);
    expect(listeners.size).toBe(0);
  });

  it.each([
    ["adguardhome:status", []],
    ["adguardhome:saveSecret", ["admin", "pw"]],
    ["adguardhome:clearSecret", []],
    ["adguardhome:start", ["192.0.2.1"]],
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
    ["adguardhome:status", ["x"]],
    ["adguardhome:saveSecret", ["ad:min", "pw"]],
    ["adguardhome:clearSecret", ["x"]],
    ["adguardhome:start", []],
    ["adguardhome:start", [5]],
    ["adguardhome:start", ["x".repeat(2049)]],
    ["adguardhome:start", ["192.0.2.1", "x"]],
  ])("%s refuses malformed arguments", async (channel, args) => {
    await expect(call(channel, ...args)).rejects.toThrow();
  });
});

describe("the login", () => {
  it("reports whether a login is stored", async () => {
    keyStore.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    await expect(call("adguardhome:status")).resolves.toEqual({ hasKey: true, encryptionAvailable: true });
  });

  it("stores user and password as one Basic Auth secret and logs without it", async () => {
    await call("adguardhome:saveSecret", "admin", "s3cret");
    expect(keyStore.save).toHaveBeenCalledWith("admin:s3cret");
    expect(log.info).toHaveBeenCalledTimes(1);
    expect(String(log.info.mock.calls[0]![0])).not.toContain("s3cret");
    expect(service.secretChanged).toHaveBeenCalledTimes(1);
  });

  it("deletes the login without stopping the card (the login is optional)", async () => {
    await call("adguardhome:clearSecret");
    expect(keyStore.clear).toHaveBeenCalledTimes(1);
    expect(shared.halt).not.toHaveBeenCalled();
    expect(service.secretChanged).toHaveBeenCalledTimes(1);
  });
});

describe("adguardhome:start", () => {
  it("starts the service for the origin of the address, also without a login", async () => {
    await call("adguardhome:start", " 192.0.2.1:3000/login.html ");
    keyStore.load.mockResolvedValue(null);
    await runStart();
    expect(binding.allows).not.toHaveBeenCalled();
    expect(service.start).toHaveBeenCalledWith("http://192.0.2.1:3000");
    await expect(sentLogin()).resolves.toBeNull();
  });

  it("refuses an address that cannot be used, and says so", async () => {
    await expect(call("adguardhome:start", "ftp://evil/x")).rejects.toThrow(/[a-z]/i);
    expect(shared.start).not.toHaveBeenCalled();
  });
});

// The login the service would send with its next request.
const sentLogin = () => (service.options!["loadLogin"] as () => Promise<string | null>)();

describe("the service", () => {
  it("sends the stored login to the address it belongs to only", async () => {
    expect(binding.file).toContain("adguardhome-origin.txt");
    keyStore.load.mockResolvedValue("a:b");
    await expect(sentLogin()).resolves.toBeNull();
    await call("adguardhome:start", "192.0.2.1");
    await runStart();
    expect(binding.allows).toHaveBeenCalledWith("http://192.0.2.1");
    await expect(sentLogin()).resolves.toBe("a:b");
    binding.allows.mockResolvedValueOnce(false);
    await call("adguardhome:start", "192.0.2.66");
    await runStart();
    // The card starts all the same: many servers need no login.
    expect(service.start).toHaveBeenCalledTimes(2);
    await expect(sentLogin()).resolves.toBeNull();
  });

  it("keeps a new login from the running card until the next start says where it goes", async () => {
    keyStore.load.mockResolvedValue("a:b");
    await call("adguardhome:start", "192.0.2.1");
    await runStart();
    await call("adguardhome:saveSecret", "admin", "new");
    expect(binding.reset).toHaveBeenCalledTimes(1);
    await expect(sentLogin()).resolves.toBeNull();
    await call("adguardhome:clearSecret");
    expect(binding.reset).toHaveBeenCalledTimes(2);
  });

  it("shows the Connected badge only for fresh data", () => {
    const onCard = service.options!["onCard"] as (card: { kind: string; stale?: boolean }) => void;
    onCard({ kind: "status", stale: false });
    onCard({ kind: "status", stale: true });
    onCard({ kind: "message" });
    expect(shared.publishCard.mock.calls.map((entry) => entry[1])).toEqual([true, false, false]);
  });

  it("fetches with the environment's fetch function", () => {
    (service.options!["fetchFn"] as (url: string, init: unknown) => unknown)("http://x", { method: "GET" });
    expect(env.fetchFn).toHaveBeenCalledWith("http://x", { method: "GET" });
  });

  it("logs through the source's logger", () => {
    expect(service.options!["log"]).toBe(log);
  });
});

describe("adguardhomeIpc: details", () => {
  it("keeps the login file in the environment's data folder and names the secret for its messages", () => {
    expect(path.dirname(String(keyStoreArgs[0]![0]))).toBe("data-dir");
    expect(typeof keyStoreArgs[0]![4]).toBe("string");
    expect(keyStoreArgs[0]![4]).not.toBe("");
  });

  it("logs that a login was saved and that it was deleted, each with a message", async () => {
    await call("adguardhome:saveSecret", "admin", "s3cret");
    await call("adguardhome:clearSecret");
    expect(log.info).toHaveBeenCalledTimes(2);
    for (const [message] of log.info.mock.calls) expect(String(message)).not.toBe("");
  });
});
