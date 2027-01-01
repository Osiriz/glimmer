import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as Security from "./core/security";

const m = vi.hoisted(() => {
  const appHandlers = new Map<string, (...args: never[]) => void>();
  const state = {
    lock: true,
    whenReady: Promise.resolve() as Promise<void>,
    window: null as { webContents: { id: number; reload?: () => void } } | null,
    windowOptions: null as Record<string, (...args: never[]) => unknown> | null,
    trayArgs: null as unknown[] | null,
    autostart: false,
    senderIsMain: true,
    frameTrusted: true,
    softwareRendering: false,
    packaged: true,
    startupProblem: null as string | null,
    portableDir: null as string | null,
    portableExe: null as string | null,
    complete: true,
    store: null as { options: unknown } | null,
  };
  const sources = { invalidate: vi.fn(), refreshSoon: vi.fn(), stopAll: vi.fn(() => Promise.resolve()) };
  return {
    state,
    appHandlers,
    sources,
    app: {
      commandLine: { appendSwitch: vi.fn() },
      get isPackaged() {
        return state.packaged;
      },
      getVersion: vi.fn(() => "1.2.3"),
      getPreferredSystemLanguages: vi.fn(() => ["de-DE"]),
      getPath: vi.fn((name: string) => `/${name}`),
      requestSingleInstanceLock: vi.fn(() => state.lock),
      quit: vi.fn(),
      exit: vi.fn(),
      relaunch: vi.fn(),
      disableHardwareAcceleration: vi.fn(),
      on: vi.fn((event: string, handler: (...args: never[]) => void) => appHandlers.set(event, handler)),
      whenReady: vi.fn(() => state.whenReady),
    },
    logger: { error: vi.fn(), warn: vi.fn(), notice: vi.fn(), info: vi.fn() },
    flushLog: vi.fn(() => Promise.resolve()),
    dialog: { showErrorBox: vi.fn() },
    windows: { create: vi.fn(), moveToTray: vi.fn(), show: vi.fn(), send: vi.fn(), markQuitting: vi.fn() },
    tray: { setup: vi.fn(), refresh: vi.fn(), showUpdate: vi.fn() },
    shell: { openExternal: vi.fn(() => Promise.resolve()) },
    updates: { args: null as unknown, start: vi.fn() },
    languageService: { args: null as unknown },
    website: { invalidate: vi.fn(), args: null as unknown },
    fns: {
      isAutostartLaunch: vi.fn(() => state.autostart),
      runAutostartFlow: vi.fn((_options: unknown) => undefined),
      registerContentSources: vi.fn((_options: unknown) => sources),
      registerGalleryIpc: vi.fn((..._args: unknown[]) => undefined),
      electronSourceEnvironment: vi.fn((getMainWindow: () => unknown, _settings?: unknown) => ({
        kind: "environment",
        fetchFn: "fetch",
        getMainWindow,
      })),
      setupLogging: vi.fn((..._args: unknown[]) => m.flushLog),
      registerProcessHealth: vi.fn((..._args: unknown[]) => undefined),
      registerExternalLinksIpc: vi.fn((..._args: unknown[]) => undefined),
      registerReportIpc: vi.fn((..._args: unknown[]) => undefined),
      registerSystemColors: vi.fn((_options: unknown) => undefined),
      isMainRendererFor: vi.fn(() => state.senderIsMain),
      isTrustedRendererFrame: vi.fn(() => state.frameTrusted),
      applyMainSessionPolicy: vi.fn((_contents: unknown) => undefined),
      applyWebsiteSessionPolicy: vi.fn(),
      refuseClientCertificates: vi.fn(),
      registerDisplayChangeKick: vi.fn((_options: unknown) => undefined),
      registerPowerEvents: vi.fn((_options: unknown) => undefined),
      registerWebsiteIpc: vi.fn((..._args: unknown[]) => undefined),
      registerViewLayoutIpc: vi.fn((_check: unknown) => undefined),
      registerWindowFit: vi.fn((_options: unknown) => undefined),
      registerLanguageIpc: vi.fn((_options: unknown) => undefined),
      registerRenderingIpc: vi.fn((_options: unknown) => undefined),
      turnDisplayOff: vi.fn(() => Promise.resolve()),
      flushStorageData: vi.fn(),
      registerAppScheme: vi.fn(),
      serveAppPages: vi.fn(),
      moveSettings: vi.fn((_options: unknown) => Promise.resolve()),
      loadSettings: vi.fn((_options: unknown) => Promise.resolve({ settings: {}, complete: state.complete })),
      registerSettingsIpc: vi.fn((_options: unknown) => undefined),
      settingsIdle: vi.fn(() => Promise.resolve()),
      registerQuitDisplay: vi.fn((_options: unknown) => m.fns.turnDisplayOff),
      readStartupConfig: vi.fn((_file: string, _fs?: unknown, onUnreadable?: (code: string) => void) => {
        if (state.startupProblem !== null) onUnreadable?.(state.startupProblem);
        return { softwareRendering: state.softwareRendering };
      }),
      registerUpdateIpc: vi.fn((_options: unknown) => undefined),
      usePortableData: vi.fn((_app: unknown) => state.portableDir),
      portableExecutable: vi.fn(() => state.portableExe),
    },
  };
});

vi.mock("electron", () => ({
  app: m.app,
  dialog: m.dialog,
  ipcMain: { handle: vi.fn() },
  session: { defaultSession: { flushStorageData: m.fns.flushStorageData } },
  shell: m.shell,
}));
vi.mock("./main/updateIpc", () => ({ registerUpdateIpc: m.fns.registerUpdateIpc }));
vi.mock("./core/updateCheck", () => ({
  UpdateCheck: class {
    start = m.updates.start;
    constructor(options: unknown) {
      m.updates.args = options;
    }
  },
}));
vi.mock("./main/portableData", () => ({
  usePortableData: m.fns.usePortableData,
  portableExecutable: m.fns.portableExecutable,
}));
vi.mock("./main/processHealth", () => ({ registerProcessHealth: m.fns.registerProcessHealth }));
vi.mock("./main/language", () => ({
  registerLanguageIpc: m.fns.registerLanguageIpc,
  LanguageService: class {
    state = null;
    constructor(options: unknown) {
      m.languageService.args = options;
    }
  },
}));
vi.mock("./core/settingsFile", () => ({
  loadSettings: m.fns.loadSettings,
  settingsFiles: (dir: string) => ({ settingsFile: `${dir}/settings.json` }),
}));
vi.mock("./core/settingsStore", () => ({
  SettingsStore: class {
    idle = m.fns.settingsIdle;
    options: unknown;
    constructor(options: unknown) {
      this.options = options;
      m.state.store = this;
    }
  },
}));
vi.mock("./main/settingsIpc", () => ({ registerSettingsIpc: m.fns.registerSettingsIpc }));
vi.mock("./main/quitDisplay", () => ({ registerQuitDisplay: m.fns.registerQuitDisplay }));
vi.mock("./main/renderingIpc", () => ({ registerRenderingIpc: m.fns.registerRenderingIpc }));
vi.mock("./core/startupConfig", () => ({ readStartupConfig: m.fns.readStartupConfig }));
vi.mock("./main/autostart", () => ({
  isAutostartLaunch: m.fns.isAutostartLaunch,
  runAutostartFlow: m.fns.runAutostartFlow,
}));
vi.mock("./main/contentSources", () => ({ registerContentSources: m.fns.registerContentSources }));
vi.mock("./main/galleryIpc", () => ({ registerGalleryIpc: m.fns.registerGalleryIpc }));
vi.mock("./main/electronSourceEnvironment", () => ({
  electronSourceEnvironment: m.fns.electronSourceEnvironment,
}));
vi.mock("./main/logging", () => ({ setupLogging: m.fns.setupLogging }));
vi.mock("./main/externalLinks", () => ({ registerExternalLinksIpc: m.fns.registerExternalLinksIpc }));
vi.mock("./main/report", () => ({ registerReportIpc: m.fns.registerReportIpc }));
vi.mock("./main/systemColors", () => ({ registerSystemColors: m.fns.registerSystemColors }));
vi.mock("./core/security", async (importOriginal) => ({
  ...(await importOriginal<typeof Security>()),
  isTrustedRendererFrame: m.fns.isTrustedRendererFrame,
}));
vi.mock("./main/rendererAuth", () => ({ isMainRenderer: m.fns.isMainRendererFor }));
vi.mock("./core/removedSources", () => ({ deleteRemovedSourceFiles: vi.fn(() => Promise.resolve()) }));
vi.mock("./main/appInfo", () => ({ RENDERER_URL: "glimmer://app/renderer/index.html" }));
vi.mock("./main/appProtocol", () => ({
  registerAppScheme: m.fns.registerAppScheme,
  serveAppPages: m.fns.serveAppPages,
}));
vi.mock("./main/settingsMove", () => ({ moveSettings: m.fns.moveSettings }));
vi.mock("./main/sessionPolicy", () => ({
  refuseClientCertificates: m.fns.refuseClientCertificates,
  applyMainSessionPolicy: m.fns.applyMainSessionPolicy,
  applyWebsiteSessionPolicy: m.fns.applyWebsiteSessionPolicy,
}));
vi.mock("./main/systemEvents", () => ({
  registerDisplayChangeKick: m.fns.registerDisplayChangeKick,
  registerPowerEvents: m.fns.registerPowerEvents,
}));
vi.mock("./main/trayController", () => ({
  TrayController: class {
    setup = m.tray.setup;
    refresh = m.tray.refresh;
    showUpdate = m.tray.showUpdate;
    constructor(...args: unknown[]) {
      m.state.trayArgs = args;
    }
  },
}));
vi.mock("./main/websiteView", () => ({
  registerWebsiteIpc: m.fns.registerWebsiteIpc,
  WebsiteViewHost: class {
    invalidate = m.website.invalidate;
    constructor(options: unknown) {
      m.website.args = options;
    }
  },
}));
vi.mock("./main/windowFit", () => ({ registerWindowFit: m.fns.registerWindowFit }));
vi.mock("./main/viewLayout", () => ({ registerViewLayoutIpc: m.fns.registerViewLayoutIpc }));
vi.mock("./main/windowController", () => ({
  WindowController: class {
    create = m.windows.create;
    moveToTray = m.windows.moveToTray;
    show = m.windows.show;
    send = m.windows.send;
    markQuitting = m.windows.markQuitting;
    constructor(options: Record<string, (...args: never[]) => unknown>) {
      m.state.windowOptions = options;
    }
    get window() {
      return m.state.window;
    }
  },
}));
vi.mock("./shared/diagnostics/logger", () => ({
  Logger: class {
    error = m.logger.error;
    warn = m.logger.warn;
    notice = m.logger.notice;
    info = m.logger.info;
  },
}));

const originalPlatform = Object.getOwnPropertyDescriptor(process, "platform")!;
let processHandlers: Array<[string, (...args: unknown[]) => void]>;

/**
 * Load the entry point fresh and let the start-up promise settle.
 */
async function boot(): Promise<void> {
  vi.resetModules();
  await import("./main");
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  m.appHandlers.clear();
  Object.assign(m.state, {
    lock: true,
    whenReady: Promise.resolve(),
    window: null,
    windowOptions: null,
    trayArgs: null,
    autostart: false,
    senderIsMain: true,
    frameTrusted: true,
    softwareRendering: false,
    packaged: true,
    startupProblem: null,
    portableDir: null,
    portableExe: null,
    complete: true,
    store: null,
  });
  processHandlers = [];
  vi.spyOn(process, "on").mockImplementation(((event: string, handler: (...args: unknown[]) => void) => {
    processHandlers.push([event, handler]);
    return process;
  }) as never);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  Object.defineProperty(process, "platform", originalPlatform);
});

/**
 * When a mock was first called, relative to the others.
 * @param fn the mock
 * @returns its first call's position in the global call order
 */
function order(fn: { mock: { invocationCallOrder: number[] } }): number {
  return fn.mock.invocationCallOrder[0]!;
}

describe("single instance", () => {
  it("quits right away when another instance holds the lock", async () => {
    m.state.lock = false;
    await boot();
    expect(m.app.quit).toHaveBeenCalledTimes(1);
    expect(m.app.whenReady).not.toHaveBeenCalled();
    expect(m.fns.setupLogging).not.toHaveBeenCalled();
  });

  it("shows the existing window when a second instance is launched", async () => {
    await boot();
    m.appHandlers.get("second-instance")!();
    expect(m.windows.show).toHaveBeenCalledTimes(1);
  });

  it("has nothing to show before the app started", async () => {
    m.state.whenReady = new Promise(() => undefined);
    await boot();
    expect(() => m.appHandlers.get("second-instance")!()).not.toThrow();
    expect(m.windows.show).not.toHaveBeenCalled();
  });
});

describe("before the app is ready", () => {
  // The portable build moves the data folders (D58): every later path request must already see the new ones.
  it("moves the data folders of a portable run before any path is asked for", async () => {
    await boot();
    expect(m.fns.usePortableData).toHaveBeenCalledWith(m.app);
    expect(order(m.fns.usePortableData)).toBeLessThan(order(m.app.getPath));
    expect(order(m.fns.usePortableData)).toBeLessThan(order(m.app.whenReady));
  });

  it("registers the scheme of its pages before the app is ready", async () => {
    await boot();
    expect(m.fns.registerAppScheme).toHaveBeenCalledTimes(1);
    expect(order(m.fns.registerAppScheme)).toBeLessThan(order(m.app.whenReady));
  });

  it("turns the Chromium disk caches off", async () => {
    await boot();
    const switches = m.app.commandLine.appendSwitch.mock.calls;
    expect(switches).toContainEqual(["disk-cache-size", "0"]);
    expect(switches).toContainEqual(["disable-gpu-shader-disk-cache"]);
  });

  // Regression guard: without these a covered or unfocused window stops
  // rendering and a screen switched from the tray stays black (D33).
  it("keeps a covered or unfocused window rendering", async () => {
    await boot();
    const switches = m.app.commandLine.appendSwitch.mock.calls;
    expect(switches).toContainEqual(["disable-features", "CalculateNativeWinOcclusion"]);
    expect(switches).toContainEqual(["disable-backgrounding-occluded-windows"]);
    expect(switches).toContainEqual(["disable-renderer-backgrounding"]);
  });

  it("starts with hardware acceleration unless the start-up file asks for software rendering", async () => {
    await boot();
    expect(m.fns.readStartupConfig).toHaveBeenCalledWith(
      expect.stringContaining("startup.json"),
      undefined,
      expect.any(Function),
    );
    expect(m.app.disableHardwareAcceleration).not.toHaveBeenCalled();
  });

  it("clears the files of removed sources out of the user data folder", async () => {
    await boot();
    const { deleteRemovedSourceFiles } = await import("./core/removedSources");
    expect(vi.mocked(deleteRemovedSourceFiles).mock.calls.at(-1)?.[0]).toBe("/userData");
  });

  it("looks for the start-up file in the user data folder", async () => {
    await boot();
    expect(m.app.getPath).toHaveBeenCalledWith("userData");
    expect(m.fns.readStartupConfig).toHaveBeenCalledWith(
      expect.stringContaining("userData"),
      undefined,
      expect.any(Function),
    );
  });

  it("turns hardware acceleration off before the app is ready when the start-up file asks for it", async () => {
    m.state.softwareRendering = true;
    await boot();
    expect(m.app.disableHardwareAcceleration).toHaveBeenCalledTimes(1);
    expect(order(m.app.disableHardwareAcceleration)).toBeLessThan(order(m.app.whenReady));
  });

  it("logs a promise rejection nobody awaited, with its stack but without file paths", async () => {
    await boot();
    const handler = processHandlers.find(([event]) => event === "unhandledRejection")![1];
    const error = new Error("boom");
    error.stack =
      "Error: boom\n    at run (C:\\Users\\someone\\Glimmer\\resources\\app.asar\\dist\\main.js:1:2)";
    handler(error);
    handler("plain");
    expect(m.logger.error).toHaveBeenCalledTimes(2);
    expect(String(m.logger.error.mock.calls[0]![0])).toContain("boom");
    expect(String(m.logger.error.mock.calls[0]![0])).not.toContain("someone");
    expect(String(m.logger.error.mock.calls[1]![0])).toContain("plain");
  });

  it("logs an uncaught exception and keeps running, without the file paths of its stack", async () => {
    await boot();
    const handler = processHandlers.find(([event]) => event === "uncaughtException")![1];
    const error = new Error("boom");
    error.stack =
      "Error: boom\n    at run (C:\\Users\\someone\\Glimmer\\resources\\app.asar\\dist\\main.js:1:2)";
    handler(error);
    const message = String(m.logger.error.mock.calls[0]![0]);
    expect(message).toContain("boom");
    expect(message).not.toContain("someone");
    const withoutStack = new Error("only message");
    delete withoutStack.stack;
    handler(withoutStack);
    expect(String(m.logger.error.mock.calls[1]![0])).toContain("only message");
  });

  it("logs an error without a stack by its message", async () => {
    await boot();
    const handler = processHandlers.find(([event]) => event === "unhandledRejection")![1];
    const error = new Error("only message");
    delete error.stack;
    handler(error);
    expect(String(m.logger.error.mock.calls[0]![0])).toContain("only message");
  });
});

describe("start", () => {
  it("opens the window once its pages are served and the old settings are taken over", async () => {
    const held: { release?: () => void } = {};
    m.fns.moveSettings.mockReturnValueOnce(new Promise<void>((resolve) => (held.release = resolve)));
    await boot();
    expect(order(m.fns.serveAppPages)).toBeLessThan(order(m.fns.moveSettings));
    expect(m.windows.create).not.toHaveBeenCalled();
    // A second start meanwhile must not open a window of its own.
    m.appHandlers.get("second-instance")!();
    expect(m.windows.show).not.toHaveBeenCalled();
    const { startupFile, flush } = m.fns.moveSettings.mock.calls[0]![0] as {
      startupFile: string;
      flush: () => void;
    };
    expect(startupFile).toContain("startup.json");
    flush();
    expect(m.fns.flushStorageData).toHaveBeenCalledTimes(1);
    expect(m.fns.loadSettings).not.toHaveBeenCalled();
    held.release?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(m.windows.create).toHaveBeenCalledTimes(1);
  });

  it("gives one store of the settings to the window and the sources, before either exists", async () => {
    await boot();
    const { store } = m.state;
    const files = { settingsFile: "/userData/settings.json" };
    expect(m.fns.loadSettings).toHaveBeenCalledWith(expect.objectContaining({ files }));
    expect(store!.options).toMatchObject({ initial: { settings: {} }, files });
    expect(m.fns.registerSettingsIpc).toHaveBeenCalledWith(expect.objectContaining({ store }));
    expect(m.fns.electronSourceEnvironment.mock.calls[0]![1]).toBe(store);
    // The hidden window of the move already loads pages of the app.
    expect(order(m.fns.applyMainSessionPolicy)).toBeLessThan(order(m.fns.moveSettings));
    expect(order(m.fns.registerSettingsIpc)).toBeLessThan(order(m.windows.create));
  });

  it("wires every module once the app is ready", async () => {
    await boot();
    expect(m.fns.setupLogging).toHaveBeenCalledTimes(1);
    expect(m.fns.registerWebsiteIpc).toHaveBeenCalledTimes(1);
    expect(m.fns.registerViewLayoutIpc).toHaveBeenCalledTimes(1);
    expect(m.fns.registerGalleryIpc).toHaveBeenCalledTimes(1);
    expect(m.fns.registerExternalLinksIpc).toHaveBeenCalledWith(m.fns.setupLogging.mock.calls[0]![1]);
    expect(m.fns.registerReportIpc).toHaveBeenCalledWith(
      m.fns.setupLogging.mock.calls[0]![1],
      expect.anything(),
    );
    expect(m.fns.registerSystemColors).toHaveBeenCalledTimes(1);
    expect(m.fns.registerContentSources).toHaveBeenCalledTimes(1);
    expect(m.fns.applyMainSessionPolicy).toHaveBeenCalledTimes(1);
    expect(m.fns.applyWebsiteSessionPolicy).toHaveBeenCalledTimes(1);
    expect(m.fns.refuseClientCertificates).toHaveBeenCalledTimes(1);
    expect(m.windows.create).toHaveBeenCalledTimes(1);
    expect(m.fns.registerWindowFit).toHaveBeenCalledTimes(1);
    expect(m.tray.setup).toHaveBeenCalledTimes(1);
    expect(m.fns.registerPowerEvents).toHaveBeenCalledTimes(1);
    expect(m.fns.registerDisplayChangeKick).toHaveBeenCalledTimes(1);
  });

  it("tells the rendering choice which mode this run uses and restarts without the hidden-start flag", async () => {
    m.state.softwareRendering = true;
    const argv = process.argv;
    process.argv = ["electron", "app", "--start-minimized", "--other"];
    try {
      await boot();
      const options = m.fns.registerRenderingIpc.mock.calls[0]![0] as {
        running: boolean;
        file: string;
        restart: () => void;
      };
      expect(options.running).toBe(true);
      expect(options.file).toContain("startup.json");
      options.restart();
      expect(m.windows.markQuitting).toHaveBeenCalledTimes(1);
      expect(m.app.relaunch).toHaveBeenCalledWith({ args: ["app", "--other"] });
      expect(m.app.quit).toHaveBeenCalledTimes(1);
    } finally {
      process.argv = argv;
    }
  });

  it("creates the window before the tray and the IPC before the window", async () => {
    await boot();
    expect(order(m.fns.setupLogging)).toBeLessThan(order(m.windows.create));
    expect(order(m.fns.registerContentSources)).toBeLessThan(order(m.windows.create));
    expect(order(m.fns.registerWindowFit)).toBeLessThan(order(m.windows.create));
    expect(order(m.windows.create)).toBeLessThan(order(m.tray.setup));
  });

  it("starts the language choice from the start-up file and the system languages", async () => {
    await boot();
    const service = m.languageService.args as { file: string; systemLanguages: () => string[] };
    expect(service.file).toContain("startup.json");
    expect(service.systemLanguages()).toEqual(["de-DE"]);
    expect(order(m.fns.registerLanguageIpc)).toBeLessThan(order(m.windows.create));
  });

  it("rebuilds the tray menu and reloads the window when the language changed", async () => {
    const reload = vi.fn();
    m.state.window = { webContents: { id: 1, reload } };
    await boot();
    const options = m.fns.registerLanguageIpc.mock.calls[0]![0] as { onChanged: () => void };
    options.onChanged();
    expect(m.tray.refresh).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("has no window to reload when the language changes before one exists", async () => {
    await boot();
    const options = m.fns.registerLanguageIpc.mock.calls[0]![0] as { onChanged: () => void };
    expect(() => options.onChanged()).not.toThrow();
    expect(m.tray.refresh).toHaveBeenCalledTimes(1);
  });

  it("hands every module the same sender check", async () => {
    await boot();
    const check = m.fns.setupLogging.mock.calls[0]![1];
    expect(m.fns.registerWebsiteIpc.mock.calls[0]![1]).toBe(check);
    expect(m.fns.registerViewLayoutIpc.mock.calls[0]![0]).toBe(check);
    expect(m.fns.registerLanguageIpc.mock.calls[0]![0]).toMatchObject({ isMainRenderer: check });
    expect(m.fns.registerGalleryIpc.mock.calls[0]![0]).toBe(check);
    expect(m.fns.registerContentSources.mock.calls[0]![0]).toMatchObject({ isMainRenderer: check });
    expect(m.fns.registerSystemColors.mock.calls[0]![0]).toMatchObject({ isMainRenderer: check });
    expect(m.fns.registerSettingsIpc.mock.calls[0]![0]).toMatchObject({ isMainRenderer: check });
    expect(m.state.trayArgs![1]).toBe(check);
  });

  it("relays the Windows colour messages to the window of the renderer", async () => {
    await boot();
    const options = m.fns.registerSystemColors.mock.calls[0]![0] as {
      send: (channel: string, ...args: unknown[]) => void;
      log: unknown;
    };
    options.send("system:accentColor", "0078D4FF");
    expect(m.windows.send).toHaveBeenCalledWith("system:accentColor", "0078D4FF");
    expect(options.log).toBeDefined();
  });

  it("trusts a sender only when it is the main window's page and the trusted frame", async () => {
    await boot();
    const check = m.fns.setupLogging.mock.calls[0]![1] as (event: unknown) => boolean;
    const event = { sender: { id: 1 }, senderFrame: { url: "x" } };
    expect(check(event)).toBe(true);
    expect(m.fns.isTrustedRendererFrame).toHaveBeenCalledWith(
      event.senderFrame,
      "glimmer://app/renderer/index.html",
    );
    m.state.frameTrusted = false;
    expect(check(event)).toBe(false);
    m.state.frameTrusted = true;
    m.state.senderIsMain = false;
    expect(check(event)).toBe(false);
  });

  it("builds one source environment and hands it to the gallery and every content source", async () => {
    await boot();
    expect(m.fns.electronSourceEnvironment).toHaveBeenCalledTimes(1);
    const env = m.fns.electronSourceEnvironment.mock.results[0]!.value;
    expect(m.fns.registerGalleryIpc.mock.calls[0]![1]).toBe(env);
    expect(m.fns.registerContentSources.mock.calls[0]![0]).toMatchObject({ env });
  });

  it("gives the modules the current main window", async () => {
    await boot();
    m.state.window = { webContents: { id: 7 } };
    const getWindow = m.fns.electronSourceEnvironment.mock.calls[0]![0];
    expect(getWindow()).toBe(m.state.window);
    expect((m.website.args as { getMainWindow: () => unknown }).getMainWindow()).toBe(m.state.window);
    const sourceOptions = m.fns.registerContentSources.mock.calls[0]![0] as { getMainWindow: () => unknown };
    expect(sourceOptions.getMainWindow()).toBe(m.state.window);
    const fitOptions = m.fns.registerWindowFit.mock.calls[0]![0] as { getWindow: () => unknown };
    expect(fitOptions.getWindow()).toBe(m.state.window);
  });

  it("scopes the serial permission to the main window's web contents", async () => {
    await boot();
    const contentsOf = m.fns.applyMainSessionPolicy.mock.calls[0]![0] as () => unknown;
    expect(contentsOf()).toBeNull();
    m.state.window = { webContents: { id: 7 } };
    expect(contentsOf()).toBe(m.state.window.webContents);
  });

  it("gives the main window only the start-up gate and the logger: nothing renders inside it (D53, D54)", async () => {
    await boot();
    expect(Object.keys(m.state.windowOptions!).toSorted()).toEqual(["gate", "log"]);
  });

  it("refreshes the sources on resume and wakes all views after a display change", async () => {
    await boot();
    const events = m.fns.registerPowerEvents.mock.calls[0]![0] as {
      onResume: () => void;
      invalidateViews: () => void;
      getMainWindow: () => unknown;
      log: unknown;
    };
    expect(m.fns.registerDisplayChangeKick.mock.calls[0]![0]).toBe(events);
    events.onResume();
    expect(m.sources.refreshSoon).toHaveBeenCalledTimes(1);
    events.invalidateViews();
    expect(m.website.invalidate).toHaveBeenCalledTimes(1);
    expect(m.sources.invalidate).toHaveBeenCalledTimes(1);
    m.state.window = { webContents: { id: 1 } };
    expect(events.getMainWindow()).toBe(m.state.window);
  });

  it("sets logging up before anything that can fail and watches the helper processes", async () => {
    await boot();
    for (const later of [m.fns.registerLanguageIpc, m.fns.registerContentSources, m.windows.create]) {
      expect(order(m.fns.setupLogging)).toBeLessThan(order(later));
    }
    expect(m.fns.registerProcessHealth).toHaveBeenCalledWith(m.app, expect.anything());
  });

  it.each([
    ["whenReady", () => (m.state.whenReady = Promise.reject(new Error("no gpu")))],
    [
      "a module",
      () =>
        m.tray.setup.mockImplementationOnce(() => {
          throw new Error("no gpu");
        }),
    ],
  ])("logs a failure of %s, tells the user where the log is and exits", async (_name, fail) => {
    fail();
    await boot();
    expect(m.logger.error).toHaveBeenCalledTimes(1);
    expect(m.logger.error).toHaveBeenCalledWith(expect.stringContaining("no gpu"));
    expect(m.dialog.showErrorBox).toHaveBeenCalledWith(
      expect.stringMatching(/\S/),
      expect.stringContaining("/logs"),
    );
    expect(m.app.exit).toHaveBeenCalledWith(1);
    expect(order(m.dialog.showErrorBox)).toBeLessThan(order(m.app.exit));
  });

  it("writes the log file before the error box stops the process", async () => {
    const held: { release?: () => void } = {};
    m.flushLog.mockReturnValueOnce(new Promise<void>((done) => (held.release = done)));
    m.tray.setup.mockImplementationOnce(() => {
      throw new Error("no icon");
    });
    await boot();
    expect(m.dialog.showErrorBox).not.toHaveBeenCalled();
    held.release?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(m.dialog.showErrorBox).toHaveBeenCalledTimes(1);
  });
});

/**
 * Start the app and read its line.
 * @returns the line
 */
async function startLine(): Promise<string> {
  m.logger.notice.mockClear();
  await boot();
  expect(m.logger.notice).toHaveBeenCalledTimes(1);
  return String(m.logger.notice.mock.calls[0]![0]);
}

describe("the line every start leaves in the log", () => {
  it("names the version and the system", async () => {
    const line = await startLine();
    for (const part of ["1.2.3", process.platform, process.arch]) expect(line).toContain(part);
  });

  it("differs between the builds and the ways of rendering", async () => {
    const lines = [await startLine()];
    m.state.softwareRendering = true;
    lines.push(await startLine());
    m.state.packaged = false;
    lines.push(await startLine());
    m.state.portableExe = "D:\\Glimmer.exe";
    lines.push(await startLine());
    m.state.portableDir = "D:\\GlimmerData";
    lines.push(await startLine());
    expect(new Set(lines).size).toBe(5);
    expect(lines.join()).not.toContain("D:");
  });

  it("is followed by a warning when the start-up choices could not be read", async () => {
    await boot();
    expect(m.logger.warn).not.toHaveBeenCalled();
    m.state.startupProblem = "EBUSY";
    await boot();
    expect(m.logger.warn).toHaveBeenCalledWith(expect.stringContaining("EBUSY"));
  });
});

describe("the update check", () => {
  it("runs by itself in a packaged build, with the tray and the window ready", async () => {
    await boot();
    expect(m.updates.args).toMatchObject({ currentVersion: "1.2.3", fetchFn: "fetch" });
    expect((m.updates.args as { file: string }).file).toContain("startup.json");
    expect(m.updates.start).toHaveBeenCalledTimes(1);
    expect(order(m.tray.setup)).toBeLessThan(order(m.updates.start));
    expect(m.fns.registerUpdateIpc.mock.calls[0]![0]).toMatchObject({
      isMainRenderer: m.fns.setupLogging.mock.calls[0]![1],
    });
    expect(order(m.fns.registerUpdateIpc)).toBeLessThan(order(m.windows.create));
  });

  it("only checks on request in a development build", async () => {
    m.state.packaged = false;
    await boot();
    expect(m.updates.start).not.toHaveBeenCalled();
    expect(m.fns.registerUpdateIpc).toHaveBeenCalledTimes(1);
  });

  it("offers a found version in the tray menu and in the window", async () => {
    await boot();
    (m.updates.args as { onAvailable: (version: string) => void }).onAvailable("2.0.0");
    expect(m.windows.send).toHaveBeenCalledWith("update:available");
    expect(m.tray.showUpdate).toHaveBeenCalledWith("2.0.0", expect.any(Function));
    expect(m.shell.openExternal).not.toHaveBeenCalled();
    (m.tray.showUpdate.mock.calls[0]![1] as () => void)();
    expect(m.shell.openExternal).toHaveBeenCalledWith(expect.stringMatching(/^https:.*\/v2\.0\.0$/));
  });

  it("opens the page the channel asks for in the browser", async () => {
    await boot();
    const options = m.fns.registerUpdateIpc.mock.calls[0]![0] as {
      openExternal: (url: string) => Promise<void>;
    };
    await options.openExternal("https://example.com/");
    expect(m.shell.openExternal).toHaveBeenCalledWith("https://example.com/");
  });
});

describe("autostart", () => {
  it("keeps a manual start visible", async () => {
    await boot();
    expect(m.fns.runAutostartFlow).not.toHaveBeenCalled();
  });

  it("runs the hidden-start flow for a launch at login", async () => {
    m.state.autostart = true;
    await boot();
    const options = m.fns.runAutostartFlow.mock.calls[0]![0] as {
      gate: unknown;
      isMainRenderer: unknown;
      hideWindow: () => void;
      showWindow: () => void;
    };
    expect(options.isMainRenderer).toBe(m.fns.setupLogging.mock.calls[0]![1]);
    expect(options.gate).toBe(m.state.windowOptions!["gate"]);
    options.hideWindow();
    options.showWindow();
    expect(m.windows.moveToTray).toHaveBeenCalledTimes(1);
    expect(m.windows.show).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])(
    "tells the hidden start whether the app was set up before (%s)",
    async (complete) => {
      Object.assign(m.state, { autostart: true, complete });
      await boot();
      expect(m.fns.runAutostartFlow.mock.calls[0]![0]).toMatchObject({ settingsComplete: complete });
    },
  );
});

describe("window-all-closed", () => {
  it.each([
    ["darwin", 1],
    ["win32", 0],
    ["linux", 0],
  ])("on %s quits %i times", async (platform, quits) => {
    await boot();
    Object.defineProperty(process, "platform", { value: platform });
    m.appHandlers.get("window-all-closed")!();
    expect(m.app.quit).toHaveBeenCalledTimes(quits);
  });
});

describe("before-quit", () => {
  it("lets the sources clean up first, then quits once", async () => {
    await boot();
    const handler = m.appHandlers.get("before-quit") as (event: { preventDefault: () => void }) => void;
    const first = { preventDefault: vi.fn() };
    handler(first);
    expect(first.preventDefault).toHaveBeenCalledTimes(1);
    expect(m.sources.stopAll).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(m.app.quit).toHaveBeenCalledTimes(1);
    expect(m.logger.warn).not.toHaveBeenCalled();
    // The second round (started by that quit) goes through.
    const second = { preventDefault: vi.fn() };
    handler(second);
    expect(second.preventDefault).not.toHaveBeenCalled();
    expect(m.sources.stopAll).toHaveBeenCalledTimes(1);
  });

  it("waits for the display to be turned off", async () => {
    const held: { release?: () => void } = {};
    const promise = new Promise<void>((done) => (held.release = done));
    m.fns.turnDisplayOff.mockReturnValueOnce(promise);
    await boot();
    const handler = m.appHandlers.get("before-quit") as (event: { preventDefault: () => void }) => void;
    handler({ preventDefault: vi.fn() });
    await vi.advanceTimersByTimeAsync(0);
    expect(m.app.quit).not.toHaveBeenCalled();
    held.release?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(m.app.quit).toHaveBeenCalledTimes(1);
  });

  it("waits for the settings the window sends last", async () => {
    const display: { release?: () => void } = {};
    const written: { release?: () => void } = {};
    m.fns.turnDisplayOff.mockReturnValueOnce(new Promise<void>((done) => (display.release = done)));
    m.fns.settingsIdle.mockReturnValueOnce(new Promise<void>((done) => (written.release = done)));
    await boot();
    const handler = m.appHandlers.get("before-quit") as (event: { preventDefault: () => void }) => void;
    handler({ preventDefault: vi.fn() });
    await vi.advanceTimersByTimeAsync(0);
    expect(m.fns.settingsIdle).not.toHaveBeenCalled();
    display.release?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(m.fns.settingsIdle).toHaveBeenCalledTimes(1);
    expect(m.app.quit).not.toHaveBeenCalled();
    written.release?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(m.app.quit).toHaveBeenCalledTimes(1);
  });

  it("gives the release of the display the window", async () => {
    await boot();
    const options = m.fns.registerQuitDisplay.mock.calls[0]![0] as {
      hasWindow: () => boolean;
      send: (channel: string) => void;
    };
    m.state.window = null;
    expect(options.hasWindow()).toBe(false);
    m.state.window = { webContents: { id: 1 } };
    expect(options.hasWindow()).toBe(true);
    options.send("system:quit");
    expect(m.windows.send).toHaveBeenCalledWith("system:quit");
  });

  it.each([
    ["the clean-up of a source", m.sources.stopAll],
    ["the display", m.fns.turnDisplayOff],
    ["writing the settings", m.fns.settingsIdle],
  ])("quits after 8 s even when %s hangs", async (_name, step) => {
    step.mockReturnValueOnce(new Promise<void>(() => undefined));
    await boot();
    const handler = m.appHandlers.get("before-quit") as (event: { preventDefault: () => void }) => void;
    handler({ preventDefault: vi.fn() });
    await vi.advanceTimersByTimeAsync(7999);
    expect(m.app.quit).not.toHaveBeenCalled();
    expect(m.logger.warn).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(m.logger.warn).toHaveBeenCalledTimes(1);
    expect(m.logger.warn.mock.calls[0]![0]).toMatch(/\b8 s\b/);
    expect(m.flushLog).toHaveBeenCalledTimes(1);
    expect(m.app.quit).toHaveBeenCalledTimes(1);
  });

  it("logs which part of the clean-up hangs", async () => {
    const warned: unknown[] = [];
    for (const steps of [
      [m.sources.stopAll],
      [m.fns.turnDisplayOff],
      [m.sources.stopAll, m.fns.turnDisplayOff],
      [m.fns.settingsIdle],
    ]) {
      for (const step of steps) step.mockReturnValueOnce(new Promise<void>(() => undefined));
      m.logger.warn.mockClear();
      await boot();
      const handler = m.appHandlers.get("before-quit") as (event: { preventDefault: () => void }) => void;
      handler({ preventDefault: vi.fn() });
      await vi.advanceTimersByTimeAsync(8000);
      warned.push(m.logger.warn.mock.calls[0]?.[0]);
    }
    expect(new Set(warned).size).toBe(4);
  });
});

describe("the first line of the log", () => {
  it("tells the kinds of the app and of the rendering apart", async () => {
    const lines: unknown[] = [];
    const kinds = [
      {},
      { packaged: false },
      { portableExe: "/x/Glimmer.exe", portableDir: "/x/data" },
      { portableExe: "/x/Glimmer.exe" },
      { softwareRendering: true },
    ];
    const usual = { packaged: true, portableExe: null, portableDir: null, softwareRendering: false };
    for (const kind of kinds) {
      Object.assign(m.state, usual, kind);
      m.logger.notice.mockClear();
      await boot();
      lines.push(m.logger.notice.mock.calls[0]?.[0]);
    }
    expect(lines.every((line) => String(line).includes("1.2.3"))).toBe(true);
    expect(new Set(lines).size).toBe(kinds.length);
  });
});
