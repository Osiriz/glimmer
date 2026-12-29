/**
 * Starts the HTTP server of the configuration page: joins the routes, the request guard, the preview and the
 * diagnostics with the running parts of the server.
 */

import type { UpdateCheck } from "../../../src/core/updateCheck";
import type { ConnectionFacts } from "../../../src/shared/diagnostics/connectionFacts";
import { displayName } from "../../../src/shared/diagnostics/displayFacts";
import { issueUrl } from "../../../src/shared/diagnostics/issueUrl";
import { buildReport, reportSettingsOf } from "../../../src/shared/diagnostics/report";
import type { RgbaImage } from "../../../src/shared/display/rgb565";
import type { AppSettings } from "../../../src/shared/settings";
import type { TransferHistory } from "../../../src/shared/display/transferHistory";
import type { PageLogin } from "../auth/pageLogin";
import { parseDisplayTarget } from "../config/displayTarget";
import type { ServerConfig } from "../config/env";
import type { DisplayEngine } from "../engine/displayEngine";
import { encodePng } from "../render/pngFrame";
import { collectDiagnostics } from "../sensors/diagnostics";
import type { HostSensors } from "../sensors/hostSensors";
import type { ServerDeps } from "../serverDeps";
import { ContentController } from "../sources/contentController";
import type { ContentRuntime } from "../sources/contentRuntime";
import { EditorHold } from "../sources/editorHold";
import type { InProcessIpc } from "../sources/inProcessIpc";
import { WebsiteSetup } from "../sources/websiteSetup";
import type { SettingsStore } from "../../../src/core/settingsStore";
import { createApiRoutes } from "./apiRoutes";
import type { EventHub } from "./eventHub";
import { createRequestHandler, startHttpServer } from "./httpServer";
import type { RunningHttpServer } from "./httpServer";
import { RequestGuard } from "./requestGuard";
import { buildState } from "./stateReport";

/** The parts of the server the API works with. */
export interface ServerApiOptions {
  readonly deps: Pick<
    ServerDeps,
    | "listen"
    | "logger"
    | "randomBytes"
    | "recentLog"
    | "runForOutput"
    | "statfs"
    | "sysfs"
    | "system"
    | "version"
    | "wallClock"
    | "webAssets"
  >;
  readonly config: ServerConfig;
  readonly store: SettingsStore;
  readonly engine: DisplayEngine;
  /** What the problem report says about the display. */
  readonly facts: ConnectionFacts;
  /** What the display is, in words, for the page. */
  readonly target: string;
  readonly history: TransferHistory;
  readonly events: EventHub;
  readonly content: ContentRuntime;
  readonly login: PageLogin;
  readonly ipc: InProcessIpc;
  readonly sensors: HostSensors;
  readonly galleryRoots: readonly string[];
  readonly updates: UpdateCheck;
  /** The version of the running Chromium, null while there is none. */
  readonly chromium: () => string | null;
  /** Whether the server is stopping: from then on the API takes no more changes. */
  readonly stopping: () => boolean;
}

/**
 * Start the HTTP server.
 * @param options the parts of the server
 * @returns the running HTTP server
 */
export function startServerApi(options: ServerApiOptions): Promise<RunningHttpServer> {
  const { deps, config, store, engine, content, ipc, events, stopping } = options;
  const settings = (): AppSettings => store.get();
  const invoke = (channel: string, ...args: unknown[]): Promise<unknown> => ipc.invoke(channel, ...args);
  const controller = new ContentController({
    sources: content,
    display: engine,
    settings,
    stopSwitcher: () => content.stopSwitcher(),
    restartSwitcher: () => content.restartSwitcher(),
    restartColorCycle: () => content.restartColorCycle(),
    log: deps.logger,
  });
  const websiteSetup = new WebsiteSetup({
    remote: () => content.websiteRemote,
    holdRotation: (held) => content.holdRotation(held),
    leave: (scroll) => routes.leaveWebsiteSetup(scroll),
    newId: () => deps.randomBytes(16).toString("hex"),
  });
  const editorHold = new EditorHold((held) => content.holdRotation(held, "editor"));
  const routes = createApiRoutes({
    store,
    controller,
    current: () => content.current,
    display: engine,
    invoke,
    sourcesReady: () => content.running && !stopping(),
    stopping,
    updates: options.updates,
    websiteSetup,
    holdForEditor: (open) => editorHold.set(open),
    publish: (event) => events.publish(event),
    log: deps.logger,
    state: () =>
      buildState({
        version: deps.version,
        language: config.LANG,
        target: options.target,
        display: engine,
        displayIds: () => options.facts.currentIds(),
        settings,
        current: () => content.current,
        usableModes: () => content.usableModes(),
        websiteRetrying: () => content.websiteRetrying,
        invoke,
        hostNetwork: config.HOST_NETWORK,
        galleryRoots: options.galleryRoots,
        transfers: () => options.history.list(),
        wallClock: deps.wallClock,
        updates: () => options.updates.status,
      }),
  });
  const handler = createRequestHandler({
    guard: new RequestGuard({
      allowedHosts: config.ALLOWED_HOSTS,
      publicUrl: config.PUBLIC_URL,
      trustProxy: config.TRUST_PROXY,
    }),
    login: options.login,
    basePath: config.BASE_PATH,
    log: deps.logger,
    routes: {
      ...routes,
      events,
      assets: deps.webAssets,
      preview: createPreview(engine),
      diagnostics: () => diagnosticsText(options),
      report: () => reportText(options),
      issueUrl: () => issueUrl({ variant: "Docker", display: displayName(options.facts.snapshot().display) }),
    },
  });
  const listen = deps.listen ?? ((requests, port) => startHttpServer(requests, port, config.BIND_ADDRESS));
  return listen(handler, config.PORT);
}

/**
 * The picture on the display as PNG. A frame is encoded once, however often the pages ask for it.
 * @param engine the display
 * @returns the preview, null while there is no frame
 */
function createPreview(engine: Pick<DisplayEngine, "latestFrame">): () => Uint8Array | null {
  let last: { frame: RgbaImage; png: Uint8Array } | null = null;
  return () => {
    const frame = engine.latestFrame();
    if (!frame) return null;
    if (last?.frame !== frame) last = { frame, png: encodePng(frame) };
    return last.png;
  };
}

/**
 * The sensor diagnostics for a problem report.
 * @param options the parts of the server
 * @returns the JSON text
 */
async function diagnosticsText(options: ServerApiOptions): Promise<string> {
  const { deps, config, sensors } = options;
  const report = await collectDiagnostics({
    sys: deps.sysfs,
    statfs: deps.statfs,
    runForOutput: deps.runForOutput,
    sensors,
    hostNetwork: config.HOST_NETWORK,
    version: deps.version,
  });
  return `${JSON.stringify(report, null, 2)}\n`;
}

/**
 * The problem report: versions, the system, what is on the display and the end of the log.
 * @param options the parts of the server
 * @returns the text
 */
function reportText(options: ServerApiOptions): string {
  const { deps } = options;
  const target = parseDisplayTarget(options.config.DISPLAY_PATH)?.kind;
  return buildReport({
    version: deps.version,
    variant: "Docker",
    runtime: `Chromium ${options.chromium() ?? "not running"}, Node ${process.versions.node}`,
    system: deps.system,
    context: { mode: options.content.current, facts: options.facts.snapshot() },
    settings: reportSettingsOf(options.store.get(), target === "serial" ? "path" : target),
    log: deps.recentLog(),
    logError: null,
    createdAt: new Date(deps.wallClock()),
  });
}
