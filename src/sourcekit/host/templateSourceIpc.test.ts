import { describe, expect, it, vi } from "vitest";
import type { IpcSenderEvent } from "../../core/ipcAuth";
import { TemplateSourceIpc } from "./templateSourceIpc";
import type { SourcePrefix, SourceHost, SourceWindow } from "./templateSourceIpc";
import { START_ABORTED } from "./startGuard";
import { thrownMessage } from "../../testUtils";

const PREFIXES: readonly SourcePrefix[] = ["steam", "openrouter", "unraid", "weather"];
const PAGE_URL = "glimmer://app/templates/card/index.html";

type Listener = (event: IpcSenderEvent, ...args: unknown[]) => unknown;

/**
 * A fake `ipcMain` that keeps the registered listeners.
 * @returns the registrar and a function that calls a channel's listener
 */
function fakeIpc() {
  const listeners = new Map<string, Listener>();
  return {
    ipc: {
      handle: (channel: string, listener: Listener) => void listeners.set(channel, listener),
      on: (channel: string, listener: Listener) => void listeners.set(channel, listener),
    },
    call: (channel: string, event: IpcSenderEvent, ...args: unknown[]) => {
      const listener = listeners.get(channel);
      if (!listener) throw new Error(`No listener for ${channel}`);
      return listener(event, ...args);
    },
    has: (channel: string) => listeners.has(channel),
  };
}

/**
 * Everything one source needs, with fakes that record what happens.
 * @param prefix the source under test
 * @param options who counts as the main renderer, whether the sender is the template page
 * @returns the shared IPC, its fakes and the senders to use
 */
function setup(prefix: SourcePrefix, options: { mainRenderer?: boolean; windowDestroyed?: boolean } = {}) {
  const { ipc, call, has } = fakeIpc();
  const sent: Array<{ channel: string; args: unknown[] }> = [];
  const window: SourceWindow = {
    isDestroyed: () => options.windowDestroyed ?? false,
    webContents: { send: (channel, ...args) => void sent.push({ channel, args }) },
  };
  const templateSender = { id: "template" } as unknown as IpcSenderEvent["sender"];
  const host = {
    isTemplateContents: vi.fn((sender: unknown) => sender === templateSender),
    open: vi.fn(() => Promise.resolve()),
    close: vi.fn(),
    sendCard: vi.fn((_card: unknown): boolean | void => undefined),
    capture: vi.fn(() => Promise.resolve(null)),
  } satisfies SourceHost;
  const state = { mainRenderer: options.mainRenderer ?? true, window: window as SourceWindow | null };
  const shared = new TemplateSourceIpc(
    {
      isMainRenderer: () => state.mainRenderer,
      getMainWindow: () => state.window,
      host,
      pageUrl: PAGE_URL,
      log: { info: vi.fn(), notice: vi.fn(), warn: vi.fn() },
    },
    ipc,
    prefix,
  );
  const { log } = shared["options"];
  const service = { stop: vi.fn(), refreshSoon: vi.fn() };
  const handle = shared.register(service);
  const mainEvent = { sender: {}, senderFrame: null } as unknown as IpcSenderEvent;
  const pageEvent = (url: string, parent: unknown = null): IpcSenderEvent =>
    ({ sender: templateSender, senderFrame: { url, parent } }) as unknown as IpcSenderEvent;
  return { shared, log, service, handle, host, sent, state, call, has, mainEvent, pageEvent };
}

describe.each(PREFIXES)("TemplateSourceIpc (%s)", (prefix) => {
  describe("stop", () => {
    it("stops the service and closes the view", () => {
      const t = setup(prefix);
      t.call(`${prefix}:stop`, t.mainEvent);
      expect(t.service.stop).toHaveBeenCalledTimes(1);
      expect(t.host.close).toHaveBeenCalledTimes(1);
    });

    it("ignores an unauthorized sender", () => {
      const t = setup(prefix, { mainRenderer: false });
      t.call(`${prefix}:stop`, t.mainEvent);
      expect(t.service.stop).not.toHaveBeenCalled();
      expect(t.host.close).not.toHaveBeenCalled();
    });

    it("ignores malformed arguments", () => {
      const t = setup(prefix);
      t.call(`${prefix}:stop`, t.mainEvent, "unexpected");
      expect(t.service.stop).not.toHaveBeenCalled();
    });
  });

  describe("capture", () => {
    it("returns the captured frame", async () => {
      const t = setup(prefix);
      const frame = { changed: false } as const;
      t.host.capture.mockResolvedValueOnce(frame as never);
      await expect(t.call(`${prefix}:capture`, t.mainEvent)).resolves.toEqual(frame);
    });

    it("refuses an unauthorized sender", () => {
      const t = setup(prefix, { mainRenderer: false });
      expect(() => t.call(`${prefix}:capture`, t.mainEvent)).toThrow();
      expect(t.host.capture).not.toHaveBeenCalled();
    });

    it("refuses arguments", () => {
      const t = setup(prefix);
      expect(() => t.call(`${prefix}:capture`, t.mainEvent, "x")).toThrow();
    });
  });

  describe("template:rendered", () => {
    const trusted = PAGE_URL;

    it("tells the main window that a card was painted", () => {
      const t = setup(prefix);
      t.call("template:rendered", t.pageEvent(trusted));
      expect(t.sent).toEqual([{ channel: `${prefix}:rendered`, args: [] }]);
    });

    it("ignores a sender that is not the template view", () => {
      const t = setup(prefix);
      t.call("template:rendered", t.mainEvent);
      expect(t.sent).toEqual([]);
    });

    it("ignores another page or a sub frame in the template view", () => {
      const t = setup(prefix);
      t.call("template:rendered", t.pageEvent("glimmer://app/templates/evil/index.html"));
      t.call("template:rendered", t.pageEvent(trusted, {}));
      t.call("template:rendered", t.pageEvent("https://example.org/"));
      expect(t.sent).toEqual([]);
    });

    it("ignores arguments", () => {
      const t = setup(prefix);
      t.call("template:rendered", t.pageEvent(trusted), "unexpected");
      expect(t.sent).toEqual([]);
    });

    it("does not send to a window that is gone", () => {
      const gone = setup(prefix, { windowDestroyed: true });
      gone.call("template:rendered", gone.pageEvent(trusted));
      const none = setup(prefix);
      none.state.window = null;
      none.call("template:rendered", none.pageEvent(trusted));
      expect(gone.sent).toEqual([]);
      expect(none.sent).toEqual([]);
    });
  });

  describe("publishCard", () => {
    it("shows the card and reports whether it carries real data", () => {
      const t = setup(prefix);
      const card = { kind: "x" };
      t.shared.publishCard(card, true);
      t.shared.publishCard(card, false);
      expect(t.host.sendCard).toHaveBeenCalledTimes(2);
      expect(t.sent).toEqual([
        { channel: `${prefix}:connected`, args: [true] },
        { channel: `${prefix}:connected`, args: [false] },
      ]);
    });

    it("does not call a card connected that the page rejected", () => {
      const t = setup(prefix);
      t.host.sendCard.mockReturnValueOnce(false).mockReturnValueOnce(true);
      t.shared.publishCard({}, true);
      t.shared.publishCard({}, true);
      expect(t.sent.map((message) => message.args)).toEqual([[false], [true]]);
    });

    it("still shows the card when the window is gone", () => {
      const t = setup(prefix, { windowDestroyed: true });
      t.shared.publishCard({}, true);
      expect(t.host.sendCard).toHaveBeenCalledTimes(1);
      expect(t.sent).toEqual([]);
    });
  });

  it("authorize accepts the main renderer and refuses everything else", () => {
    expect(() => setup(prefix).shared.authorize({} as IpcSenderEvent)).not.toThrow();
    expect(() => setup(prefix, { mainRenderer: false }).shared.authorize({} as IpcSenderEvent)).toThrow();
  });

  it("hands out a stop for the quit that cancels a pending start and waits for the service", async () => {
    const t = setup(prefix);
    let release!: () => void;
    const started = t.shared.start(() => new Promise<void>((resolve) => (release = resolve)), vi.fn());
    let cleanedUp = false;
    t.service.stop.mockImplementation(() =>
      Promise.resolve().then(() => {
        cleanedUp = true;
      }),
    );
    await t.handle.stop();
    expect(cleanedUp).toBe(true);
    release();
    await expect(started).rejects.toThrow(START_ABORTED);
  });

  it("hands out a refresh handle", () => {
    const t = setup(prefix);
    t.handle.refreshSoon();
    expect(t.service.refreshSoon).toHaveBeenCalledTimes(1);
  });

  it("registers its own channels", () => {
    const t = setup(prefix);
    for (const name of ["stop", "capture"]) expect(t.has(`${prefix}:${name}`)).toBe(true);
    // The card views render offscreen at the display size: nothing positions them (D53).
    expect(t.has(`${prefix}:setView`)).toBe(false);
    expect(t.has("template:rendered")).toBe(true);
  });
});

describe("TemplateSourceIpc on one shared registrar", () => {
  it("registers template:rendered once and relays it through every source", () => {
    const on = vi.fn();
    const ipc = { handle: vi.fn(), on };
    const trusted = PAGE_URL;
    const senders = { steam: { id: "steam" }, openrouter: { id: "openrouter" } };
    const sent: string[] = [];
    for (const prefix of ["steam", "openrouter"] as const) {
      const sender = senders[prefix];
      const shared = new TemplateSourceIpc(
        {
          isMainRenderer: () => true,
          getMainWindow: () => ({
            isDestroyed: () => false,
            webContents: { send: (c: string) => void sent.push(c) },
          }),
          host: {
            isTemplateContents: (s: unknown) => s === sender,
            open: vi.fn(),
            close: vi.fn(),
            sendCard: vi.fn(),
            capture: vi.fn(),
          } as unknown as SourceHost,
          pageUrl: PAGE_URL,
          log: { info: vi.fn(), notice: vi.fn(), warn: vi.fn() },
        },
        ipc,
        prefix,
      );
      shared.register({ stop: vi.fn(), refreshSoon: vi.fn() });
    }
    const rendered = on.mock.calls.filter(([channel]) => channel === "template:rendered");
    expect(rendered).toHaveLength(1);
    const listener = rendered[0]?.[1] as Listener;
    listener({
      sender: senders.openrouter,
      senderFrame: { url: trusted, parent: null },
    } as unknown as IpcSenderEvent);
    expect(sent).toEqual(["openrouter:rendered"]);
  });
});

describe("TemplateSourceIpc.start", () => {
  it("opens the view, then starts the service", async () => {
    const t = setup("steam");
    const startService = vi.fn();
    await t.shared.start(null, startService);
    expect(t.host.open).toHaveBeenCalledTimes(1);
    expect(startService).toHaveBeenCalledTimes(1);
  });

  it("does not open anything when the precondition refuses", async () => {
    const t = setup("steam");
    const startService = vi.fn();
    await expect(t.shared.start(() => Promise.reject(new Error("no key")), startService)).rejects.toThrow();
    expect(t.host.open).not.toHaveBeenCalled();
    expect(startService).not.toHaveBeenCalled();
  });

  it("is aborted by a stop that arrives during the precondition", async () => {
    const t = setup("steam");
    let release!: () => void;
    const startService = vi.fn();
    const started = t.shared.start(() => new Promise<void>((resolve) => (release = resolve)), startService);
    t.shared.halt(t.service);
    release();
    await expect(started).rejects.toThrow(START_ABORTED);
    expect(t.host.open).not.toHaveBeenCalled();
    expect(startService).not.toHaveBeenCalled();
  });

  it("reports a load that a stop cut off as an abort, not as the load error", async () => {
    const t = setup("steam");
    let fail!: (error: Error) => void;
    t.host.open.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => (fail = reject)));
    const started = t.shared.start(null, vi.fn());
    await Promise.resolve();
    t.shared.halt(t.service);
    const cut = new Error("ERR_ABORTED (-3) loading 'file:///C:/Users/someone/index.html'");
    fail(cut);
    await expect(started).rejects.toThrow(START_ABORTED);
    await expect(started).rejects.toHaveProperty("cause", cut);
  });

  it("names the code of a load error when no stop came, without the path in its message", async () => {
    const t = setup("steam");
    const error = Object.assign(new Error("loading 'file:///C:/Users/someone/index.html'"), {
      code: "ERR_FILE_NOT_FOUND",
    });
    t.host.open.mockImplementationOnce(() => Promise.reject(error));
    const started = t.shared.start(null, vi.fn());
    await expect(started).rejects.toThrow("ERR_FILE_NOT_FOUND");
    await expect(started).rejects.toHaveProperty("cause", error);
    await expect(started).rejects.not.toThrow("someone");
  });

  it("closes the view again when a stop arrives while it loads", async () => {
    const t = setup("steam");
    let release!: () => void;
    t.host.open.mockImplementationOnce(() => new Promise<void>((resolve) => (release = resolve)));
    const startService = vi.fn();
    const started = t.shared.start(null, startService);
    await Promise.resolve();
    t.shared.halt(t.service);
    t.host.close.mockClear();
    release();
    await expect(started).rejects.toThrow(START_ABORTED);
    expect(t.host.close).toHaveBeenCalledTimes(1);
    expect(startService).not.toHaveBeenCalled();
  });

  it("leaves the shared view open when a newer start took over", async () => {
    const t = setup("steam");
    let release!: () => void;
    t.host.open.mockImplementationOnce(() => new Promise<void>((resolve) => (release = resolve)));
    const first = t.shared.start(null, vi.fn());
    await Promise.resolve();
    t.shared.halt(t.service);
    const second = t.shared.start(null, vi.fn());
    await second;
    t.host.close.mockClear();
    release();
    await expect(first).rejects.toThrow(START_ABORTED);
    expect(t.host.close).not.toHaveBeenCalled();
  });
});

describe("TemplateSourceIpc.halt", () => {
  it("stops the service and closes the view", () => {
    const t = setup("openrouter");
    t.shared.halt(t.service);
    expect(t.service.stop).toHaveBeenCalledTimes(1);
    expect(t.host.close).toHaveBeenCalledTimes(1);
  });
});

describe("template source authorization message", () => {
  it("explains the refusal of an unauthorized sender", () => {
    const t = setup("openrouter", { mainRenderer: false });
    expect(thrownMessage(() => t.call("openrouter:capture", t.mainEvent))).not.toBe("");
  });
});

describe("handle and on", () => {
  it("answers with the checked arguments of the channel", async () => {
    const t = setup("discord");
    const run = vi.fn(() => "list");
    t.shared.handle("discord:channels", run);
    await expect(t.call("discord:channels", t.mainEvent, "123456789012345678")).resolves.toBe("list");
    expect(run).toHaveBeenCalledWith("123456789012345678");
    await expect(t.call("discord:channels", t.mainEvent, "not an id")).rejects.toThrow(
      "Invalid IPC arguments",
    );
    t.state.mainRenderer = false;
    await expect(t.call("discord:channels", t.mainEvent, "123456789012345678")).rejects.toThrow(
      "Unauthorized",
    );
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("passes a message on only from the main renderer and with valid arguments", () => {
    const t = setup("lhm");
    const run = vi.fn();
    t.shared.on("lhm:setHistory", run);
    t.call("lhm:setHistory", t.mainEvent, true);
    t.call("lhm:setHistory", t.mainEvent, "yes");
    t.state.mainRenderer = false;
    t.call("lhm:setHistory", t.mainEvent, false);
    expect(run.mock.calls).toEqual([[true]]);
  });
});

/**
 * A source with a secret whose steps are recorded in order.
 * @param extras the binding and the hooks
 * @returns the fakes of the source, its store and the steps
 */
function withSecret(extras: boolean) {
  const t = setup("lhm");
  const steps: string[] = [];
  const step = (name: string) => () => void steps.push(name);
  const store = {
    status: vi.fn(() => Promise.resolve({ hasKey: true })),
    save: vi.fn(async (_secret: string) => step("save")()),
    clear: vi.fn(async () => step("clear")()),
  };
  t.shared.handleSecret({
    store,
    name: "Test: login",
    ...(extras && {
      binding: { reset: async () => step("reset")() },
      beforeSave: step("beforeSave"),
      afterSave: step("afterSave"),
      beforeClear: step("beforeClear"),
    }),
  });
  return { ...t, store, steps };
}

describe("handleSecret", () => {
  const LOGIN = ["user", "pässword"] as const;

  it("answers the status without the secret", async () => {
    const t = withSecret(false);
    await expect(t.call("lhm:status", t.mainEvent)).resolves.toEqual({ hasKey: true });
  });

  it("stores the parts of a login joined by a colon and forgets the old address", async () => {
    const t = withSecret(true);
    await t.call("lhm:saveSecret", t.mainEvent, ...LOGIN);
    expect(t.store.save).toHaveBeenCalledWith("user:pässword");
    expect(t.steps).toEqual(["beforeSave", "save", "reset", "afterSave"]);
    expect(t.log.info).toHaveBeenCalledWith("Test: login saved.");
    expect(JSON.stringify(vi.mocked(t.log.info).mock.calls)).not.toContain("pässword");
  });

  it("deletes the secret and forgets its address", async () => {
    const t = withSecret(true);
    await t.call("lhm:clearSecret", t.mainEvent);
    expect(t.steps).toEqual(["beforeClear", "clear", "reset"]);
    expect(t.log.info).toHaveBeenCalledWith("Test: login deleted.");
  });

  it("needs no address and no hooks", async () => {
    const t = withSecret(false);
    await t.call("lhm:saveSecret", t.mainEvent, ...LOGIN);
    await t.call("lhm:clearSecret", t.mainEvent);
    expect(t.steps).toEqual(["save", "clear"]);
  });

  it("logs a secret that cannot be stored or deleted by its code, and shows no path", async () => {
    const t = withSecret(true);
    const denied = Object.assign(new Error("denied, open 'C:/Users/someone/key.bin'"), { code: "EPERM" });
    t.store.save.mockRejectedValueOnce(denied);
    t.store.clear.mockRejectedValueOnce(denied);
    const failures = [
      Promise.resolve(t.call("lhm:saveSecret", t.mainEvent, ...LOGIN)),
      Promise.resolve(t.call("lhm:clearSecret", t.mainEvent)),
    ];
    for (const failure of failures) {
      await expect(failure).rejects.toThrow("EPERM");
      await expect(failure).rejects.toHaveProperty("cause", denied);
      await expect(failure).rejects.not.toThrow("someone");
    }
    const lines = vi.mocked(t.log.warn).mock.calls.map(([line]) => line);
    expect(lines).toHaveLength(2);
    expect(new Set(lines).size).toBe(2);
    for (const line of lines) {
      expect(line).toContain("(EPERM)");
      expect(line).toContain("Test: login");
      expect(line).not.toContain("someone");
      expect(line).not.toContain("pässword");
    }
    expect(t.steps).not.toContain("afterSave");
    expect(t.log.info).not.toHaveBeenCalled();
  });

  it("keeps the wording of an error that has no code, and does not put it in the log", async () => {
    const t = withSecret(false);
    t.store.save.mockRejectedValueOnce(new Error("worded for the user"));
    await expect(t.call("lhm:saveSecret", t.mainEvent, ...LOGIN)).rejects.toThrow("worded for the user");
    expect(t.log.warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(vi.mocked(t.log.warn).mock.calls)).not.toContain("worded");
  });

  it("refuses every other sender and invalid arguments", async () => {
    const t = withSecret(true);
    await expect(t.call("lhm:saveSecret", t.mainEvent, "user")).rejects.toThrow("Invalid IPC arguments");
    t.state.mainRenderer = false;
    for (const [channel, args] of [
      ["status", []],
      ["saveSecret", LOGIN],
      ["clearSecret", []],
    ] as const) {
      await expect(t.call(`lhm:${channel}`, t.mainEvent, ...args)).rejects.toThrow("Unauthorized");
    }
    expect(t.steps).toEqual([]);
    expect(t.store.status).not.toHaveBeenCalled();
  });
});
