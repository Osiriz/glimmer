/**
 * The composition root of the server (like D27 for the Electron app): it reads the environment, prepares the data
 * folder and the settings, starts the HTTP server, the display engine, Chromium and the source, and stops everything
 * on SIGTERM (`docker stop`). {@link startServer} is the order of these steps; the larger ones have modules of their
 * own: the HTTP API (`http/serverApi.ts`), the sources (`sources/createSources.ts`) and what is on the display
 * (`sources/contentRuntime.ts`).
 *
 * The display shows the source of the settings (the clock, the webpage, the gallery, the LHM card with the host's
 * sensors, Steam, OpenRouter, Unraid, Weather, RSS, Discord, Pi-hole, AdGuard Home), the Content Source Switcher rotates
 * through the picked ones, the secrets are encrypted in the data folder, and the configuration page changes settings
 * and secrets through the HTTP API while the server runs.
 *
 * Order on stop: the API takes no more changes, the source stops, the engine lets the running transfer
 * finish and turns the screen off, then Chromium, the simulated display and the HTTP server close. A step that fails
 * is logged and does not keep the later ones from running. A Chromium that ends on its own causes the same stop, with
 * exit code 1; one that cannot start does not (D65).
 */

import * as path from "node:path";
import { KeyStore } from "../../src/core/keyStore";
import type { SafeStorageLike } from "../../src/core/keyStore";
import { loadSettings } from "../../src/core/settingsFile";
import { SettingsStore } from "../../src/core/settingsStore";
import { errorMessage } from "../../src/shared/diagnostics/errorMessage";
import { UpdateCheck } from "../../src/core/updateCheck";
import { setLanguage } from "../../src/shared/i18n/translate";
import { TURING_3_5_SIZE } from "../../src/shared/display/panelDriver";
import type { Logger } from "../../src/shared/diagnostics/logger";
import type { AppSettings } from "../../src/shared/settings";
import { ConnectionFacts } from "../../src/shared/diagnostics/connectionFacts";
import { TransferHistory } from "../../src/shared/display/transferHistory";
import { PageLogin } from "./auth/pageLogin";
import { PIN_RECORD_PATTERN } from "./auth/pinHash";
import { CODE_VALID_MS } from "./auth/setupCode";
import { SetupCodeView } from "./auth/setupCodeView";
import { prepareDataDir } from "./config/dataDir";
import type { DataLayout } from "./config/dataDir";
import { parseDisplayTarget } from "./config/displayTarget";
import type { DisplayTarget } from "./config/displayTarget";
import { parseServerEnv, SERVER_ENV_EXPECTED } from "./config/env";
import type { ServerConfig } from "./config/env";
import { createDisplayLinks } from "./display/displayLinks";
import { HandshakeGate } from "../../src/shared/display/handshakeGate";
import { DisplayEngine } from "./engine/displayEngine";
import { EventHub } from "./http/eventHub";
import { startServerApi } from "./http/serverApi";
import { throttle } from "./http/throttle";
import type { RunningCardBrowser } from "./render/chromiumBrowser";
import { createFileSafeStorage } from "./secrets/fileSafeStorage";
import { createHostSensors } from "./sensors/hostSensors";
import { HOSTNET_DIR } from "./sensors/readers/network";
import { DEV_VERSION } from "./serverDeps";
import type { ServerDeps } from "./serverDeps";
import { ContentRuntime } from "./sources/contentRuntime";
import { createSources, hasStoredSecrets } from "./sources/createSources";
import type { CreateSourcesOptions } from "./sources/createSources";
import { InProcessIpc } from "./sources/inProcessIpc";
import { availableSources } from "./sources/sourceTable";
import { SERVER_LIMITS } from "./store/settingsLimits";

/** A started server. */
export interface RunningServer {
  readonly config: ServerConfig;
  readonly data: DataLayout;
  /** The port the HTTP server listens on. */
  readonly port: number;
  /** The display. */
  readonly engine: DisplayEngine;
  /** Stop everything; safe to call more than once. */
  stop(): Promise<void>;
}

/**
 * The settings of the container for the log; addresses and host names are only counted.
 * @param config the configuration
 * @returns the line
 */
function describeConfig(config: ServerConfig): string {
  const facts = {
    LANG: config.LANG,
    TZ: config.TZ ?? "not set",
    LOG_LEVEL: config.LOG_LEVEL,
    HOST_NETWORK: config.HOST_NETWORK,
    RESET_ON_STARTUP: config.RESET_ON_STARTUP,
    SERIAL_RTSCTS: config.SERIAL_RTSCTS,
    TRUST_PROXY: config.TRUST_PROXY,
    ALLOWED_HOSTS: `${config.ALLOWED_HOSTS.length} name(s)`,
    PUBLIC_URL: config.PUBLIC_URL === undefined ? "not set" : "set",
    BASE_PATH: config.BASE_PATH === "" ? "not set" : "set",
  };
  return `Container settings: ${Object.entries(facts)
    .map(([name, value]) => `${name}=${value}`)
    .join(", ")}.`;
}

/**
 * Read the environment and prepare what is on the disk. The language and the log level apply from here on.
 * @param deps what the server needs from the process
 * @returns the configuration, the data folder and the settings
 * @throws Error when a variable has a wrong value or the data folder cannot be used
 */
async function prepare(
  deps: ServerDeps,
): Promise<{ config: ServerConfig; layout: DataLayout; store: SettingsStore }> {
  const { logger } = deps;
  const parsed = parseServerEnv(deps.env);
  if (!parsed.ok) {
    const names = parsed.invalid.map((name) => `${name} (${SERVER_ENV_EXPECTED[name]})`);
    throw new Error(`Invalid environment variables: ${names.join(", ")}.`);
  }
  const config = parsed.config;
  // The texts the modules put into their errors (and the page's) are in the language of the server.
  setLanguage(config.LANG);
  logger.setMinLevel(config.LOG_LEVEL);
  logger.info(`Glimmer server ${deps.version} starting.`);
  logger.info(describeConfig(config));

  const data = await prepareDataDir(config.DATA_DIR, deps.fs);
  if (!data.private) logger.warn("The data folder could not be made private (mode 0700); check its owner.");
  if (config.TZ === undefined) logger.warn("TZ is not set: the clock shows UTC.");
  const { layout } = data;
  const settingsOptions = { files: layout, fs: deps.fs, limits: SERVER_LIMITS, log: logger };
  const store = new SettingsStore({
    ...settingsOptions,
    initial: await loadSettings(settingsOptions),
    now: deps.wallClock,
  });
  return { config, layout, store };
}

/**
 * The display's size in portrait before a panel is connected: the simulated display's own, or the 3.5" panel.
 * @param target the configured display
 * @returns the size
 */
function panelSize(target: DisplayTarget): { width: number; height: number } {
  return target.kind === "simulated" ? target.size : TURING_3_5_SIZE;
}

/** The display: the link to the panel (or the simulated one) and the engine that sends the pictures. */
interface DisplayParts {
  readonly links: ReturnType<typeof createDisplayLinks>;
  readonly engine: DisplayEngine;
  readonly history: TransferHistory;
  /** What the problem report says about the display. */
  readonly facts: ConnectionFacts;
}

/**
 * Make the display of the configuration; nothing is started yet.
 * @param deps what the server needs from the process
 * @param config the configuration
 * @param layout the data folder
 * @param settings the settings now
 * @param events where the pages are told about changes of the display
 * @param redraw draws the content again after the size of the display changed
 * @returns the parts of the display
 */
function createDisplay(
  deps: ServerDeps,
  config: ServerConfig,
  layout: DataLayout,
  settings: () => AppSettings,
  events: EventHub,
  redraw: () => void,
): DisplayParts {
  // The schema of the environment has checked the value already.
  const target = parseDisplayTarget(config.DISPLAY_PATH) as DisplayTarget;
  const facts = new ConnectionFacts(deps.wallClock);
  // One per run: the links leave a blocked display alone, a picked model clears it.
  const gate = new HandshakeGate();
  const links = createDisplayLinks({
    facts,
    gate,
    target,
    rtscts: config.SERIAL_RTSCTS !== "off",
    resetOnStartup: config.RESET_ON_STARTUP,
    portFactory: deps.portFactory,
    runProgram: deps.runProgram,
    sysfs: deps.sysfs,
    usbDevices: deps.usbDevices,
    model: () => settings().displayModel,
    pngFs: deps.fs,
    simulatedFile: path.join(layout.root, "simulated.png"),
    log: deps.logger,
  });
  const history = new TransferHistory();
  history.subscribeStart((start) => events.publish("regions", start));
  history.subscribe(() => {
    const record = history.list().at(-1)!;
    facts.transfer(record);
    events.publish("transfer", record);
  });
  const engine = new DisplayEngine({
    facts,
    gate,
    openLink: links.openLink,
    size: panelSize(target),
    settings,
    resetOnStartup: links.resetOnStartup,
    ...(links.watchReset ? { watchReset: links.watchReset } : {}),
    history,
    log: deps.logger,
    onState: () => events.publish("display"),
    onSize: () => {
      events.publish("display");
      redraw();
    },
    onRetention: () => events.publish("display"),
    onFrame: throttle(() => events.publish("frame"), 500),
    wallClock: deps.wallClock,
    ...(deps.sleep ? { sleep: deps.sleep } : {}),
  });
  return { links, engine, history, facts };
}

/** The login of the page and the setup code on the display. */
interface LoginParts {
  readonly login: PageLogin;
  readonly codeView: SetupCodeView;
}

/**
 * Make the login of the page and read the stored PIN.
 * @param deps what the server needs from the process
 * @param layout the data folder
 * @param safeStorage the encryption of the PIN's record
 * @param engine the display
 * @param events the live pages
 * @returns the login and what shows the setup code
 */
async function createLogin(
  deps: ServerDeps,
  layout: DataLayout,
  safeStorage: SafeStorageLike,
  engine: DisplayEngine,
  events: EventHub,
): Promise<LoginParts> {
  const { logger } = deps;
  const codeView = new SetupCodeView({
    templatesDir: deps.templatesDir,
    minutes: CODE_VALID_MS / 60_000,
    display: engine,
    log: logger,
  });
  const login = new PageLogin({
    store: new KeyStore(
      layout.pinFile,
      safeStorage,
      deps.fs,
      PIN_RECORD_PATTERN,
      "secret.password",
      (reason) => logger.error(`The stored PIN of the configuration page cannot be read (${reason}).`),
    ),
    now: deps.now,
    randomBytes: deps.randomBytes,
    showCode: (code) => codeView.show(code),
    onSessionEnded: (session) => events.endSession(session),
    log: logger,
  });
  await login.load();
  return { login, codeView };
}

/**
 * Start Chromium and put the first source on the display. A failure is logged and not thrown: the display and the
 * configuration page keep running, and the log names the cause.
 * @param deps what the server needs from the process
 * @param content takes over the sources
 * @param parts what the sources are made of
 * @param settings the settings now
 * @param stopping whether the server is stopping: then no source is started any more
 * @param onBrowser takes over the browser as soon as it runs; it has to be closed even when the sources failed
 * @param onBrowserLost called when the browser ends without being closed
 */
async function startContent(
  deps: ServerDeps,
  content: ContentRuntime,
  parts: Omit<CreateSourcesOptions, "browser" | "deps" | "locale" | "log">,
  settings: () => AppSettings,
  stopping: () => boolean,
  onBrowser: (browser: RunningCardBrowser) => void,
  onBrowserLost: () => void,
): Promise<void> {
  const { logger } = deps;
  const { config } = parts;
  const locale = {
    locale: config.LANG,
    ...(config.TZ === undefined ? {} : { timezoneId: config.TZ }),
  };
  try {
    const browser = await deps.launchBrowser(locale, onBrowserLost);
    logger.info(`Chromium ${browser.version} started.`);
    if (stopping()) {
      await browser.close();
      return;
    }
    onBrowser(browser);
    await content.start(await createSources({ ...parts, deps, browser, locale, log: logger }));
    if (
      settings().lhmLayout.includes("network") &&
      !config.HOST_NETWORK &&
      deps.sysfs.list(HOSTNET_DIR).length === 0 &&
      content.current === "lhm"
    ) {
      logger.info(
        `The Network card stays empty: mount an adapter of the host under ${HOSTNET_DIR} or use HOST_NETWORK=true.`,
      );
    }
  } catch (error) {
    logger.error(`The sources could not be started: ${errorMessage(error)}`);
  }
}

/** The shortest time between two requests to GitHub: anybody who reaches the page can ask for a check. */
const UPDATE_MIN_INTERVAL_MS = 60_000;

/** How long the stop waits for the sources. */
const SOURCES_STOP_MS = 5000;

/**
 * Stop the sources, but not for longer than {@link SOURCES_STOP_MS}: a website that is still loading holds them for up
 * to 30 s, and the screen has to be off before Docker kills the process (15 s in `compose.yaml`).
 * @param content the sources
 * @param log the logger
 */
async function stopSources(content: ContentRuntime, log: Pick<Logger, "warn">): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      log.warn(`The sources did not stop within ${SOURCES_STOP_MS / 1000} s; going on without them.`);
      resolve();
    }, SOURCES_STOP_MS);
  });
  try {
    await Promise.race([content.stop(), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/** One step of the stop: what it stops, for the log, and how. */
type StopStep = readonly [name: string, run: () => Promise<unknown> | void];

/**
 * Run the steps of the stop in their order. One that fails is logged, and the steps after it run anyway (the screen is
 * still turned off, the process still ends).
 * @param steps the steps
 * @param log the logger
 */
async function runStopSteps(steps: readonly StopStep[], log: Pick<Logger, "error" | "info">): Promise<void> {
  let failures = 0;
  for (const [name, run] of steps) {
    try {
      await run();
    } catch (error) {
      failures++;
      log.error(`Stopping ${name} failed (${errorMessage(error)}).`);
    }
  }
  log.info(failures === 0 ? "Stopped." : `Stopped; ${failures} step(s) failed.`);
}

/**
 * Start the server.
 * @param deps what the server needs from the process
 * @returns the running server
 * @throws Error when a variable has a wrong value or the data folder cannot be used
 */
export async function startServer(deps: ServerDeps): Promise<RunningServer> {
  const { logger } = deps;
  const { config, layout, store } = await prepare(deps);
  const settings = (): AppSettings => store.get();
  const events = new EventHub();
  const { links, engine, history, facts } = createDisplay(deps, config, layout, settings, events, () => {
    codeView.redraw();
    void content.redraw();
  });
  // Secrets are encrypted with the key file: SECRET_KEY_FILE, else the data folder's own (D67).
  const safeStorage = createFileSafeStorage({
    keyFile: config.SECRET_KEY_FILE ?? layout.secretKeyFile,
    fs: deps.fs,
    randomBytes: deps.randomBytes,
    hasSecrets: () => hasStoredSecrets(layout.root, deps.fs),
    log: logger,
  });
  const { login, codeView } = await createLogin(deps, layout, safeStorage, engine, events);
  const sensors = createHostSensors({
    sys: deps.sysfs,
    statfs: deps.statfs,
    runForOutput: deps.runForOutput,
    now: deps.now,
    hostname: deps.hostname,
    hostNetwork: config.HOST_NETWORK,
  });
  const galleryRoots = deps.galleryRoots ?? [layout.root, "/media"];
  const content = new ContentRuntime({
    settings,
    display: engine,
    wallClock: deps.wallClock,
    onSwitched: () => events.publish("state"),
    log: logger,
  });
  // Created before the sources: the modules register their channels in it later, and the routes call it.
  const ipc = new InProcessIpc();
  // A newer version is offered on the page; nothing is downloaded (D84).
  const updates = new UpdateCheck({
    file: layout.startupFile,
    fs: deps.startupFs,
    currentVersion: deps.version,
    fetchFn: deps.fetchFn,
    onAvailable: (version) => {
      logger.info(`Version ${version} is available.`);
      events.publish("state");
    },
    log: logger,
    minIntervalMs: UPDATE_MIN_INTERVAL_MS,
  });
  let browser: RunningCardBrowser | null = null;
  // Set once the stop began: the API takes no more changes from then on.
  let stopping: Promise<void> | null = null;

  const http = await startServerApi({
    deps,
    config,
    store,
    engine,
    target: links.description,
    history,
    facts,
    events,
    content,
    login,
    ipc,
    sensors,
    galleryRoots,
    updates,
    chromium: () => browser?.version ?? null,
    stopping: () => stopping !== null,
  });
  logger.info(`Listening on port ${http.port}. Sources: ${availableSources().join(", ")}.`);
  logger.info(`Display: ${links.description}.`);

  const stop = (): Promise<void> => {
    if (stopping) return stopping;
    logger.info("Stopping.");
    updates.stop();
    stopping = runStopSteps(
      [
        ["the sources", () => stopSources(content, logger)],
        ["the display", () => engine.stop()],
        // A browser that is gone already is no failure.
        ["the browser", () => browser?.close().catch(() => undefined)],
        ["the display link", () => links.close()],
        ["the login", () => login.close()],
        ["the event streams", () => events.close()],
        ["the page", () => http.close()],
      ],
      logger,
    );
    return stopping;
  };
  const end = (code: number): void => {
    void stop().finally(() => deps.exit(code));
  };
  const onStopSignal = (): void => end(0);
  // Without Chromium no source can be shown any more: end, so that the restart policy of the container brings all back.
  const onBrowserLost = (): void => {
    if (stopping) return;
    logger.error("Chromium ended unexpectedly; the server stops with exit code 1 to be started again.");
    end(1);
  };
  // Before the display and Chromium start (which takes seconds): a stop meanwhile must turn the screen off as well.
  deps.onSignal("SIGTERM", onStopSignal);
  deps.onSignal("SIGINT", onStopSignal);

  if (deps.version !== DEV_VERSION) updates.start();
  links.start();
  engine.start();
  await startContent(
    deps,
    content,
    { config, layout, settings: store, safeStorage, ipc, display: engine, sensors, galleryRoots },
    settings,
    () => stopping !== null,
    (started) => {
      browser = started;
      codeView.start(started);
    },
    onBrowserLost,
  );

  return { config, data: layout, port: http.port, engine, stop };
}
