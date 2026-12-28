import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const order: string[] = [];
  const tracked = (name: string, impl: () => unknown = () => undefined) =>
    vi.fn(() => {
      order.push(name);
      return impl();
    });
  const clickListeners: (() => void)[] = [];
  const clickTypes: string[] = [];
  const bridges: { appInfo: unknown; systemBridge: unknown } = { appInfo: null, systemBridge: null };
  return {
    order,
    clickListeners,
    clickTypes,
    bridges,
    state: {
      lcd: null as unknown,
      serialPort: null as unknown,
      settingsApplied: false,
      simulatedDisplaysEnabled: false,
      screenMode: "clock",
    },
    sceneState: { canvas: null as unknown },
    connection: { isConnecting: false, shouldReconnect: false, fellAsleep: vi.fn(), wokeUp: vi.fn() },
    logger: { debug: vi.fn(), info: vi.fn(), notice: vi.fn(), warn: vi.fn(), error: vi.fn() },
    btnConnect: {
      disabled: false,
      addEventListener: (type: string, listener: () => void) => {
        clickTypes.push(type);
        return clickListeners.push(listener);
      },
    },
    telemetryLink: { textContent: "" },
    appVersionLabel: { textContent: "" },
    startup: { reportReady: vi.fn() },
    settingsSaved: vi.fn(() => Promise.resolve()),
    connect: tracked("connect", () => Promise.resolve()),
    disconnect: tracked("disconnect", () => Promise.resolve()),
    refreshPorts: tracked("refreshPorts"),
    startPortPolling: tracked("startPortPolling"),
    wireAboutDialog: tracked("wireAboutDialog"),
    wireReportButton: tracked("wireReportButton"),
    wireLanguageSelect: tracked("wireLanguageSelect"),
    wireDisplayControls: tracked("wireDisplayControls"),
    wireGalleryControls: tracked("wireGalleryControls"),
    redrawPreview: tracked("redrawPreview"),
    wirePreviewControls: tracked("wirePreviewControls"),
    wireScreenModeControls: tracked("wireScreenModeControls"),
    selectScreenMode: vi.fn(() => Promise.resolve()),
    screenModeSelect: { value: "clock" },
    wireSettingsDialog: tracked("wireSettingsDialog"),
    wireRenderingMode: tracked("wireRenderingMode"),
    wireUpdateCheck: tracked("wireUpdateCheck"),
    showLhmCards: tracked("showLhmCards"),
    wireInfoHints: tracked("wireInfoHints"),
    wireTransferChart: tracked("wireTransferChart"),
    showSwitcherSettings: tracked("showSwitcherSettings"),
    showMediaplayerPriority: tracked("showMediaplayerPriority"),
    wireSwitcherSettings: tracked("wireSwitcherSettings"),
    restartSourceSwitcher: tracked("restartSourceSwitcher"),
    startAnimation: tracked("startAnimation"),
    drawClock: tracked("drawClock"),
    ensureScene: tracked("ensureScene"),
    renderDiff: tracked("renderDiff"),
    resetScene: tracked("resetScene"),
    wireWindowAccent: tracked("wireWindowAccent"),
    autoLoadClock: tracked("autoLoadClock"),
    refreshOpenrouterStatus: tracked("refreshOpenrouterStatus"),
    refreshUnraidStatus: tracked("refreshUnraidStatus"),
    refreshLhmStatus: tracked("refreshLhmStatus"),
    refreshSteamStatus: tracked("refreshSteamStatus"),
    refreshDiscordStatus: tracked("refreshDiscordStatus"),
    refreshPiholeStatus: tracked("refreshPiholeStatus"),
    refreshAdguardhomeStatus: tracked("refreshAdguardhomeStatus"),
    applySettings: tracked("applySettings", () => Promise.resolve()),
  };
});

vi.mock("./constants", () => ({ BAUDRATE: 115200, RESUME_SETTLE_MS: 5000 }));
vi.mock("./connection", () => ({
  connect: h.connect,
  disconnect: h.disconnect,
  portList: { refresh: h.refreshPorts, startPolling: h.startPortPolling },
}));
vi.mock("./controls/aboutDialog", () => ({ wireAboutDialog: h.wireAboutDialog }));
vi.mock("./language", () => ({ activeLanguage: "en" }));
vi.mock("./controls/languageSelect", () => ({ wireLanguageSelect: h.wireLanguageSelect }));
vi.mock("./controls/reportButton", () => ({ wireReportButton: h.wireReportButton }));
vi.mock("./controls/display", () => ({ wireDisplayControls: h.wireDisplayControls }));
vi.mock("./controls/gallery", () => ({ wireGalleryControls: h.wireGalleryControls }));
vi.mock("./controls/preview", () => ({
  redrawPreview: h.redrawPreview,
  wirePreviewControls: h.wirePreviewControls,
}));
vi.mock("./controls/screenMode", () => ({
  wireScreenModeControls: h.wireScreenModeControls,
}));
vi.mock("./contentSwitch", () => ({ selectScreenMode: h.selectScreenMode }));
vi.mock("./controls/settingsDialog", () => ({ wireSettingsDialog: h.wireSettingsDialog }));
vi.mock("./controls/renderingMode", () => ({ wireRenderingMode: h.wireRenderingMode }));
vi.mock("./controls/updateCheck", () => ({ wireUpdateCheck: h.wireUpdateCheck }));
vi.mock("./controls/infoHints", () => ({ wireInfoHints: h.wireInfoHints }));
vi.mock("./controls/transferChart", () => ({ wireTransferChart: h.wireTransferChart }));
vi.mock("./controls/switcherSettings", () => ({
  showSwitcherSettings: h.showSwitcherSettings,
  wireSwitcherSettings: h.wireSwitcherSettings,
}));
vi.mock("./sourceSwitcher", () => ({ restartSourceSwitcher: h.restartSourceSwitcher }));
vi.mock("./elements", () => ({
  get appInfo() {
    return h.bridges.appInfo;
  },
  get systemBridge() {
    return h.bridges.systemBridge;
  },
  appVersionLabel: h.appVersionLabel,
  btnConnect: h.btnConnect,
  logger: h.logger,
  screenModeSelect: h.screenModeSelect,
  startup: h.startup,
  telemetryLink: h.telemetryLink,
}));
vi.mock("./loop", () => ({ startAnimation: h.startAnimation }));
vi.mock("./hwTest", () => ({
  beginHwTest: "begin",
  endHwTest: "end",
  hwTestInfo: "info",
  listHwTestSteps: "steps",
  runHwTestStep: "run",
}));
vi.mock("./scene", () => ({
  drawClock: h.drawClock,
  ensureScene: h.ensureScene,
  renderDiff: h.renderDiff,
  resetScene: h.resetScene,
}));
vi.mock("./templateSources", () => ({
  TEMPLATE_SOURCES: {
    clock: { autoLoad: h.autoLoadClock },
    steam: { refreshStatus: h.refreshSteamStatus },
    openrouter: { refreshStatus: h.refreshOpenrouterStatus },
    unraid: { refreshStatus: h.refreshUnraidStatus },
    lhm: { refreshStatus: h.refreshLhmStatus, onSettingsShown: h.showLhmCards },
    discord: { refreshStatus: h.refreshDiscordStatus },
    pihole: { refreshStatus: h.refreshPiholeStatus },
    adguardhome: { refreshStatus: h.refreshAdguardhomeStatus },
    mediaplayer: { onSettingsShown: h.showMediaplayerPriority },
  },
}));
vi.mock("./settings", () => ({
  applySettings: h.applySettings,
  settingsSaved: h.settingsSaved,
}));
vi.mock("./state", () => ({ state: h.state }));
vi.mock("./sceneState", () => ({ sceneState: h.sceneState }));
vi.mock("./connectionMachine", () => ({ connection: h.connection }));
vi.mock("./windowAccent", () => ({ wireWindowAccent: h.wireWindowAccent }));

interface FakeWindow {
  readonly listeners: Map<string, (event: unknown) => void>;
  addEventListener(type: string, listener: (event: unknown) => void): void;
  __turing?: Record<string, unknown>;
}

/**
 * Evaluate the entry point against a fresh fake window.
 * @returns the window the entry point wired itself into
 */
async function start(): Promise<FakeWindow> {
  const fakeWindow: FakeWindow = {
    listeners: new Map(),
    addEventListener(type, listener) {
      this.listeners.set(type, listener);
    },
  };
  vi.stubGlobal("window", fakeWindow);
  vi.resetModules();
  await import("./renderer");
  await vi.waitFor(() => expect(h.startup.reportReady).toHaveBeenCalled());
  return fakeWindow;
}

/**
 * Start with an app-info bridge.
 * @param packaged what the main process says about the build
 * @param getVersion what the main process answers to the version question
 * @returns the fake window
 */
async function startWithAppInfo(
  packaged: boolean,
  getVersion: () => Promise<string> = () => Promise.resolve("1.2.3"),
): Promise<FakeWindow> {
  h.bridges.appInfo = { isPackaged: () => Promise.resolve(packaged), getVersion };
  const win = await start();
  await new Promise((resolve) => setTimeout(resolve, 0));
  return win;
}

/** @returns the handlers the entry point registered on the system bridge */
async function startWithSystemBridge() {
  const handlers: { suspend?: () => void; resume?: () => void; quit?: () => void; display?: () => void } = {};
  const displayReleased = vi.fn();
  h.bridges.systemBridge = {
    onSuspend: (callback: () => void) => (handlers.suspend = callback),
    onResume: (callback: () => void) => (handlers.resume = callback),
    onQuit: (callback: () => void) => (handlers.quit = callback),
    displayReleased,
    onDisplayChanged: (callback: () => void) => (handlers.display = callback),
  };
  await start();
  h.order.length = 0;
  vi.clearAllMocks();
  return { ...handlers, displayReleased };
}

beforeEach(() => {
  vi.clearAllMocks();
  h.order.length = 0;
  h.clickListeners.length = 0;
  h.clickTypes.length = 0;
  h.bridges.appInfo = null;
  h.bridges.systemBridge = null;
  h.appVersionLabel.textContent = "";
  h.btnConnect.disabled = false;
  Object.assign(h.state, {
    lcd: null,
    serialPort: null,
    settingsApplied: false,
    simulatedDisplaysEnabled: false,
    screenMode: "clock",
  });
  Object.assign(h.connection, { isConnecting: false, shouldReconnect: false });
});

describe("start-up", () => {
  it("wires every control group and the scene before anything else runs", async () => {
    await start();
    for (const name of [
      "wireScreenModeControls",
      "wireGalleryControls",
      "wireDisplayControls",
      "wirePreviewControls",
      "wireSettingsDialog",
      "wireRenderingMode",
      "wireUpdateCheck",
      "wireLanguageSelect",
      "wireAboutDialog",
      "wireReportButton",
      "wireSwitcherSettings",
      "wireInfoHints",
      "wireTransferChart",
    ]) {
      expect(h.order).toContain(name);
    }
    expect(h.order.indexOf("wireTransferChart")).toBeLessThan(h.order.indexOf("resetScene"));
  });

  it("draws the initial scene and shows the configured baud rate", async () => {
    await start();
    expect(h.order.slice(h.order.indexOf("resetScene"), h.order.indexOf("resetScene") + 4)).toEqual([
      "resetScene",
      "ensureScene",
      "drawClock",
      "startAnimation",
    ]);
    expect(h.telemetryLink.textContent).toContain("115200");
  });

  it("restores the settings before polling for ports", async () => {
    await start();
    const index = (name: string) => h.order.indexOf(name);
    expect(index("applySettings")).toBeLessThan(index("showSwitcherSettings"));
    expect(index("applySettings")).toBeLessThan(index("showLhmCards"));
    expect(index("applySettings")).toBeLessThan(index("showMediaplayerPriority"));
    expect(index("showSwitcherSettings")).toBeLessThan(index("restartSourceSwitcher"));
    expect(index("showMediaplayerPriority")).toBeLessThan(index("restartSourceSwitcher"));
    expect(index("restartSourceSwitcher")).toBeLessThan(index("startPortPolling"));
    expect(index("startPortPolling")).toBeLessThan(index("refreshPorts"));
    expect(h.state.settingsApplied).toBe(true);
  });

  it("starts the Clock card at once when the clock is the mode, before the display connects", async () => {
    await start();
    expect(h.autoLoadClock).toHaveBeenCalledTimes(1);
    expect(h.order.indexOf("applySettings")).toBeLessThan(h.order.indexOf("autoLoadClock"));
    expect(h.order.indexOf("autoLoadClock")).toBeLessThan(h.order.indexOf("startPortPolling"));
  });

  it("leaves every other mode to the display connection", async () => {
    h.state.screenMode = "steam";
    await start();
    expect(h.autoLoadClock).not.toHaveBeenCalled();
  });

  it("refreshes which credentials exist", async () => {
    await start();
    expect(h.refreshSteamStatus).toHaveBeenCalledTimes(1);
    expect(h.refreshOpenrouterStatus).toHaveBeenCalledTimes(1);
    expect(h.refreshUnraidStatus).toHaveBeenCalledTimes(1);
    expect(h.refreshLhmStatus).toHaveBeenCalledTimes(1);
    expect(h.refreshDiscordStatus).toHaveBeenCalledTimes(1);
    expect(h.refreshPiholeStatus).toHaveBeenCalledTimes(1);
    expect(h.refreshAdguardhomeStatus).toHaveBeenCalledTimes(1);
  });

  it("reports that the page is complete once the settings are shown and the ports are known", async () => {
    h.startup.reportReady.mockImplementationOnce(() => void h.order.push("reportReady"));
    await start();
    expect(h.startup.reportReady.mock.calls).toEqual([[]]);
    expect(h.order.indexOf("refreshPorts")).toBeLessThan(h.order.indexOf("reportReady"));
  });
});

describe("error reporting", () => {
  it("logs an unhandled rejection with the stack of an Error", async () => {
    const win = await start();
    const error = new Error("boom");
    win.listeners.get("unhandledrejection")?.({ reason: error });
    expect(h.logger.error).toHaveBeenCalledTimes(1);
    expect(h.logger.error.mock.calls[0]?.[0]).toContain("boom");
  });

  it("logs an unhandled rejection with a stackless Error by its message", async () => {
    const win = await start();
    const error = new Error("no stack");
    delete error.stack;
    win.listeners.get("unhandledrejection")?.({ reason: error });
    expect(h.logger.error.mock.calls[0]?.[0]).toContain("no stack");
  });

  it("logs an unhandled rejection with a plain reason as text", async () => {
    const win = await start();
    win.listeners.get("unhandledrejection")?.({ reason: "plain reason" });
    expect(h.logger.error.mock.calls[0]?.[0]).toContain("plain reason");
  });

  it("logs an unhandled error with its location", async () => {
    const win = await start();
    win.listeners.get("error")?.({ message: "bad", filename: "file.js", lineno: 7, colno: 12 });
    const line = String(h.logger.error.mock.calls[0]?.[0]);
    expect(line).toContain("bad");
    expect(line).toContain("file.js:7:12");
  });

  it("logs an unhandled error with its stack when there is one", async () => {
    const win = await start();
    const error = new Error("bad");
    error.stack = "Error: bad\n    at draw (file:///C:/Users/someone/app/renderer.js:1:99)";
    win.listeners.get("error")?.({ message: "bad", filename: "renderer.js", lineno: 1, colno: 99, error });
    const line = String(h.logger.error.mock.calls[0]?.[0]);
    expect(line).toContain("at draw (renderer.js:1:99)");
    expect(line).not.toContain("someone");
  });

  it("logs no install folder (it holds the Windows user name)", async () => {
    const win = await start();
    const script =
      "file:///C:/Users/someone/AppData/Local/Programs/Glimmer/resources/app.asar/dist/renderer.js";
    win.listeners.get("error")?.({ message: "bad", filename: script, lineno: 7 });
    const error = new Error("boom");
    error.stack = `Error: boom\n    at run (${script}:1:2)`;
    win.listeners.get("unhandledrejection")?.({ reason: error });
    const lines = h.logger.error.mock.calls.map((call) => String(call[0]));
    expect(lines[0]).toContain("renderer.js:7");
    for (const line of lines) expect(line).not.toContain("someone");
    expect(lines[1]).toContain("boom");
  });
});

describe("the connect button", () => {
  it("listens for clicks", async () => {
    await start();
    expect(h.clickTypes).toEqual(["click"]);
  });

  it("is locked while the action runs, so the same action cannot start twice", async () => {
    await start();
    const resolvers: Array<() => void> = [];
    h.disconnect.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    Object.assign(h.state, { lcd: {} });
    h.clickListeners[0]?.();
    expect(h.btnConnect.disabled).toBe(true);
    h.clickListeners[0]?.();
    expect(h.disconnect).toHaveBeenCalledTimes(1);
    resolvers[0]?.();
    await vi.waitFor(() => expect(h.btnConnect.disabled).toBe(false));
  });

  it("stays locked after the action while a connect attempt is in flight", async () => {
    await start();
    h.connection.isConnecting = true;
    h.clickListeners[0]?.();
    await vi.waitFor(() => expect(h.connect).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    expect(h.btnConnect.disabled).toBe(true);
  });

  it("is free again when the action ends without a connect attempt", async () => {
    await start();
    h.clickListeners[0]?.();
    await vi.waitFor(() => expect(h.btnConnect.disabled).toBe(false));
  });

  it("connects through a user gesture when nothing is connected", async () => {
    await start();
    h.clickListeners[0]?.();
    expect(h.connect).toHaveBeenCalledWith({ viaUserGesture: true });
    expect(h.disconnect).not.toHaveBeenCalled();
  });

  it.each([
    ["a display", { lcd: {} }],
    ["an open port", { serialPort: {} }],
  ])("disconnects when there is %s", async (_name, change) => {
    await start();
    Object.assign(h.state, change);
    h.clickListeners[0]?.();
    expect(h.disconnect).toHaveBeenCalledWith();
    expect(h.connect).not.toHaveBeenCalled();
  });
});

describe("the diagnostics hook", () => {
  it("is exposed in an unpackaged build", async () => {
    const win = await startWithAppInfo(false);
    expect(win.__turing).toBeDefined();
    expect(win.__turing?.["connect"]).toBe(h.connect);
    expect(win.__turing?.["hwTest"]).toEqual({
      info: "info",
      steps: "steps",
      begin: "begin",
      run: "run",
      end: "end",
    });
  });

  it("switches to the hidden test pattern for the hardware test", async () => {
    const win = await startWithAppInfo(false);
    const turing = win.__turing as { showTestPattern(): Promise<void> };
    await turing.showTestPattern();
    expect(h.screenModeSelect.value).toBe("test");
    expect(h.selectScreenMode).toHaveBeenCalledTimes(1);
  });

  it("reads the live state through its getters", async () => {
    const win = await startWithAppInfo(false);
    const turing = win.__turing as { getLcd(): unknown; getScene(): unknown; getConnected(): boolean };
    expect(turing.getConnected()).toBe(false);
    expect(turing.getLcd()).toBeNull();
    h.state.lcd = { fake: true };
    h.sceneState.canvas = { scene: true };
    expect(turing.getConnected()).toBe(true);
    expect(turing.getLcd()).toEqual({ fake: true });
    expect(turing.getScene()).toEqual({ scene: true });
  });

  it("refreshes the port list for the test scripts", async () => {
    const win = await startWithAppInfo(false);
    h.refreshPorts.mockClear();
    await (win.__turing as { refreshPorts(): Promise<void> }).refreshPorts();
    expect(h.refreshPorts).toHaveBeenCalledTimes(1);
  });

  it("is not exposed in a packaged build", async () => {
    const win = await startWithAppInfo(true);
    expect(win.__turing).toBeUndefined();
  });

  it("turns the simulated displays on in an unpackaged build and lists them at once", async () => {
    await startWithAppInfo(false);
    expect(h.state.simulatedDisplaysEnabled).toBe(true);
    // Once by the start-up itself, once more by the hook so the dropdown does not wait for the next poll.
    expect(h.refreshPorts).toHaveBeenCalledTimes(2);
  });

  it("leaves the simulated displays off in a packaged build", async () => {
    await startWithAppInfo(true);
    expect(h.state.simulatedDisplaysEnabled).toBe(false);
    expect(h.refreshPorts).toHaveBeenCalledTimes(1);
  });

  it("is not exposed without the bridge", async () => {
    const win = await start();
    expect(win.__turing).toBeUndefined();
  });
});

describe("app version", () => {
  it("shows the version the main process reports", async () => {
    await startWithAppInfo(true);
    expect(h.appVersionLabel.textContent).toContain("1.2.3");
  });

  it("logs a warning and keeps the label empty when the version cannot be read", async () => {
    await startWithAppInfo(true, () => Promise.reject(new Error("boom")));
    expect(h.appVersionLabel.textContent).toBe("");
    expect(h.logger.warn).toHaveBeenCalledTimes(1);
  });
});

describe("the accent colour of Windows", () => {
  it("is followed when the system bridge exists", async () => {
    h.bridges.systemBridge = {
      onSuspend: vi.fn(),
      onResume: vi.fn(),
      onQuit: vi.fn(),
      onDisplayChanged: vi.fn(),
    };
    await start();
    expect(h.wireWindowAccent).toHaveBeenCalledTimes(1);
  });

  it("is left alone without the system bridge", async () => {
    await start();
    expect(h.wireWindowAccent).not.toHaveBeenCalled();
  });
});

describe("power events", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("lets nothing connect by itself from the suspend until the display had time to start", async () => {
    const handlers = await startWithSystemBridge();
    h.connection.shouldReconnect = true;
    handlers.suspend?.();
    expect(h.connection.fellAsleep).toHaveBeenCalledTimes(1);
    handlers.resume?.();
    vi.advanceTimersByTime(4999);
    expect(h.connection.wokeUp).not.toHaveBeenCalled();
    expect(h.connect).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(h.connection.wokeUp).toHaveBeenCalledTimes(1);
    expect(h.connect).toHaveBeenCalledTimes(1);
  });

  it("stays asleep when the computer sleeps again before the wait is over", async () => {
    const handlers = await startWithSystemBridge();
    h.connection.shouldReconnect = true;
    handlers.resume?.();
    vi.advanceTimersByTime(3000);
    handlers.suspend?.();
    vi.advanceTimersByTime(60_000);
    expect(h.connection.wokeUp).not.toHaveBeenCalled();
    expect(h.connect).not.toHaveBeenCalled();
  });

  it("waits once when the resume is reported twice", async () => {
    const handlers = await startWithSystemBridge();
    h.connection.shouldReconnect = true;
    handlers.resume?.();
    vi.advanceTimersByTime(3000);
    handlers.resume?.();
    vi.advanceTimersByTime(60_000);
    expect(h.connect).toHaveBeenCalledTimes(1);
  });

  it("ignores a suspend without a session", async () => {
    const handlers = await startWithSystemBridge();
    handlers.suspend?.();
    expect(h.disconnect).not.toHaveBeenCalled();
  });

  it.each([
    ["a display", { lcd: {} }],
    ["an open port", { serialPort: {} }],
    ["an attempt that has not opened a port yet", {}, true],
  ])(
    "closes the connection on suspend with %s but keeps wanting it",
    async (_name, change, connecting = false) => {
      const handlers = await startWithSystemBridge();
      Object.assign(h.state, change);
      h.connection.isConnecting = connecting;
      handlers.suspend?.();
      expect(h.disconnect).toHaveBeenCalledWith({ keepWantConnected: true });
    },
  );

  it("reconnects on resume when a connection was wanted", async () => {
    const handlers = await startWithSystemBridge();
    h.connection.shouldReconnect = true;
    handlers.resume?.();
    vi.runAllTimers();
    expect(h.connect).toHaveBeenCalledWith();
    expect(h.startPortPolling).not.toHaveBeenCalled();
  });

  it("only resumes the port polling when there is nothing to reconnect", async () => {
    const handlers = await startWithSystemBridge();
    handlers.resume?.();
    vi.runAllTimers();
    expect(h.connect).not.toHaveBeenCalled();
    expect(h.startPortPolling).toHaveBeenCalledTimes(1);
  });

  it("does nothing on resume when the display is still connected", async () => {
    const handlers = await startWithSystemBridge();
    h.state.lcd = {};
    handlers.resume?.();
    vi.runAllTimers();
    expect(h.connect).not.toHaveBeenCalled();
    expect(h.startPortPolling).not.toHaveBeenCalled();
  });

  it("disconnects for good when the app quits and answers only once that is done", async () => {
    const handlers = await startWithSystemBridge();
    const held: { release?: () => void } = {};
    const promise = new Promise<void>((done) => (held.release = done));
    h.disconnect.mockReturnValueOnce(promise);
    handlers.quit?.();
    expect(h.disconnect.mock.calls).toEqual([[]]);
    await vi.advanceTimersByTimeAsync(0);
    expect(handlers.displayReleased).not.toHaveBeenCalled();
    held.release?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(handlers.displayReleased).toHaveBeenCalledTimes(1);
  });

  it("sends the last changes before it answers, also when the display does not let go", async () => {
    const handlers = await startWithSystemBridge();
    const held: { release?: () => void } = {};
    h.disconnect.mockReturnValueOnce(Promise.reject(new Error("gone")));
    h.settingsSaved.mockReturnValueOnce(new Promise<void>((done) => (held.release = done)));
    handlers.quit?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(handlers.displayReleased).not.toHaveBeenCalled();
    held.release?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(handlers.displayReleased).toHaveBeenCalledTimes(1);
  });

  it("refreshes the preview after a display mode change", async () => {
    const handlers = await startWithSystemBridge();
    handlers.display?.();
    expect(h.redrawPreview).toHaveBeenCalledTimes(1);
  });
});
