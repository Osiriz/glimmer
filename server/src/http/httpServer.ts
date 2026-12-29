/**
 * The HTTP server of the configuration page. Every request passes the
 * host check first; a request that changes something must also pass the origin checks and carry JSON (`requestGuard.ts`).
 * Everything but the health check and the login window needs a session (`auth/pageLogin.ts`, D107); this is decided before
 * anything of the request's body is read.
 *
 * - `GET /healthz`: only that the server runs. `GET /login.js`, `/web.css`: the files of the login window.
 * - `GET /`: the page, or the login window for somebody without a session.
 * - `POST /login`: the login window: log in and out, set up and change the PIN.
 * - `GET /preview.png`, `/api/diagnostics`, `/api/report`, `/api/state`: answers, nothing changes.
 * - `GET /api/events`: server-sent events (`eventHub.ts`).
 * - The reads of `/api/` answer GET only (a HEAD would build the whole answer, or hold a place of the event stream)
 *   and refuse a foreign page by its `Sec-Fetch-Site`.
 * - `POST /api/settings`: change settings; `POST /api/retention`: start or end a run against image retention;
 *   `POST /api/update`: the update check; `POST /api/website-setup`: set up the webpage on the display;
 *   `POST /api/editor`: the editor of a source is open; `POST /api/own-card`: save, recolour or delete an own card;
 *   `POST /api/<channel>`: call a channel of the source modules
 *   (`apiRegistrar.ts`). A GET to one of these is refused, so no link or image can change anything.
 *
 * Behind a reverse proxy under a path prefix (`BASE_PATH`) the prefix is cut off when the proxy leaves it on; a
 * proxy that already cuts it off needs no setting. The page itself uses only relative addresses.
 */

import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { PageLogin } from "../auth/pageLogin";
import type { ApiResult } from "./apiRegistrar";
import type { EventStream } from "./eventHub";
import { HOST_REFUSED_TEXT, PROTECTION_HEADERS } from "./requestGuard";
import type { RefusalReason, RequestGuard } from "./requestGuard";
import { limitedLog } from "../log/limitedLog";
import { ISSUE_URL_HEADER } from "../../../src/shared/diagnostics/issueUrl";
import { errorMessage } from "../../../src/shared/diagnostics/errorMessage";
import { redactPaths } from "../../../src/shared/diagnostics/redactPaths";

/**
 * What the health check reports: that the server answers. Anybody may ask, so it tells nothing else; a missing display is
 * not unhealthy (no restart loops).
 */
const HEALTH = `${JSON.stringify({ status: "ok" })}\n`;

/** The files of the configuration page and of its login window, as text (read once at the start). */
export interface WebAssets {
  readonly html: string;
  readonly script: string;
  readonly styles: string;
  readonly loginHtml: string;
  readonly loginScript: string;
}

/**
 * The Content-Security-Policy of the page: its own script and styles only, no inline code, no other origin, no frames.
 * `connect-src 'self'` covers the calls and the event stream; `img-src data:` the preview and nothing else.
 */
export const PAGE_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** What the routes answer with. */
export interface HttpRoutes {
  /** The page. */
  readonly assets: WebAssets;
  /** The preview as PNG; null before the first picture. */
  readonly preview: () => Uint8Array | null;
  /** The sensor diagnostics as JSON text. */
  readonly diagnostics: () => Promise<string>;
  /** The problem report as text. */
  readonly report: () => string;
  /** The address of the issue form that goes with the report. */
  readonly issueUrl: () => string;
  /** The state the page shows. */
  readonly state: () => Promise<unknown>;
  /** Change settings. */
  readonly updateSettings: (patch: unknown) => Promise<ApiResult>;
  /** Start or end a run against image retention. */
  readonly setRetention: (body: unknown) => ApiResult;
  /** Set the update check, or check now. */
  readonly update: (body: unknown) => Promise<ApiResult>;
  /** Set up the webpage on the display. */
  readonly websiteSetup: (body: unknown) => Promise<ApiResult>;
  /** The editor of a source is (still) open or was closed. */
  readonly setEditor: (body: unknown) => ApiResult;
  /** Save or delete an own card. */
  readonly ownCard: (body: unknown) => Promise<ApiResult>;
  /** Call a channel of the source modules. */
  readonly call: (channel: string, body: unknown) => Promise<ApiResult>;
  /** The server-sent events. */
  readonly events: { subscribe(stream: EventStream, session: string): boolean };
}

/** What the handler needs. */
export interface HttpOptions {
  readonly routes: HttpRoutes;
  readonly guard: RequestGuard;
  readonly login: Pick<PageLogin, "sessionOf" | "use" | "answer">;
  /** `BASE_PATH`: the prefix a reverse proxy may leave on the path, "" for none. */
  readonly basePath: string;
  readonly log: { warn(message: string): void; error(message: string): void };
}

/** What the log says about a refused request: the setting that may be wrong, never what the client sent. */
const REFUSED_TEXTS: Readonly<Record<RefusalReason, string>> = {
  host: "its host name is not allowed; add the name to ALLOWED_HOSTS, or set PUBLIC_URL behind a reverse proxy",
  origin:
    "it came from another address than the page's own; behind a reverse proxy set PUBLIC_URL or TRUST_PROXY",
  fetchSite: "the browser marked it as coming from another site",
  contentType: "it was not sent as JSON",
};

/** Tells the log about the requests that failed or were refused, each kind once per hour. */
interface RequestLog {
  /** A route failed with an error. */
  readonly failed: (route: string, error: unknown) => void;
  /** The guard refused a request. */
  readonly refused: (reason: RefusalReason) => void;
  /** No place is left for another live page. */
  readonly full: () => void;
}

/**
 * Make the log of the requests.
 * @param log the logger
 * @returns the log
 */
function createRequestLog(log: HttpOptions["log"]): RequestLog {
  const error = limitedLog((message) => log.error(message));
  const warn = limitedLog((message) => log.warn(message));
  return {
    failed: (route, cause) => {
      const text = `The request ${route} failed (${redactPaths(errorMessage(cause))}).`;
      error(text, text);
    },
    refused: (reason) => warn(reason, `A request was refused: ${REFUSED_TEXTS[reason]}.`),
    full: () => warn("full", "A page was refused its live updates: too many pages are open."),
  };
}

/** The paths that are answered to GET and HEAD. */
const READ_PATHS = new Set([
  "/",
  "/web.js",
  "/web.css",
  "/login.js",
  "/healthz",
  "/preview.png",
  "/api/diagnostics",
  "/api/report",
  "/api/state",
  "/api/events",
]);

/** What is answered without a session; `/` is the login window then. */
const OPEN_PATHS = new Set(["/", "/web.css", "/login.js", "/healthz"]);

/** The login window's route. It is at the root of the page, so its cookie is valid for the whole page and nothing else. */
const LOGIN_PATH = "/login";

/** The largest body of the login window: it sends a few digits, and anybody may send it. */
export const MAX_LOGIN_BODY_BYTES = 1024;

/** The reads of the API: GET only, and a foreign page is refused (`RequestGuard.checkFetchSite`). */
const API_READ_PATHS = new Set(["/api/diagnostics", "/api/report", "/api/state", "/api/events"]);

/** The changes with a path of their own, and the route of each. */
const CHANGE_ROUTES = {
  "/api/settings": "updateSettings",
  "/api/retention": "setRetention",
  "/api/update": "update",
  "/api/website-setup": "websiteSetup",
  "/api/editor": "setEditor",
  "/api/own-card": "ownCard",
} as const satisfies Readonly<Record<string, keyof HttpRoutes>>;

/**
 * Whether a path is a change with a path of its own.
 * @param pathname the path without the prefix
 * @returns true for one of {@link CHANGE_ROUTES}
 */
function isChangePath(pathname: string): pathname is keyof typeof CHANGE_ROUTES {
  return Object.hasOwn(CHANGE_ROUTES, pathname);
}

/** A channel path: `/api/<name>:<action>`. */
const CHANNEL_PATH = /^\/api\/([a-z]+:[A-Za-z]+)$/;

/** The largest request body, except for an imported file (a list of feed addresses is the biggest thing a form sends). */
export const MAX_BODY_BYTES = 64 * 1024;

/**
 * The largest body with a calendar file. The file may have 2 MiB; JSON escapes its line breaks, quotes and backslashes,
 * and a file that is not UTF-8 grows when it is sent as UTF-8.
 */
export const MAX_IMPORT_BODY_BYTES = 5 * 1024 * 1024;

/** The only path that takes a file. */
const IMPORT_PATH = "/api/calendar:import";

/** A request handler of node:http. */
export type RequestHandler = (request: IncomingMessage, response: ServerResponse) => void;

/** A listening server. */
export interface RunningHttpServer {
  /** The port it listens on (the real one when 0 was asked for). */
  readonly port: number;
  /** Stop accepting connections and close the open ones. */
  close(): Promise<void>;
}

/**
 * Send a short plain-text answer.
 * @param response the response
 * @param status the HTTP status
 * @param text the body
 * @param headers extra headers
 */
function sendText(
  response: ServerResponse,
  status: number,
  text: string,
  headers: Record<string, string> = {},
): void {
  response.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
    ...PROTECTION_HEADERS,
    ...headers,
  });
  response.end(text);
}

/**
 * Send a body with its type (no body for HEAD).
 * @param request the request
 * @param response the response
 * @param type the Content-Type
 * @param body the body
 * @param headers extra headers
 */
function sendBody(
  request: IncomingMessage,
  response: ServerResponse,
  type: string,
  body: string | Uint8Array,
  headers: Record<string, string> = {},
): void {
  response.writeHead(200, {
    "Content-Type": type,
    "Cache-Control": "no-store",
    ...PROTECTION_HEADERS,
    ...headers,
  });
  response.end(request.method === "HEAD" ? undefined : body);
}

/**
 * Send a JSON answer.
 * @param response the response
 * @param status the HTTP status
 * @param body the value
 * @param headers extra headers
 */
function sendJson(
  response: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...PROTECTION_HEADERS,
    ...headers,
  });
  response.end(`${JSON.stringify(body)}\n`);
}

/** The outcome of reading a JSON body. */
type BodyResult =
  { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly status: 400 | 413 };

/**
 * Read a JSON body of limited size. An oversized body is answered at once and the rest of it is read and thrown
 * away, so that the connection can end cleanly (a client that is cut off while it still sends sees a reset instead of
 * the answer).
 * @param request the request
 * @param limit the largest accepted body in bytes
 * @returns the parsed value, or why it could not be read
 */
function readJsonBody(request: IncomingMessage, limit: number): Promise<BodyResult> {
  const declared = Number(request.headers["content-length"] ?? 0);
  if (declared > limit) return Promise.resolve({ ok: false, status: 413 });
  // Only the first outcome counts: a promise ignores every later `resolve`. After a 413 the `end` or `error` of the
  // rest of the body may come or not (the connection closes after the answer); either way it changes nothing.
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    request.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) resolve({ ok: false, status: 413 });
      else chunks.push(chunk);
    });
    request.on("end", () => {
      try {
        resolve({ ok: true, value: JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown });
      } catch {
        resolve({ ok: false, status: 400 });
      }
    });
    request.on("error", () => resolve({ ok: false, status: 400 }));
  });
}

/**
 * Answer a read request.
 * @param routes what the routes answer with
 * @param request the request
 * @param response the response
 * @param pathname the path without the prefix
 * @param session the session of the request, null without one (then the path is an open one)
 * @param requests the log of the requests
 */
function answerRead(
  routes: HttpRoutes,
  request: IncomingMessage,
  response: ServerResponse,
  pathname: string,
  session: string | null,
  requests: RequestLog,
): void {
  if (pathname === "/healthz") {
    sendBody(request, response, "application/json; charset=utf-8", HEALTH);
  } else if (pathname === "/") {
    const { html, loginHtml } = routes.assets;
    sendBody(request, response, "text/html; charset=utf-8", session === null ? loginHtml : html, {
      "Content-Security-Policy": PAGE_CSP,
      "Referrer-Policy": "no-referrer",
    });
  } else if (pathname === "/web.js") {
    sendBody(request, response, "text/javascript; charset=utf-8", routes.assets.script);
  } else if (pathname === "/login.js") {
    sendBody(request, response, "text/javascript; charset=utf-8", routes.assets.loginScript);
  } else if (pathname === "/web.css") {
    sendBody(request, response, "text/css; charset=utf-8", routes.assets.styles);
  } else if (pathname === "/api/diagnostics") {
    routes.diagnostics().then(
      (text) =>
        sendBody(request, response, "application/json; charset=utf-8", text, {
          "Content-Disposition": 'attachment; filename="glimmer-diagnostics.json"',
        }),
      (error: unknown) => {
        requests.failed(pathname, error);
        sendText(response, 500, "Diagnostics failed\n");
      },
    );
  } else if (pathname === "/api/report") {
    sendBody(request, response, "text/plain; charset=utf-8", routes.report(), {
      [ISSUE_URL_HEADER]: routes.issueUrl(),
    });
  } else if (pathname === "/api/state") {
    routes.state().then(
      (state) => sendBody(request, response, "application/json; charset=utf-8", `${JSON.stringify(state)}\n`),
      (error: unknown) => {
        requests.failed(pathname, error);
        sendText(response, 500, "The state could not be read\n");
      },
    );
  } else if (pathname === "/api/events") {
    // Not an open path, so there is a session.
    if (routes.events.subscribe(response, session as string)) return;
    requests.full();
    sendText(response, 503, "Too many pages are open\n");
  } else {
    const png = routes.preview();
    if (png) sendBody(request, response, "image/png", png);
    else sendText(response, 404, "No picture yet\n");
  }
}

/**
 * Refuse a request whose body has not been read. The connection ends after the answer; what is still coming is read and
 * thrown away until then.
 * @param request the request
 * @param response the response
 * @param status the HTTP status
 * @param error the code of the reason
 */
function refuseUnread(
  request: IncomingMessage,
  response: ServerResponse,
  status: number,
  error: string,
): void {
  sendJson(response, status, { ok: false, error }, { Connection: "close" });
  request.resume();
}

/**
 * Answer the login window.
 * @param options the login and the guard
 * @param request the request, which has passed the guard
 * @param response the response
 * @param session the session of the request, null without one
 */
async function answerLogin(
  options: HttpOptions,
  request: IncomingMessage,
  response: ServerResponse,
  session: string | null,
): Promise<void> {
  const body = await readJsonBody(request, MAX_LOGIN_BODY_BYTES);
  if (!body.ok) {
    refuseUnread(request, response, body.status, "invalidBody");
    return;
  }
  const secure = options.guard.isSecure(request.headers);
  const answer = await options.login.answer(body.value, session, secure);
  sendJson(
    response,
    answer.status,
    answer.body,
    answer.cookie === undefined ? {} : { "Set-Cookie": answer.cookie },
  );
}

/**
 * Answer a request that changes something: the checks, the session, the body, then the route.
 * @param options the routes and the guard
 * @param request the request
 * @param response the response
 * @param pathname the path without the prefix
 * @param session the session of the request, null without one
 * @param requests the log of the requests
 * @param imports whether a file is being imported: one at a time, or the large bodies would fill the memory
 * @param imports.running true while one is
 */
async function answerChange(
  options: HttpOptions,
  request: IncomingMessage,
  response: ServerResponse,
  pathname: string,
  session: string | null,
  requests: RequestLog,
  imports: { running: boolean },
): Promise<void> {
  const verdict = options.guard.checkChange(request.headers);
  if (!verdict.ok) {
    requests.refused(verdict.reason);
    sendJson(response, verdict.status, { ok: false, error: "refused", reason: verdict.reason });
    return;
  }
  if (pathname === LOGIN_PATH) {
    await answerLogin(options, request, response, session);
    return;
  }
  if (session === null) {
    refuseUnread(request, response, 401, "loginRequired");
    return;
  }
  options.login.use(session);
  if (pathname !== IMPORT_PATH) {
    await answerBody(options, request, response, pathname, MAX_BODY_BYTES);
    return;
  }
  if (imports.running) {
    refuseUnread(request, response, 503, "busy");
    return;
  }
  imports.running = true;
  try {
    await answerBody(options, request, response, pathname, MAX_IMPORT_BODY_BYTES);
  } finally {
    imports.running = false;
  }
}

/**
 * Read the body of a checked request and answer it with its route.
 * @param options the routes
 * @param request the request
 * @param response the response
 * @param pathname the path without the prefix
 * @param limit the largest body in bytes
 */
async function answerBody(
  options: HttpOptions,
  request: IncomingMessage,
  response: ServerResponse,
  pathname: string,
  limit: number,
): Promise<void> {
  const body = await readJsonBody(request, limit);
  if (!body.ok) {
    refuseUnread(request, response, body.status, "invalidBody");
    return;
  }
  const { routes } = options;
  const result = isChangePath(pathname)
    ? await routes[CHANGE_ROUTES[pathname]](body.value)
    : await routes.call(CHANNEL_PATH.exec(pathname)?.[1] as string, body.value);
  sendJson(response, result.status, result.body);
}

/**
 * Create the request handler.
 * @param options the routes, the guard, the login and the path prefix
 * @returns the handler
 */
export function createRequestHandler(options: HttpOptions): RequestHandler {
  const { routes, guard, login, basePath } = options;
  const requests = createRequestLog(options.log);
  const imports = { running: false };
  const answer: RequestHandler = (request, response) => {
    const host = guard.checkHost(request.headers);
    if (!host.ok) {
      requests.refused(host.reason);
      sendText(response, host.status, HOST_REFUSED_TEXT);
      return;
    }
    // Node accepts targets that are no valid URL (`GET //`): refuse them instead of throwing.
    const target = URL.parse(request.url ?? "/", "http://localhost");
    if (target === null) {
      sendText(response, 400, "Bad request\n");
      return;
    }
    let pathname = target.pathname;
    if (basePath !== "" && pathname === basePath) {
      // The relative addresses of the page need the slash.
      sendText(response, 308, "", { Location: `${basePath}/` });
      return;
    }
    if (basePath !== "" && pathname.startsWith(`${basePath}/`)) pathname = pathname.slice(basePath.length);
    const change = pathname === LOGIN_PATH || isChangePath(pathname) || CHANNEL_PATH.test(pathname);
    if (!change && !READ_PATHS.has(pathname)) {
      sendText(response, 404, "Not found\n");
      return;
    }
    // A request of node:http always has a method; the type allows none.
    const method = String(request.method);
    const apiRead = API_READ_PATHS.has(pathname);
    const allowed = change ? "POST" : apiRead ? "GET" : "GET, HEAD";
    if (!allowed.split(", ").includes(method)) {
      sendText(response, 405, "Method not allowed\n", { Allow: allowed });
      return;
    }
    const site = apiRead ? guard.checkFetchSite(request.headers) : null;
    if (site !== null && !site.ok) {
      requests.refused(site.reason);
      sendJson(response, site.status, { ok: false, error: "refused", reason: site.reason });
      return;
    }
    const session = login.sessionOf(request.headers.cookie);
    if (change) {
      void answerChange(options, request, response, pathname, session, requests, imports).catch(
        (error: unknown) => {
          requests.failed(pathname, error);
          sendJson(response, 500, { ok: false, error: "failed" });
        },
      );
      return;
    }
    if (session === null && !OPEN_PATHS.has(pathname)) {
      sendJson(response, 401, { ok: false, error: "loginRequired" });
      return;
    }
    if (session !== null && pathname === "/") login.use(session);
    answerRead(routes, request, response, pathname, session, requests);
  };
  return (request, response) => {
    // An error thrown here would be an uncaught exception and end the process: one request must never do that.
    try {
      answer(request, response);
    } catch (error) {
      requests.failed("handler", error);
      if (response.headersSent) response.destroy();
      else sendText(response, 500, "Internal error\n");
    }
  };
}

/**
 * Start listening.
 * @param handler the request handler
 * @param port the port (0 picks a free one)
 * @param host the address to listen on (all addresses inside the container)
 * @returns the running server
 */
export function startHttpServer(
  handler: RequestHandler,
  port: number,
  host = "0.0.0.0",
): Promise<RunningHttpServer> {
  // A request must arrive within 30 s (the default is five minutes): the page sends a few kilobytes.
  const server = createServer({ requestTimeout: 30_000 }, handler);
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      // A TCP listener always has an AddressInfo (a string comes only from a Unix socket or pipe).
      const address = server.address() as AddressInfo;
      resolve({
        port: address.port,
        close: () =>
          new Promise<void>((done) => {
            server.close(() => done());
            server.closeAllConnections();
          }),
      });
    });
  });
}
