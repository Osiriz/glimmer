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
      client: vi.fn(),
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
  BeszelService: class {
    start = service.start;
    secretChanged = service.secretChanged;
    setStyle = service.setStyle;
    setLayout = service.setLayout;
    setHistory = service.setHistory;
    client = service.client;
    constructor(options: Record<string, unknown>) {
      service.options = options;
    }
  },
}));

import { t } from "../../../shared/i18n/translate";
import { BASIC_LOGIN_PATTERN } from "../../../sourcekit/basicLogin";
import { BeszelApiError } from "./api";
import { registerBeszelIpc } from "./ipc";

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
  binding.allows.mockResolvedValue(true);
  keyStore.load.mockResolvedValue("me@example.test:pw");
  handle = registerBeszelIpc(options as never, env as never);
});

const HUB = "http://192.168.1.10:8090";
const START = [HUB, "abc123", 10, 70, "light", ["systems", "cpu"], true] as const;

describe("registerBeszelIpc", () => {
  it("shares the common wiring under its prefix and returns its handle", () => {
    expect(shared.args[0]).toBe(options);
    expect(shared.args[2]).toBe("beszel");
    expect(shared.register).toHaveBeenCalledWith(expect.objectContaining({ start: service.start }));
    expect(handle).toBe(shared.register.mock.results[0]!.value);
  });

  it("keeps the login encrypted and bound to an address", () => {
    expect(String(keyStoreArgs[0]![0])).toContain("beszel-login.bin");
    expect(keyStoreArgs[0]![1]).toBe(env.safeStorage);
    expect(keyStoreArgs[0]![3]).toBe(BASIC_LOGIN_PATTERN);
    expect(binding.file).toContain("beszel-origin.txt");
  });

  it("registers its channels", () => {
    expect([...handlers.keys()].toSorted()).toEqual([
      "beszel:clearSecret",
      "beszel:saveSecret",
      "beszel:start",
      "beszel:status",
      "beszel:systems",
    ]);
    expect([...listeners.keys()]).toEqual(["beszel:setStyle", "beszel:setLayout", "beszel:setHistory"]);
  });

  it.each([
    ["beszel:status", []],
    ["beszel:saveSecret", ["me@example.test", "pw"]],
    ["beszel:clearSecret", []],
    ["beszel:systems", [HUB]],
    ["beszel:start", START],
  ])("%s authorizes its sender first", async (channel, args) => {
    shared.authorize.mockImplementationOnce(() => {
      throw new Error("Unauthorized renderer.");
    });
    await expect(call(channel, ...args)).rejects.toThrow("Unauthorized");
    expect(keyStore.save).not.toHaveBeenCalled();
    expect(keyStore.clear).not.toHaveBeenCalled();
    expect(service.client).not.toHaveBeenCalled();
    expect(shared.start).not.toHaveBeenCalled();
  });
});

describe("the login", () => {
  it("is stored as one secret, not logged, and starts a new session", async () => {
    await call("beszel:saveSecret", "me@example.test", "s3cret");
    expect(keyStore.save).toHaveBeenCalledWith("me@example.test:s3cret");
    expect(JSON.stringify(log.info.mock.calls)).not.toMatch(/s3cret|example/);
    expect(service.secretChanged).toHaveBeenCalledTimes(1);
  });

  it("stops the card before it is stored, so that a new login cannot go to the old address", async () => {
    await call("beszel:saveSecret", "me@example.test", "s3cret");
    expect(shared.halt).toHaveBeenCalledTimes(1);
    expect(shared.halt.mock.invocationCallOrder[0]).toBeLessThan(keyStore.save.mock.invocationCallOrder[0]!);
  });

  it("stops the card when it is deleted", async () => {
    await call("beszel:clearSecret");
    expect(shared.halt).toHaveBeenCalledTimes(1);
    expect(keyStore.clear).toHaveBeenCalledTimes(1);
    expect(service.secretChanged).toHaveBeenCalledTimes(1);
  });
});

describe("the servers for the form", () => {
  it("are read with the stored login from the origin of the address", async () => {
    service.client.mockReturnValue({ systems: async () => [{ id: "s1", name: "homelab" }] });
    await expect(call("beszel:systems", `${HUB}/system/x`)).resolves.toEqual({
      ok: true,
      items: [{ id: "s1", name: "homelab" }],
    });
    expect(service.client).toHaveBeenCalledWith(HUB, "me@example.test:pw", expect.any(AbortSignal));
  });

  it.each([
    ["no-login", () => keyStore.load.mockResolvedValue(null)],
    ["other-address", () => binding.allows.mockResolvedValue(false)],
  ])("are not asked for: %s", async (reason, prepare) => {
    prepare();
    await expect(call("beszel:systems", HUB)).resolves.toEqual({ ok: false, reason });
    expect(service.client).not.toHaveBeenCalled();
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it("say why they could not be read, in the log without the address", async () => {
    service.client.mockReturnValue({ systems: () => Promise.reject(new BeszelApiError("auth", 400)) });
    await expect(call("beszel:systems", HUB)).resolves.toEqual({ ok: false, reason: "rejected" });
    expect(String(log.warn.mock.calls[0]![0])).not.toContain("192.168");
  });

  it("need an address", async () => {
    await expect(call("beszel:systems", "ftp://x")).rejects.toThrow(t("error.invalidServerUrl"));
  });
});

describe("the card", () => {
  it("starts with the origin, the server and the look", async () => {
    await call("beszel:start", ...START);
    await runStart();
    expect(binding.allows).toHaveBeenCalledWith(HUB);
    expect(service.start).toHaveBeenCalledWith(
      { origin: HUB, systemId: "abc123" },
      { hue: 10, hue2: 70, theme: "light" },
      ["systems", "cpu"],
      true,
    );
  });

  it.each([
    ["without a login", "beszel.loginMissing", () => keyStore.load.mockResolvedValue(null)],
    [
      "for an address the login does not belong to",
      "error.otherAddress",
      () => binding.allows.mockResolvedValue(false),
    ],
  ] as const)("does not start %s", async (_name, reason, prepare) => {
    prepare();
    await call("beszel:start", ...START);
    await expect(runStart()).rejects.toThrow(t(reason));
    expect(service.start).not.toHaveBeenCalled();
  });

  it("refuses an address that is none", async () => {
    await expect(call("beszel:start", "ftp://x", ...START.slice(1))).rejects.toThrow();
    expect(shared.start).not.toHaveBeenCalled();
  });

  it("asks for a server while none is picked", async () => {
    await expect(call("beszel:start", HUB, "", ...START.slice(2))).rejects.toThrow(
      t("beszel.pickSystemFirst"),
    );
    expect(shared.start).not.toHaveBeenCalled();
  });

  it("takes a new look while it runs, with valid values only", () => {
    listeners.get("beszel:setStyle")!({}, 20, 90, "light");
    listeners.get("beszel:setStyle")!({}, 999, 90, "light");
    expect(service.setStyle).toHaveBeenCalledExactlyOnceWith({ hue: 20, hue2: 90, theme: "light" });
    listeners.get("beszel:setLayout")!({}, ["ram"]);
    listeners.get("beszel:setLayout")!({}, []);
    expect(service.setLayout).toHaveBeenCalledExactlyOnceWith(["ram"]);
    listeners.get("beszel:setHistory")!({}, false);
    listeners.get("beszel:setHistory")!({}, "no");
    expect(service.setHistory).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("counts as connected only with fresh values", () => {
    const onCard = service.options!["onCard"] as (card: { body: { kind: string; stale?: boolean } }) => void;
    onCard({ body: { kind: "status", stale: false } });
    onCard({ body: { kind: "status", stale: true } });
    onCard({ body: { kind: "message" } });
    expect(shared.publishCard.mock.calls.map((entry) => entry[1])).toEqual([true, false, false]);
  });

  it("asks with the environment's network, the stored login and the source's logger", async () => {
    expect(service.options!["fetchFn"]).toBe(env.fetchFn);
    expect(service.options!["log"]).toBe(log);
    await expect((service.options!["loadLogin"] as () => Promise<string>)()).resolves.toBe(
      "me@example.test:pw",
    );
  });
});
