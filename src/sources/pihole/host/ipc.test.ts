import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as TemplateSourceIpcModule from "../../../sourcekit/host/templateSourceIpc";

const { handlers, env, shared, keyStore, keyStoreArgs, binding, service } = vi.hoisted(() => {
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
    binding: { allows: vi.fn(async (_origin: string) => true), reset: vi.fn(), file: "" },
    service: { options: null as Record<string, unknown> | null, start: vi.fn(), secretChanged: vi.fn() },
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
  PiholeService: class {
    start = service.start;
    secretChanged = service.secretChanged;
    constructor(options: Record<string, unknown>) {
      service.options = options;
    }
  },
}));

import * as path from "node:path";
import { t } from "../../../shared/i18n/translate";
import { registerPiholeIpc } from "./ipc";

const URL_TEXT = "192.168.1.53";
const ORIGIN = "http://192.168.1.53";
const KEY = "pässword with space";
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
  handle = registerPiholeIpc(options as never, env as never);
});

describe("registerPiholeIpc", () => {
  it("shares the common wiring under the pihole prefix and returns its handle", () => {
    expect(shared.args[0]).toBe(options);
    expect(shared.args[2]).toBe("pihole");
    expect(shared.register).toHaveBeenCalledWith(expect.objectContaining({ start: service.start }));
    expect(handle).toBe(shared.register.mock.results[0]!.value);
  });

  it("keeps the password encrypted in the environment's data folder", () => {
    expect(String(keyStoreArgs[0]![0])).toContain("pihole-password.bin");
    expect(keyStoreArgs[0]![1]).toBe(env.safeStorage);
  });

  it("registers the four channels", () => {
    expect([...handlers.keys()].toSorted()).toEqual([
      "pihole:clearSecret",
      "pihole:saveSecret",
      "pihole:start",
      "pihole:status",
    ]);
  });

  it.each([
    ["pihole:status", []],
    ["pihole:saveSecret", [KEY]],
    ["pihole:clearSecret", []],
    ["pihole:start", [URL_TEXT]],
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
    ["pihole:status", ["x"]],
    ["pihole:saveSecret", [""]],
    ["pihole:clearSecret", ["x"]],
    ["pihole:start", [42]],
  ])("%s refuses malformed arguments", async (channel, args) => {
    await expect(call(channel, ...args)).rejects.toThrow();
  });
});

describe("the password", () => {
  it("reports whether a password is stored", async () => {
    keyStore.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    await expect(call("pihole:status")).resolves.toEqual({ hasKey: true, encryptionAvailable: true });
  });

  it("stores a new password and logs it without the password", async () => {
    await call("pihole:saveSecret", KEY);
    expect(keyStore.save).toHaveBeenCalledWith(KEY);
    expect(log.info).toHaveBeenCalledTimes(1);
    expect(String(log.info.mock.calls[0]![0])).not.toContain(KEY);
    // The service forgets the session of the old password.
    expect(service.secretChanged).toHaveBeenCalledTimes(1);
  });

  it("deletes the password and stops the card", async () => {
    await call("pihole:clearSecret");
    expect(shared.halt).toHaveBeenCalledWith(expect.objectContaining({ start: service.start }));
    expect(keyStore.clear).toHaveBeenCalledTimes(1);
    expect(service.secretChanged).toHaveBeenCalledTimes(1);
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

describe("pihole:start", () => {
  it("needs a stored password, then starts the service for the Pi-hole origin", async () => {
    keyStore.load.mockResolvedValue(KEY);
    await call("pihole:start", URL_TEXT);
    await runStart();
    expect(service.start).toHaveBeenCalledWith(ORIGIN);
  });

  it("reduces the typed address to its origin before the password is ever sent", async () => {
    keyStore.load.mockResolvedValue(KEY);
    await call("pihole:start", "https://pi.example:8443/admin/path?x=1");
    await runStart();
    expect(service.start).toHaveBeenCalledWith("https://pi.example:8443");
  });

  it("refuses an address that is no Pi-hole", async () => {
    await expect(call("pihole:start", "")).rejects.toThrow();
    expect(shared.start).not.toHaveBeenCalled();
  });

  it("refuses to start without a stored password", async () => {
    keyStore.load.mockResolvedValue(null);
    await call("pihole:start", URL_TEXT);
    await expect(runStart()).rejects.toThrow();
    expect(service.start).not.toHaveBeenCalled();
  });

  it("refuses an address the password was not typed for, and sends nothing there", async () => {
    keyStore.load.mockResolvedValue(KEY);
    binding.allows.mockResolvedValueOnce(false);
    await call("pihole:start", URL_TEXT);
    await expect(runStart()).rejects.toThrow(t("error.otherAddress"));
    expect(binding.file).toContain("pihole-origin.txt");
    expect(binding.allows).toHaveBeenCalledWith(ORIGIN);
    expect(service.start).not.toHaveBeenCalled();
    expect(keyStore.clear).not.toHaveBeenCalled();
  });

  it("binds no address while no password is stored", async () => {
    keyStore.load.mockResolvedValue(null);
    await call("pihole:start", URL_TEXT);
    await expect(runStart()).rejects.toThrow(t("error.noPassword"));
    expect(binding.allows).not.toHaveBeenCalled();
  });

  it("forgets the address after a new password was stored or the old one deleted", async () => {
    await call("pihole:saveSecret", KEY);
    expect(binding.reset).toHaveBeenCalledTimes(1);
    expect(keyStore.save.mock.invocationCallOrder[0]).toBeLessThan(
      binding.reset.mock.invocationCallOrder[0]!,
    );
    await call("pihole:clearSecret");
    expect(binding.reset).toHaveBeenCalledTimes(2);
  });
});

describe("the service", () => {
  it("loads the password from the store", async () => {
    keyStore.load.mockResolvedValue(KEY);
    await expect((service.options!["loadPassword"] as () => Promise<string | null>)()).resolves.toBe(KEY);
  });

  it("shows the Connected badge only for fresh Pi-hole data", () => {
    const onCard = service.options!["onCard"] as (card: { kind: string; stale?: boolean }) => void;
    onCard({ kind: "status" });
    onCard({ kind: "status", stale: true });
    onCard({ kind: "error" });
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

describe("survivors of the mutation run", () => {
  it("keeps the password file in the environment's data folder and names the secret for its error messages", () => {
    expect(path.dirname(String(keyStoreArgs[0]![0]))).toBe("data-dir");
    expect(String(keyStoreArgs[0]![4]).trim()).not.toBe("");
  });

  it("logs that the password was deleted, without the password", async () => {
    await call("pihole:clearSecret");
    expect(log.info).toHaveBeenCalledTimes(1);
    expect(String(log.info.mock.calls[0]![0]).trim()).not.toBe("");
  });

  it("logs that the password was saved with a message", async () => {
    await call("pihole:saveSecret", KEY);
    expect(String(log.info.mock.calls[0]![0]).trim()).not.toBe("");
  });

  it("explains why it refuses an unusable address and a missing password", async () => {
    await expect(call("pihole:start", "")).rejects.toThrow(/\S/);
    keyStore.load.mockResolvedValue(null);
    await call("pihole:start", URL_TEXT);
    await expect(runStart()).rejects.toThrow(/\S/);
  });
});
