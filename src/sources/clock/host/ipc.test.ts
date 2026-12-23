import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as TemplateSourceIpcModule from "../../../sourcekit/host/templateSourceIpc";

const { handlers, listeners, env, shared, service } = vi.hoisted(() => {
  const registry = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  const onRegistry = new Map<string, (event: unknown, ...args: unknown[]) => void>();
  return {
    handlers: registry,
    listeners: onRegistry,
    env: {
      ipc: {
        handle: vi.fn((channel: string, handler: never) => registry.set(channel, handler)),
        on: vi.fn((channel: string, listener: never) => onRegistry.set(channel, listener)),
      },
    },
    shared: {
      authorize: vi.fn(),
      publishCard: vi.fn(),
      start: vi.fn(),
      register: vi.fn(() => ({ refreshSoon: vi.fn(), stop: vi.fn() })),
      args: [] as unknown[],
    },
    service: { options: null as Record<string, unknown> | null, start: vi.fn(), setStyle: vi.fn() },
  };
});

// The real registration of the channels (sender and argument checks) around fake flows.
vi.mock("../../../sourcekit/host/templateSourceIpc", async (importOriginal) => ({
  TemplateSourceIpc: class
    extends (await importOriginal<typeof TemplateSourceIpcModule>()).TemplateSourceIpc
  {
    override authorize = shared.authorize;
    override publishCard = shared.publishCard;
    override start = shared.start;
    override register = shared.register;
    constructor(...args: ConstructorParameters<typeof TemplateSourceIpcModule.TemplateSourceIpc>) {
      super(...args);
      shared.args = args;
    }
  },
}));
vi.mock("./service", () => ({
  ClockService: class {
    start = service.start;
    setStyle = service.setStyle;
    constructor(options: Record<string, unknown>) {
      service.options = options;
    }
  },
}));

import { registerClockIpc } from "./ipc";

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

beforeEach(() => {
  vi.clearAllMocks();
  isMainRenderer.mockReturnValue(true);
  handlers.clear();
  listeners.clear();
  handle = registerClockIpc(options as never, env as never);
});

describe("registerClockIpc", () => {
  it("shares the common wiring under the clock prefix and returns its handle", () => {
    expect(shared.args[0]).toBe(options);
    expect(shared.args[2]).toBe("clock");
    expect(handle).toBe(shared.register.mock.results[0]!.value);
  });

  it("registers only start and setStyle (the rest is shared)", () => {
    expect([...handlers.keys()]).toEqual(["clock:start"]);
    expect([...listeners.keys()]).toEqual(["clock:setStyle"]);
  });

  it("never tells the badge that the card is connected: there is nothing to connect to", () => {
    const onCard = service.options?.["onCard"] as (card: unknown) => void;
    onCard({ style: { primary: 1, secondary: 2 } });
    expect(shared.publishCard).toHaveBeenCalledWith({ style: { primary: 1, secondary: 2 } }, false);
  });
});

describe("clock:start", () => {
  it("authorizes its sender first", async () => {
    shared.authorize.mockImplementationOnce(() => {
      throw new Error("Unauthorized renderer.");
    });
    await expect(call("clock:start", 12, 141, false)).rejects.toThrow("Unauthorized");
    expect(shared.start).not.toHaveBeenCalled();
  });

  it.each([
    [[]],
    [[12]],
    [[12, 141]],
    [[256, 0, false]],
    [[0, -1, false]],
    [["12", 0, false]],
    [[12, 141, 1]],
    [[12, 141, false, 7]],
  ])("refuses the arguments %j", async (args) => {
    await expect(call("clock:start", ...args)).rejects.toThrow();
    expect(shared.start).not.toHaveBeenCalled();
  });

  it("starts without a precondition and starts the service with the colours once the view is open", async () => {
    await call("clock:start", 12, 141, true);
    const [precondition, startService] = shared.start.mock.calls[0]!;
    expect(precondition).toBeNull();
    (startService as () => void)();
    expect(service.start).toHaveBeenCalledWith({ style: { primary: 12, secondary: 141 }, minimal: true });
  });
});

/**
 * Send the setStyle message the way the renderer does.
 * @param args the arguments after the event
 */
function send(...args: unknown[]): void {
  listeners.get("clock:setStyle")!({}, ...args);
}

describe("clock:setStyle", () => {
  it("recolours the running card", () => {
    send(7, 200, true);
    expect(service.setStyle).toHaveBeenCalledWith({ style: { primary: 7, secondary: 200 }, minimal: true });
  });

  it("ignores a sender that is not the main window", () => {
    isMainRenderer.mockReturnValue(false);
    send(7, 200, false);
    expect(service.setStyle).not.toHaveBeenCalled();
  });

  it.each([
    [[]],
    [[7]],
    [[7, 200]],
    [[7, 300, false]],
    [[7, "x", false]],
    [[7, 200, 1]],
    [[7, 200, false, 1]],
  ])("drops the invalid arguments %j", (args) => {
    send(...args);
    expect(service.setStyle).not.toHaveBeenCalled();
  });
});
