import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as TemplateSourceIpcModule from "../../../sourcekit/host/templateSourceIpc";

const { handlers, electron, shared, service, workers } = vi.hoisted(() => {
  const registry = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  return {
    handlers: registry,
    electron: {
      ipcMain: {
        handle: vi.fn((channel: string, handler: never) => registry.set(channel, handler)),
        on: vi.fn((channel: string, handler: never) => registry.set(channel, handler)),
      },
    },
    shared: {
      authorize: vi.fn(),
      publishCard: vi.fn(),
      sendToWindow: vi.fn(),
      start: vi.fn(),
      register: vi.fn(() => ({ refreshSoon: vi.fn(), stop: vi.fn() })),
      args: [] as unknown[],
    },
    service: { options: null as Record<string, unknown> | null, start: vi.fn(), watch: vi.fn() },
    workers: [] as string[],
  };
});

vi.mock("electron", () => electron);
vi.mock("node:worker_threads", () => ({
  Worker: class {
    readonly file: string;
    constructor(file: string) {
      this.file = file;
      workers.push(file);
    }
  },
}));
// The real registration of the channels (sender and argument checks) around fake flows.
vi.mock("../../../sourcekit/host/templateSourceIpc", async (importOriginal) => ({
  TemplateSourceIpc: class
    extends (await importOriginal<typeof TemplateSourceIpcModule>()).TemplateSourceIpc
  {
    override authorize = shared.authorize;
    override publishCard = shared.publishCard;
    override sendToWindow = shared.sendToWindow;
    override start = shared.start;
    override register = shared.register;
    constructor(...args: ConstructorParameters<typeof TemplateSourceIpcModule.TemplateSourceIpc>) {
      super(...args);
      shared.args = args;
    }
  },
}));
vi.mock("./service", () => ({
  MediaplayerService: class {
    start = service.start;
    watch = service.watch;
    constructor(options: Record<string, unknown>) {
      service.options = options;
    }
  },
}));

import { registerMediaplayerIpc } from "./ipc";

const log = { info: vi.fn(), notice: vi.fn(), warn: vi.fn() };
let mainRenderer = true;
const options = { host: {}, log, isMainRenderer: () => mainRenderer, getMainWindow: () => null };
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
  workers.length = 0;
  mainRenderer = true;
  handle = registerMediaplayerIpc(options as never);
});

describe("registerMediaplayerIpc", () => {
  it("shares the common wiring under the mediaplayer prefix and returns its handle", () => {
    expect(shared.args[0]).toBe(options);
    expect(shared.args[2]).toBe("mediaplayer");
    expect(handle).toBe(shared.register.mock.results[0]!.value);
  });

  it("registers start and watch (the rest is shared)", () => {
    expect([...handlers.keys()]).toEqual(["mediaplayer:start", "mediaplayer:watch"]);
  });

  it("runs the service on this platform with a worker from the bundle", () => {
    expect(service.options?.["platform"]).toBe(process.platform);
    const createWorker = service.options?.["createWorker"] as () => unknown;
    createWorker();
    expect(workers).toHaveLength(1);
    expect(workers[0]!.replaceAll("\\", "/")).toMatch(/mediaplayerWorker\.js$/);
  });

  it("tells the badge that a track is on the card and nothing else", () => {
    const onCard = service.options?.["onCard"] as (card: unknown) => void;
    onCard({ kind: "player" });
    onCard({ kind: "message" });
    expect(shared.publishCard.mock.calls).toEqual([
      [{ kind: "player" }, true],
      [{ kind: "message" }, false],
    ]);
  });
});

describe("playback report", () => {
  it("passes the playing flag of the service on to the main window", () => {
    const onPlaying = service.options?.["onPlaying"] as (playing: boolean) => void;
    onPlaying(true);
    onPlaying(false);
    expect(shared.sendToWindow.mock.calls).toEqual([
      ["mediaplayer:playing", true],
      ["mediaplayer:playing", false],
    ]);
  });
});

describe("mediaplayer:watch", () => {
  it("turns the playback report of the service on and off", async () => {
    await call("mediaplayer:watch", true);
    await call("mediaplayer:watch", false);
    expect(service.watch.mock.calls).toEqual([[true], [false]]);
  });

  it("ignores a sender that is not the main window", async () => {
    mainRenderer = false;
    await call("mediaplayer:watch", true);
    expect(service.watch).not.toHaveBeenCalled();
  });

  it("ignores arguments that do not fit", async () => {
    await call("mediaplayer:watch", "yes");
    await call("mediaplayer:watch");
    expect(service.watch).not.toHaveBeenCalled();
  });
});

describe("mediaplayer:start", () => {
  it("authorizes its sender first", async () => {
    shared.authorize.mockImplementationOnce(() => {
      throw new Error("Unauthorized renderer.");
    });
    await expect(call("mediaplayer:start")).rejects.toThrow("Unauthorized");
    expect(shared.start).not.toHaveBeenCalled();
  });

  it("refuses arguments", async () => {
    await expect(call("mediaplayer:start", "extra")).rejects.toThrow();
    expect(shared.start).not.toHaveBeenCalled();
  });

  it("starts without a precondition and starts the service once the view is open", async () => {
    await call("mediaplayer:start");
    const [precondition, startService] = shared.start.mock.calls[0]!;
    expect(precondition).toBeNull();
    (startService as () => void)();
    expect(service.start).toHaveBeenCalledTimes(1);
  });
});
