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
      setStyle: vi.fn(),
      setLayout: vi.fn(),
      setHistory: vi.fn(),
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
  LhmService: class {
    start = service.start;
    secretChanged = service.secretChanged;
    setStyle = service.setStyle;
    setLayout = service.setLayout;
    setHistory = service.setHistory;
    constructor(options: Record<string, unknown>) {
      service.options = options;
    }
  },
}));

import { BASIC_LOGIN_PATTERN } from "../../../sourcekit/basicLogin";
import * as path from "node:path";
import { registerLhmIpc } from "./ipc";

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
  handle = registerLhmIpc(options as never, env as never);
});

describe("registerLhmIpc", () => {
  it("shares the common wiring under the lhm prefix and returns its handle", () => {
    expect(shared.args[0]).toBe(options);
    expect(shared.args[2]).toBe("lhm");
    expect(shared.register).toHaveBeenCalledWith(expect.objectContaining({ start: service.start }));
    expect(handle).toBe(shared.register.mock.results[0]!.value);
  });

  it("keeps the login encrypted in the environment's data folder, checked against the login pattern", () => {
    expect(String(keyStoreArgs[0]![0])).toContain("lhm-login.bin");
    expect(keyStoreArgs[0]![1]).toBe(env.safeStorage);
    expect(keyStoreArgs[0]![3]).toBe(BASIC_LOGIN_PATTERN);
  });

  it("registers its channels", () => {
    expect([...handlers.keys()].toSorted()).toEqual([
      "lhm:clearSecret",
      "lhm:saveSecret",
      "lhm:start",
      "lhm:status",
    ]);
    expect([...listeners.keys()]).toEqual(["lhm:setStyle", "lhm:setLayout", "lhm:setHistory"]);
  });

  it.each([
    ["lhm:status", []],
    ["lhm:saveSecret", ["admin", "pw"]],
    ["lhm:clearSecret", []],
    ["lhm:start", ["localhost", 8085, 0, 7, "dark", ["cpu"], false]],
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
    ["lhm:status", ["x"]],
    ["lhm:saveSecret", ["ad:min", "pw"]],
    ["lhm:clearSecret", ["x"]],
    ["lhm:start", ["localhost", "8085", 0, 7, "dark", ["cpu"], false]],
    ["lhm:start", ["localhost", 8085, 0, 7, "dark", [], false]],
    ["lhm:start", ["localhost", 8085, 0, 7, "dark", ["storage"], false]],
    ["lhm:start", ["localhost", 8085, 0, 7, "dark"]],
    ["lhm:start", ["localhost", 8085, 0, 7, "dark", ["cpu"]]],
    ["lhm:start", ["localhost", 8085, 0, 7, "dark", ["cpu"], "yes"]],
    ["lhm:start", ["localhost", 8085, 0, 256, "dark", ["cpu"], false]],
  ])("%s refuses malformed arguments", async (channel, args) => {
    await expect(call(channel, ...args)).rejects.toThrow();
  });
});

describe("the login", () => {
  it("reports whether a login is stored", async () => {
    keyStore.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    await expect(call("lhm:status")).resolves.toEqual({ hasKey: true, encryptionAvailable: true });
  });

  it("stores user and password as one Basic Auth secret and logs without it", async () => {
    await call("lhm:saveSecret", "admin", "s3cret");
    expect(keyStore.save).toHaveBeenCalledWith("admin:s3cret");
    expect(log.info).toHaveBeenCalledTimes(1);
    expect(String(log.info.mock.calls[0]![0])).not.toContain("s3cret");
    expect(service.secretChanged).toHaveBeenCalledTimes(1);
  });

  it("deletes the login without stopping the card (the login is optional)", async () => {
    await call("lhm:clearSecret");
    expect(keyStore.clear).toHaveBeenCalledTimes(1);
    expect(shared.halt).not.toHaveBeenCalled();
    expect(service.secretChanged).toHaveBeenCalledTimes(1);
  });
});

describe("lhm:start", () => {
  it("starts the service for the origin and colours, also without a login", async () => {
    await call("lhm:start", " 192.168.1.20 ", 9000, 10, 70, "light", ["drives", "cpu"], true);
    keyStore.load.mockResolvedValue(null);
    await runStart();
    expect(binding.allows).not.toHaveBeenCalled();
    expect(service.start).toHaveBeenCalledWith(
      "http://192.168.1.20:9000",
      { hue: 10, hue2: 70, theme: "light" },
      ["drives", "cpu"],
      true,
    );
  });

  it("refuses a host that is no host", async () => {
    await expect(call("lhm:start", "http://evil/x", 8085, 0, 7, "dark", ["cpu"], false)).rejects.toThrow();
    expect(shared.start).not.toHaveBeenCalled();
  });
});

describe("lhm:setStyle", () => {
  it("recolours the card for the main renderer only, with valid values only", () => {
    const setStyle = listeners.get("lhm:setStyle")!;
    setStyle({}, 20, 90, "light");
    expect(service.setStyle).toHaveBeenCalledWith({ hue: 20, hue2: 90, theme: "light" });
    setStyle({}, 999, 90, "light");
    setStyle({}, 20, 999, "light");
    isMainRenderer.mockReturnValueOnce(false);
    setStyle({}, 21, 7, "dark");
    expect(service.setStyle).toHaveBeenCalledTimes(1);
  });
});

describe("lhm:setLayout", () => {
  it("changes the cards for the main renderer only, with valid values only", () => {
    const setLayout = listeners.get("lhm:setLayout")!;
    setLayout({}, ["ram", "cpu"]);
    expect(service.setLayout).toHaveBeenCalledWith(["ram", "cpu"]);
    setLayout({}, []);
    setLayout({}, ["storage"]);
    isMainRenderer.mockReturnValueOnce(false);
    setLayout({}, ["gpu"]);
    expect(service.setLayout).toHaveBeenCalledTimes(1);
  });
});

describe("lhm:setHistory", () => {
  it("turns the history on or off for the main renderer only, with a boolean only", () => {
    const setHistory = listeners.get("lhm:setHistory")!;
    setHistory({}, true);
    expect(service.setHistory).toHaveBeenCalledWith(true);
    setHistory({}, false);
    expect(service.setHistory).toHaveBeenLastCalledWith(false);
    setHistory({}, "yes");
    setHistory({}, []);
    isMainRenderer.mockReturnValueOnce(false);
    setHistory({}, true);
    expect(service.setHistory).toHaveBeenCalledTimes(2);
  });
});

// The login the service would send with its next request.
const sentLogin = () => (service.options!["loadLogin"] as () => Promise<string | null>)();

describe("the service", () => {
  const START = ["localhost", 8085, 0, 7, "dark", ["cpu"], false] as const;

  it("sends the stored login to the address it belongs to only", async () => {
    expect(binding.file).toContain("lhm-origin.txt");
    keyStore.load.mockResolvedValue("a:b");
    await expect(sentLogin()).resolves.toBeNull();
    await call("lhm:start", ...START);
    await runStart();
    expect(binding.allows).toHaveBeenCalledWith("http://localhost:8085");
    await expect(sentLogin()).resolves.toBe("a:b");
    binding.allows.mockResolvedValueOnce(false);
    await call("lhm:start", "192.168.1.66", ...START.slice(1));
    await runStart();
    // The card starts all the same: many servers need no login.
    expect(service.start).toHaveBeenCalledTimes(2);
    await expect(sentLogin()).resolves.toBeNull();
  });

  it("keeps a new login from the running card until the next start says where it goes", async () => {
    keyStore.load.mockResolvedValue("a:b");
    await call("lhm:start", ...START);
    await runStart();
    await call("lhm:saveSecret", "admin", "new");
    expect(binding.reset).toHaveBeenCalledTimes(1);
    await expect(sentLogin()).resolves.toBeNull();
    await call("lhm:clearSecret");
    expect(binding.reset).toHaveBeenCalledTimes(2);
  });

  it("shows the Connected badge only for fresh sensor data", () => {
    const onCard = service.options!["onCard"] as (card: { body: { kind: string; stale?: boolean } }) => void;
    onCard({ body: { kind: "status", stale: false } });
    onCard({ body: { kind: "status", stale: true } });
    onCard({ body: { kind: "message" } });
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

describe("lhmIpc: details", () => {
  it("keeps the login file in the environment's data folder and names the secret for its messages", () => {
    expect(path.dirname(String(keyStoreArgs[0]![0]))).toBe("data-dir");
    expect(typeof keyStoreArgs[0]![4]).toBe("string");
    expect(keyStoreArgs[0]![4]).not.toBe("");
  });

  it("logs that a login was saved and that it was deleted, each with a message", async () => {
    await call("lhm:saveSecret", "admin", "s3cret");
    await call("lhm:clearSecret");
    expect(log.info).toHaveBeenCalledTimes(2);
    for (const [message] of log.info.mock.calls) expect(String(message)).not.toBe("");
  });

  it("explains why a host and port were refused", async () => {
    await expect(call("lhm:start", "http://evil/x", 8085, 0, 7, "dark", ["cpu"], false)).rejects.toThrow(
      /[a-z]/i,
    );
  });
});
