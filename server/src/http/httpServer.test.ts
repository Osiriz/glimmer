import { EventEmitter } from "node:events";
import { request } from "node:http";
import { connect } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CALENDAR_FILE_MAX_BYTES } from "../../../src/sources/calendar/model";
import type { LoginAnswer } from "../auth/pageLogin";
import type { ApiResult } from "./apiRegistrar";
import { EventHub, MAX_LISTENERS } from "./eventHub";
import {
  createRequestHandler,
  MAX_BODY_BYTES,
  MAX_IMPORT_BODY_BYTES,
  MAX_LOGIN_BODY_BYTES,
  PAGE_CSP,
  startHttpServer,
} from "./httpServer";
import type { HttpRoutes, RunningHttpServer } from "./httpServer";
import { RequestGuard } from "./requestGuard";
import type { GuardConfig } from "./requestGuard";
import { eventually } from "../testUtils";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
let preview: Uint8Array | null = PNG;
let diagnostics: () => Promise<string> = async () => '{"kernel":"6.12"}\n';
let state: () => Promise<unknown> = async () => ({ version: "1.2.3" });
const updateSettings = vi.fn(async (patch: unknown) => ({ status: 200, body: { ok: true, patch } }));
const setRetention = vi.fn((body: unknown) => ({ status: 200, body: { ok: true, body } }));
const update = vi.fn(async (body: unknown) => ({ status: 200, body: { ok: true, body } }));
const websiteSetup = vi.fn(async (body: unknown) => ({ status: 200, body: { ok: true, body } }));
const setEditor = vi.fn(() => ({ status: 200, body: { ok: true } }));
const call = vi.fn(async (channel: string, body: unknown): Promise<ApiResult> => ({
  status: 200,
  body: { ok: true, channel, body },
}));
const ASSETS = {
  html: "<!doctype html><title>page</title>",
  script: "window.page = 1;",
  styles: "body {}",
  loginHtml: "<!doctype html><title>login</title>",
  loginScript: "window.login = 1;",
};
/** Who the login says a request comes from; null: nobody is logged in. */
let session: string | null = "session-1";
const login = {
  sessionOf: vi.fn((_cookies: string | undefined) => session),
  use: vi.fn(),
  answer: vi.fn(async (body: unknown, _session: string | null, _secure: boolean): Promise<LoginAnswer> => ({
    status: 200,
    body: { ok: true, body },
  })),
};
const log = { warn: vi.fn(), error: vi.fn() };
let events = new EventHub();
let server: RunningHttpServer | null = null;

/** @returns routes over the test doubles */
function routes(): HttpRoutes {
  return {
    assets: ASSETS,
    preview: () => preview,
    diagnostics: () => diagnostics(),
    report: () => "the report\n",
    issueUrl: () => "https://github.com/Osiriz/glimmer/issues/new?template=bug_report.yml",
    state: () => state(),
    updateSettings,
    setRetention,
    update,
    websiteSetup,
    setEditor,
    ownCard: vi.fn(),
    call,
    events,
  };
}

afterEach(async () => {
  events.close();
  events = new EventHub();
  await server?.close();
  server = null;
  session = "session-1";
  login.sessionOf.mockClear();
  login.use.mockClear();
  login.answer.mockClear();
  preview = PNG;
  diagnostics = async () => '{"kernel":"6.12"}\n';
  state = async () => ({ version: "1.2.3" });
  log.warn.mockClear();
  log.error.mockClear();
  updateSettings.mockClear();
  setRetention.mockClear();
  update.mockClear();
  websiteSetup.mockClear();
  call.mockClear();
});

/** One answer. */
interface Answer {
  readonly status: number;
  readonly headers: Record<string, string | string[] | undefined>;
  readonly text: string;
}

/**
 * Start a server on a free loopback port.
 * @param guard what differs in the guard
 * @param basePath the path prefix
 * @returns its port
 */
async function start(guard: Partial<GuardConfig> = {}, basePath = ""): Promise<number> {
  const handler = createRequestHandler({
    log,
    login,
    routes: routes(),
    guard: new RequestGuard({ allowedHosts: [], trustProxy: false, ...guard }),
    basePath,
  });
  server = await startHttpServer(handler, 0, "127.0.0.1");
  return server.port;
}

/**
 * Send a request with exactly the headers given (fetch would not let a test set `Host`).
 * @param port the server's port
 * @param method the method
 * @param path the path
 * @param headers the headers
 * @param body the body
 * @returns the answer
 */
function send(
  port: number,
  method: string,
  path: string,
  headers: Record<string, string> = {},
  body?: string | Buffer,
): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const outgoing = request({ host: "127.0.0.1", port, method, path, headers }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () =>
        resolve({
          status: response.statusCode ?? 0,
          headers: response.headers,
          text: Buffer.concat(chunks).toString(),
        }),
      );
    });
    outgoing.on("error", reject);
    outgoing.end(body);
  });
}

/**
 * A JSON POST like the page sends.
 * @param port the server's port
 * @param path the path
 * @param body the JSON text
 * @param headers more or different headers
 * @returns the answer
 */
function post(
  port: number,
  path: string,
  body: string,
  headers: Record<string, string> = {},
): Promise<Answer> {
  return send(port, "POST", path, { "Content-Type": "application/json", ...headers }, body);
}

describe("reading", () => {
  it("answers the health check with the report as JSON", async () => {
    const port = await start();
    const answer = await send(port, "GET", "/healthz");
    expect(answer.status).toBe(200);
    expect(answer.headers["content-type"]).toMatch(/^application\/json/);
    expect(answer.headers["cache-control"]).toBe("no-store");
    expect(answer.headers["x-content-type-options"]).toBe("nosniff");
    expect(answer.headers["cross-origin-resource-policy"]).toBe("same-origin");
    expect(JSON.parse(answer.text)).toEqual({ status: "ok" });
  });

  it("answers HEAD without a body and ignores a query", async () => {
    const port = await start();
    const answer = await send(port, "HEAD", "/healthz?x=1");
    expect(answer.status).toBe(200);
    expect(answer.text).toBe("");
  });

  it("serves the page under a policy that allows no inline code and no other origin", async () => {
    const port = await start();
    const answer = await send(port, "GET", "/");
    expect(answer.status).toBe(200);
    expect(answer.headers["content-type"]).toMatch(/^text\/html/);
    expect(answer.headers["content-security-policy"]).toBe(PAGE_CSP);
    expect(answer.headers["referrer-policy"]).toBe("no-referrer");
    expect(answer.text).toBe(ASSETS.html);
    expect(PAGE_CSP).toContain("script-src 'self'");
    expect(PAGE_CSP).not.toContain("unsafe");
    expect(PAGE_CSP).toContain("default-src 'none'");
  });

  it("serves the script and the styles of the page", async () => {
    const port = await start();
    const script = await send(port, "GET", "/web.js");
    expect(script.headers["content-type"]).toMatch(/^text\/javascript/);
    expect(script.text).toBe(ASSETS.script);
    const styles = await send(port, "GET", "/web.css");
    expect(styles.headers["content-type"]).toMatch(/^text\/css/);
    expect(styles.text).toBe(ASSETS.styles);
    const wrongMethod = await send(port, "POST", "/web.js");
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.text).not.toBe("");
  });

  it("serves the preview as PNG, and 404 before the first picture", async () => {
    const port = await start();
    expect((await send(port, "GET", "/preview.png")).headers["content-type"]).toBe("image/png");
    preview = null;
    expect((await send(port, "GET", "/preview.png")).status).toBe(404);
  });

  it("serves the diagnostics as a JSON download, and 500 when they fail", async () => {
    const port = await start();
    const answer = await send(port, "GET", "/api/diagnostics");
    expect(answer.headers["content-disposition"]).toMatch(/^attachment/);
    expect(JSON.parse(answer.text)).toEqual({ kernel: "6.12" });
    diagnostics = () => Promise.reject(new Error("EIO"));
    const failed = await send(port, "GET", "/api/diagnostics");
    expect(failed.status).toBe(500);
    expect(log.error).toHaveBeenCalledTimes(1);
    expect(failed.text).not.toBe("");
  });

  it("serves the state as JSON, and 500 when it cannot be read", async () => {
    const port = await start();
    const answer = await send(port, "GET", "/api/state");
    expect(answer.headers["content-type"]).toMatch(/^application\/json/);
    expect(JSON.parse(answer.text)).toEqual({ version: "1.2.3" });
    state = () => Promise.reject(new Error("boom"));
    const failed = await send(port, "GET", "/api/state");
    expect(failed.status).toBe(500);
    expect(log.error).toHaveBeenCalledTimes(1);
    expect(failed.text).not.toBe("");
    expect(failed.text).not.toContain("boom");
  });

  it.each(["/healthz/", "/index.html", "/api/anything", "/api/steam", "/api/steam:", "/%2e%2e/etc/passwd"])(
    "answers 404 for %s",
    async (pathname) => {
      const port = await start();
      const answer = await send(port, "GET", pathname);
      expect(answer.status).toBe(404);
      expect(answer.headers["content-type"]).toMatch(/^text\/plain/);
      expect(answer.text).not.toBe("");
    },
  );

  it.each([
    ["HEAD", undefined],
    ["GET", ASSETS.html],
  ])("hands %s the body %j to the response", (method, expected) => {
    const ended: unknown[] = [];
    const handler = createRequestHandler({
      log,
      login,
      routes: routes(),
      guard: new RequestGuard({ allowedHosts: [], trustProxy: false }),
      basePath: "",
    });
    handler(
      { method, url: "/", headers: { host: "localhost" } } as unknown as Parameters<typeof handler>[0],
      {
        writeHead: () => undefined,
        end: (body?: unknown) => {
          ended.push(body);
        },
      } as unknown as Parameters<typeof handler>[1],
    );
    expect(ended).toEqual([expected]);
  });

  it("treats a request without a URL as the root", () => {
    const written: { status?: number } = {};
    const handler = createRequestHandler({
      log,
      login,
      routes: routes(),
      guard: new RequestGuard({ allowedHosts: [], trustProxy: false }),
      basePath: "",
    });
    handler(
      { method: "GET", headers: { host: "localhost" } } as unknown as Parameters<typeof handler>[0],
      {
        writeHead: (status: number) => {
          written.status = status;
        },
        end: () => undefined,
      } as unknown as Parameters<typeof handler>[1],
    );
    expect(written.status).toBe(200);
  });
});

describe("somebody who is not logged in", () => {
  it("gets the login window instead of the page, and its files", async () => {
    const port = await start();
    session = null;
    const answer = await send(port, "GET", "/", { Cookie: "a=b" });
    expect(answer.status).toBe(200);
    expect(answer.text).toBe(ASSETS.loginHtml);
    expect(answer.headers["content-security-policy"]).toBe(PAGE_CSP);
    expect(login.sessionOf).toHaveBeenLastCalledWith("a=b");
    expect(login.use).not.toHaveBeenCalled();
    const script = await send(port, "GET", "/login.js");
    expect(script.headers["content-type"]).toMatch(/^text\/javascript/);
    expect(script.text).toBe(ASSETS.loginScript);
    expect((await send(port, "GET", "/web.css")).text).toBe(ASSETS.styles);
    expect((await send(port, "GET", "/healthz")).status).toBe(200);
  });

  it.each(["/web.js", "/preview.png", "/api/state", "/api/events", "/api/diagnostics", "/api/report"])(
    "gets nothing of %s",
    async (path) => {
      const port = await start();
      session = null;
      const answer = await send(port, "GET", path);
      expect(answer.status).toBe(401);
      expect(JSON.parse(answer.text)).toEqual({ ok: false, error: "loginRequired" });
      expect(events.size).toBe(0);
    },
  );

  it.each([
    "/api/settings",
    "/api/retention",
    "/api/update",
    "/api/website-setup",
    "/api/steam:saveSecret",
    "/api/calendar:import",
  ])("changes nothing through %s, whose body is not even read", async (path) => {
    session = null;
    const { incoming, answered } = fakeChange(path);
    await eventually(() => expect(answered.status).toBe(401));
    expect(JSON.parse(answered.body ?? "")).toEqual({ ok: false, error: "loginRequired" });
    expect(answered.headers?.Connection).toBe("close");
    expect(incoming.resume).toHaveBeenCalledTimes(1);
    expect(incoming.listenerCount("data")).toBe(0);
    for (const route of [updateSettings, setRetention, update, websiteSetup, call])
      expect(route).not.toHaveBeenCalled();
    expect(login.use).not.toHaveBeenCalled();
  });
});

describe("somebody who is logged in", () => {
  it("keeps the login alive by opening the page and by changes, not by what the page reads on its own", async () => {
    const port = await start();
    for (const path of ["/api/state", "/preview.png", "/web.js", "/healthz"]) await send(port, "GET", path);
    expect(login.use).not.toHaveBeenCalled();
    await send(port, "GET", "/");
    expect(login.use.mock.calls).toEqual([["session-1"]]);
    await post(port, "/api/settings", "{}");
    await post(port, "/api/weather:search", '["x"]');
    expect(login.use).toHaveBeenCalledTimes(3);
  });

  it("listens under the login, so that its end ends the live updates", async () => {
    const port = await start();
    const stream = await listen(port, "/api/events");
    events.endSession("session-1");
    expect(events.size).toBe(0);
    stream.close();
  });
});

describe("the login route", () => {
  it("hands the request to the login and its cookie to the browser", async () => {
    const port = await start();
    session = null;
    login.answer.mockResolvedValueOnce({ status: 200, body: { ok: true }, cookie: "glimmer=1; HttpOnly" });
    const answer = await post(port, "/login", '{"action":"login","pin":"4711"}');
    expect(answer.status).toBe(200);
    expect(answer.headers["set-cookie"]).toEqual(["glimmer=1; HttpOnly"]);
    expect(login.answer).toHaveBeenCalledWith({ action: "login", pin: "4711" }, null, false);
    login.answer.mockResolvedValueOnce({ status: 403, body: { ok: false, error: "wrongPin" } });
    const refused = await post(port, "/login", "{}");
    expect(refused.status).toBe(403);
    expect(refused.headers["set-cookie"]).toBeUndefined();
    expect(JSON.parse(refused.text)).toEqual({ ok: false, error: "wrongPin" });
  });

  it("tells the login the session, and whether the page was opened over HTTPS", async () => {
    const port = await start({ publicUrl: "https://glimmer.example.org" }, "/glimmer");
    await post(port, "/glimmer/login", "{}", { Origin: "https://glimmer.example.org" });
    expect(login.answer).toHaveBeenLastCalledWith({}, "session-1", true);
    await post(port, "/login", "{}", { Origin: `http://127.0.0.1:${port}` });
    expect(login.answer).toHaveBeenLastCalledWith({}, "session-1", false);
  });

  it("passes the same checks as every change", async () => {
    const port = await start();
    expect((await send(port, "GET", "/login")).status).toBe(405);
    expect((await post(port, "/login", "{}", { Origin: "http://evil.example" })).status).toBe(403);
    expect((await post(port, "/login", "{}", { "Sec-Fetch-Site": "cross-site" })).status).toBe(403);
    expect((await send(port, "POST", "/login", { "Content-Type": "text/plain" }, "{}")).status).toBe(415);
    const refused = await post(port, "/login", "{ nope");
    expect(refused.status).toBe(400);
    expect(JSON.parse(refused.text)).toEqual({ ok: false, error: "invalidBody" });
    expect(login.answer).not.toHaveBeenCalled();
  });

  it("takes a small body only", async () => {
    const port = await start();
    expect((await post(port, "/login", `"${"x".repeat(MAX_LOGIN_BODY_BYTES - 2)}"`)).status).toBe(200);
    expect((await post(port, "/login", `"${"x".repeat(MAX_LOGIN_BODY_BYTES - 1)}"`)).status).toBe(413);
    expect(login.answer).toHaveBeenCalledTimes(1);
  });
});

/**
 * Run a change request over fakes, so that the events of the body can be driven by hand.
 * @param url the path
 * @returns the request, what the response got, and the resume spy
 */
function fakeChange(url = "/api/settings") {
  const incoming = Object.assign(new EventEmitter(), {
    method: "POST",
    url,
    headers: { host: "localhost", "content-type": "application/json" },
    resume: vi.fn(),
  });
  const answered: { status?: number; headers?: Record<string, string>; body?: string } = {};
  const outgoing = {
    writeHead: (status: number, headers: Record<string, string>) => {
      answered.status = status;
      answered.headers = headers;
    },
    end: (body: string) => {
      answered.body = body;
    },
  };
  const handler = createRequestHandler({
    log,
    login,
    routes: routes(),
    guard: new RequestGuard({ allowedHosts: [], trustProxy: false }),
    basePath: "",
  });
  handler(
    incoming as unknown as Parameters<typeof handler>[0],
    outgoing as unknown as Parameters<typeof handler>[1],
  );
  return { incoming, answered };
}

describe("a request that breaks off or is refused while its body is read", () => {
  it("answers 400 when the request fails", async () => {
    const { incoming, answered } = fakeChange();
    incoming.emit("error", new Error("aborted"));
    await eventually(() => expect(answered.status).toBe(400));
    expect(JSON.parse(answered.body ?? "")).toEqual({ ok: false, error: "invalidBody" });
    expect(updateSettings).not.toHaveBeenCalled();
  });

  it("reads and drops the rest of a refused body, and ends the connection after the answer", async () => {
    const { incoming, answered } = fakeChange();
    incoming.emit("data", Buffer.from("{ nope"));
    incoming.emit("end");
    await eventually(() => expect(answered.status).toBe(400));
    expect(answered.headers?.Connection).toBe("close");
    expect(incoming.resume).toHaveBeenCalledTimes(1);
  });
});

describe("the host check", () => {
  it("accepts an IP literal as Host, with and without a port, and localhost", async () => {
    const port = await start();
    for (const host of [
      "127.0.0.1",
      `127.0.0.1:${port}`,
      "192.168.1.5:8080",
      "[::1]:8080",
      "localhost",
      `localhost:${port}`,
    ]) {
      expect((await send(port, "GET", "/healthz", { Host: host })).status).toBe(200);
    }
  });

  it("refuses a foreign Host everywhere and names ALLOWED_HOSTS", async () => {
    const port = await start();
    for (const path of ["/healthz", "/", "/preview.png", "/api/state", "/api/events", "/api/diagnostics"]) {
      const answer = await send(port, "GET", path, { Host: "evil.example" });
      expect(answer.status).toBe(403);
      expect(answer.text).toContain("ALLOWED_HOSTS");
      expect(answer.text).toContain("PUBLIC_URL");
    }
    const changed = await post(port, "/api/settings", "{}", { Host: "evil.example" });
    expect(changed.status).toBe(403);
    expect(updateSettings).not.toHaveBeenCalled();
  });

  it("accepts a name of ALLOWED_HOSTS", async () => {
    const port = await start({ allowedHosts: ["tower.local"] });
    expect((await send(port, "GET", "/healthz", { Host: "tower.local:8080" })).status).toBe(200);
  });
});

describe("changing", () => {
  it("saves settings from a JSON POST of the page", async () => {
    const port = await start();
    const answer = await post(port, "/api/settings", '{"brightness":30}', {
      Origin: `http://127.0.0.1:${port}`,
      Host: `127.0.0.1:${port}`,
      "Sec-Fetch-Site": "same-origin",
    });
    expect(answer.status).toBe(200);
    expect(JSON.parse(answer.text)).toEqual({ ok: true, patch: { brightness: 30 } });
    expect(updateSettings).toHaveBeenCalledWith({ brightness: 30 });
  });

  it("hands a channel call to the routes with its name and its arguments", async () => {
    const port = await start();
    const answer = await post(port, "/api/weather:search", '["Berlin"]');
    expect(JSON.parse(answer.text)).toEqual({ ok: true, channel: "weather:search", body: ["Berlin"] });
  });

  it("passes the status the routes choose on", async () => {
    const port = await start();
    call.mockResolvedValueOnce({ status: 404, body: { ok: false, error: "unknownChannel" } });
    expect((await post(port, "/api/steam:start", "[]")).status).toBe(404);
  });

  it.each([
    ["text/plain", 415],
    ["application/x-www-form-urlencoded", 415],
    ["multipart/form-data; boundary=x", 415],
  ])("refuses the content type %s", async (type, status) => {
    const port = await start();
    const answer = await send(port, "POST", "/api/settings", { "Content-Type": type }, "brightness=30");
    expect(answer.status).toBe(status);
    expect(updateSettings).not.toHaveBeenCalled();
  });

  it("refuses a request without a content type", async () => {
    const port = await start();
    expect((await send(port, "POST", "/api/settings", {}, "{}")).status).toBe(415);
  });

  it.each([
    ["a foreign Origin", { Origin: "http://evil.example" }],
    ["the Origin null", { Origin: "null" }],
    ["a cross-site request", { "Sec-Fetch-Site": "cross-site" }],
  ])("refuses %s", async (_name, headers) => {
    const port = await start();
    const answer = await post(port, "/api/settings", '{"brightness":1}', headers);
    expect(answer.status).toBe(403);
    expect(JSON.parse(answer.text)).toMatchObject({ ok: false, error: "refused" });
    expect(updateSettings).not.toHaveBeenCalled();
    const channel = await post(port, "/api/steam:saveSecret", '["x"]', headers);
    expect(channel.status).toBe(403);
    expect(call).not.toHaveBeenCalled();
  });

  it("answers 400 for a body that is not JSON", async () => {
    const port = await start();
    const answer = await post(port, "/api/settings", "{ nope");
    expect(answer.status).toBe(400);
    expect(JSON.parse(answer.text)).toEqual({ ok: false, error: "invalidBody" });
  });

  it("answers 413 for a body above the limit, declared or not, and ends the connection", async () => {
    const port = await start();
    /**
     * Start an oversized request, leave it unfinished and read the answer's head. The server has then read all that was
     * sent when it closes the connection; unread bytes would turn the close into a reset that can swallow the answer.
     * @param body what is sent before the answer (none: only the headers)
     * @param declared the Content-Length to announce (none: the body is sent in chunks)
     * @param path where it goes
     * @returns the status and the Connection header
     */
    const sendOversized = (body: string, declared?: number, path = "/api/settings") =>
      new Promise<{ status: number; connection: string | undefined }>((resolve, reject) => {
        const outgoing = request(
          {
            host: "127.0.0.1",
            port,
            method: "POST",
            path,
            headers: { "Content-Type": "application/json" },
          },
          (response) => {
            resolve({ status: response.statusCode ?? 0, connection: response.headers.connection });
            outgoing.destroy();
          },
        );
        outgoing.on("error", reject);
        if (declared !== undefined) outgoing.setHeader("Content-Length", declared);
        if (body === "") outgoing.flushHeaders();
        else outgoing.write(body);
      });
    const refused = { status: 413, connection: "close" };
    expect(await sendOversized("", MAX_BODY_BYTES + 1)).toEqual(refused);
    expect(await sendOversized("x".repeat(MAX_BODY_BYTES + 1))).toEqual(refused);
    // Only an imported file may be larger; the other channels of the calendar may not.
    expect(await sendOversized("", MAX_BODY_BYTES + 1, "/api/calendar:add")).toEqual(refused);
    const file = "/api/calendar:import";
    expect(await sendOversized("", MAX_IMPORT_BODY_BYTES + 1, file)).toEqual(refused);
    expect(await sendOversized("x".repeat(MAX_IMPORT_BODY_BYTES + 1), undefined, file)).toEqual(refused);
    expect(updateSettings).not.toHaveBeenCalled();
    expect(call).not.toHaveBeenCalled();
  });

  it("answers 400 when the request breaks off", async () => {
    const port = await start();
    const outcome = await new Promise<string>((resolve) => {
      const outgoing = request(
        {
          host: "127.0.0.1",
          port,
          method: "POST",
          path: "/api/settings",
          headers: { "Content-Type": "application/json", "Content-Length": "100" },
        },
        () => resolve("answered"),
      );
      outgoing.on("error", () => resolve("broken"));
      outgoing.write("{");
      setTimeout(() => outgoing.destroy(), 20);
    });
    expect(outcome).toBe("broken");
    expect(updateSettings).not.toHaveBeenCalled();
  });

  it("answers 500 when a route fails", async () => {
    const port = await start();
    updateSettings.mockRejectedValueOnce(new Error("boom"));
    const answer = await post(port, "/api/settings", "{}");
    expect(answer.status).toBe(500);
    expect(answer.text).not.toContain("boom");
    expect(JSON.parse(answer.text)).toEqual({ ok: false, error: "failed" });
    // The log has the route and the cause, once however often it fails, and no path of a system error.
    updateSettings.mockRejectedValueOnce(new Error("boom"));
    await post(port, "/api/settings", "{}");
    expect(log.error).toHaveBeenCalledTimes(1);
    expect(log.error).toHaveBeenCalledWith(expect.stringMatching(/\/api\/settings.*boom/));
    updateSettings.mockRejectedValueOnce(new Error("EACCES: permission denied, unlink '/data/x.bin'"));
    await post(port, "/api/settings", "{}");
    expect(log.error).toHaveBeenLastCalledWith(expect.stringContaining("EACCES"));
    expect(log.error).not.toHaveBeenLastCalledWith(expect.stringContaining("/data"));
  });

  it("logs why it refuses requests, once per reason and without what the client sent", async () => {
    const port = await start();
    const headers = { "Content-Type": "application/json" };
    for (let i = 0; i < 2; i++) {
      await send(port, "GET", "/", { Host: "evil.example" });
      await send(port, "POST", "/api/settings", { ...headers, Origin: "http://evil.example" }, "{}");
      await send(port, "GET", "/api/state", { "Sec-Fetch-Site": "cross-site" });
    }
    const lines = log.warn.mock.calls.map(([line]) => String(line));
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain("ALLOWED_HOSTS");
    expect(lines[1]).toContain("PUBLIC_URL");
    expect(lines.join()).not.toContain("evil");
  });

  it("takes a body of exactly the limit", async () => {
    const port = await start();
    const body = `["${"x".repeat(MAX_BODY_BYTES - 4)}"]`;
    expect(Buffer.byteLength(body)).toBe(MAX_BODY_BYTES);
    expect((await post(port, "/api/settings", body)).status).toBe(200);
    expect(updateSettings).toHaveBeenCalledTimes(1);
  });

  it("takes a calendar file up to its own limit, but not from another page", async () => {
    const port = await start();
    expect(MAX_IMPORT_BODY_BYTES).toBeGreaterThan(2 * CALENDAR_FILE_MAX_BYTES);
    const body = `["${"x".repeat(MAX_IMPORT_BODY_BYTES - 4)}"]`;
    expect(Buffer.byteLength(body)).toBe(MAX_IMPORT_BODY_BYTES);
    expect((await post(port, "/api/calendar:import", body)).status).toBe(200);
    expect(call).toHaveBeenCalledTimes(1);
    const foreign = await post(port, "/api/calendar:import", "[]", { Origin: "http://evil.example" });
    expect(foreign.status).toBe(403);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("takes one calendar file at a time, and the next one after it, also after a failure", async () => {
    const port = await start();
    let fail!: (error: Error) => void;
    call.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
    );
    const first = post(port, "/api/calendar:import", "[]");
    await eventually(() => expect(call).toHaveBeenCalledTimes(1));
    const second = await post(port, "/api/calendar:import", "[]");
    expect(second.status).toBe(503);
    expect(JSON.parse(second.text)).toEqual({ ok: false, error: "busy" });
    expect((await post(port, "/api/calendar:add", "[]")).status).toBe(200);
    fail(new Error("boom"));
    expect((await first).status).toBe(500);
    expect((await post(port, "/api/calendar:import", "[]")).status).toBe(200);
  });

  it("answers 413 at once for a declared length above the limit, without waiting for the body", async () => {
    const port = await start();
    const status = await new Promise<number>((resolve, reject) => {
      const outgoing = request(
        {
          host: "127.0.0.1",
          port,
          method: "POST",
          path: "/api/settings",
          headers: { "Content-Type": "application/json", "Content-Length": String(MAX_BODY_BYTES + 1) },
        },
        (response) => {
          resolve(response.statusCode ?? 0);
          outgoing.destroy();
        },
      );
      outgoing.on("error", (error) => {
        if ((error as NodeJS.ErrnoException).code !== "ECONNRESET") reject(error);
      });
      outgoing.write("x");
    });
    expect(status).toBe(413);
    expect(updateSettings).not.toHaveBeenCalled();
  });

  it.each(["/other/api/steam:saveSecret", "/api/steam:saveSecret/more", "/api/steam:saveSecret/"])(
    "does not take %s for a channel",
    async (path) => {
      const port = await start();
      const answer = await post(port, path, '["x"]');
      expect(answer.status).toBe(404);
      expect(call).not.toHaveBeenCalled();
    },
  );

  it("sends the same protective headers with every kind of answer", async () => {
    const port = await start();
    const answers = [
      await send(port, "GET", "/nothing"),
      await send(port, "GET", "/healthz", { Host: "evil.example" }),
      await post(port, "/api/settings", "{ nope"),
      await post(port, "/api/settings", "{}", { Origin: "http://evil.example" }),
    ];
    for (const answer of answers) {
      expect(answer.headers["cache-control"]).toBe("no-store");
      expect(answer.headers["x-content-type-options"]).toBe("nosniff");
    }
    expect(answers[2]?.headers["content-type"]).toMatch(/^application\/json/);
    expect(answers[3]?.headers["content-type"]).toMatch(/^application\/json/);
    const download = await send(port, "GET", "/api/diagnostics");
    expect(download.headers["content-type"]).toMatch(/^application\/json/);
    expect(download.headers["cache-control"]).toBe("no-store");
  });

  it("hands a run against image retention to its route", async () => {
    const port = await start();
    const answer = await post(port, "/api/retention", '{"running":true}');
    expect(answer.status).toBe(200);
    expect(setRetention).toHaveBeenCalledWith({ running: true });
    expect(updateSettings).not.toHaveBeenCalled();
    expect(call).not.toHaveBeenCalled();
  });

  it("answers the problem report as text", async () => {
    const answer = await send(await start(), "GET", "/api/report");
    expect(answer).toMatchObject({ status: 200, text: "the report\n" });
    expect(answer.headers["x-issue-url"]).toContain("/issues/new?template=");
    expect(answer.headers["content-type"]).toMatch(/^text\/plain/);
    expect(answer.headers["cache-control"]).toBe("no-store");
  });

  it("hands the update check to its route", async () => {
    const port = await start();
    expect((await post(port, "/api/update", '{"check":true}')).status).toBe(200);
    expect(update).toHaveBeenCalledWith({ check: true });
    expect(call).not.toHaveBeenCalled();
  });

  it("hands the setup of the webpage to its route", async () => {
    const port = await start();
    expect((await post(port, "/api/website-setup", '{"action":"open"}')).status).toBe(200);
    expect(websiteSetup).toHaveBeenCalledWith({ action: "open" });
    expect(call).not.toHaveBeenCalled();
  });

  it.each([
    "/api/settings",
    "/api/retention",
    "/api/update",
    "/api/website-setup",
    "/api/steam:saveSecret",
    "/api/discord:guilds",
  ])("refuses a GET to %s: no link or image can change anything", async (path) => {
    const port = await start();
    const answer = await send(port, "GET", path);
    expect(answer.status).toBe(405);
    expect(answer.headers.allow).toBe("POST");
    expect(updateSettings).not.toHaveBeenCalled();
    expect(setRetention).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(websiteSetup).not.toHaveBeenCalled();
    expect(call).not.toHaveBeenCalled();
  });

  it.each([
    ["/healthz", "GET, HEAD"],
    ["/", "GET, HEAD"],
    ["/preview.png", "GET, HEAD"],
    ["/api/state", "GET"],
    ["/api/events", "GET"],
    ["/api/diagnostics", "GET"],
    ["/api/report", "GET"],
  ])("refuses a POST, PUT and DELETE to %s", async (path, allow) => {
    const port = await start();
    for (const method of ["POST", "PUT", "DELETE", "PATCH"]) {
      const answer = await send(port, method, path, { "Content-Type": "application/json" }, "{}");
      expect(answer.status).toBe(405);
      expect(answer.headers.allow).toBe(allow);
    }
  });

  it.each(["/api/state", "/api/events", "/api/diagnostics", "/api/report"])(
    "answers %s to GET only: a HEAD would build the answer or hold a place of the event stream",
    async (path) => {
      const port = await start();
      const answer = await send(port, "HEAD", path);
      expect(answer.status).toBe(405);
      expect(answer.headers.allow).toBe("GET");
      expect(events.size).toBe(0);
    },
  );

  it("refuses a read of the API from a foreign page, and lets the page and typed addresses through", async () => {
    const port = await start();
    for (const site of ["cross-site", "same-site"]) {
      const answer = await send(port, "GET", "/api/events", { "Sec-Fetch-Site": site });
      expect(answer.status).toBe(403);
      expect(JSON.parse(answer.text)).toEqual({ ok: false, error: "refused", reason: "fetchSite" });
    }
    expect(events.size).toBe(0);
    expect((await send(port, "GET", "/api/state", { "Sec-Fetch-Site": "same-origin" })).status).toBe(200);
    expect((await send(port, "GET", "/api/diagnostics", { "Sec-Fetch-Site": "none" })).status).toBe(200);
    // The preview may be shown by another page (a dashboard).
    expect((await send(port, "GET", "/preview.png", { "Sec-Fetch-Site": "cross-site" })).status).toBe(200);
  });

  it("refuses PUT and DELETE to a route that takes POST", async () => {
    const port = await start();
    for (const method of ["PUT", "DELETE"]) {
      expect(
        (await send(port, method, "/api/settings", { "Content-Type": "application/json" }, "{}")).status,
      ).toBe(405);
    }
  });
});

/**
 * Open the stream and read until the first chunk.
 * @param port the server's port
 * @param path the path
 * @returns the status, the headers and the first text
 */
function listen(port: number, path: string) {
  return new Promise<{
    status: number;
    headers: Record<string, string | string[] | undefined>;
    first: string;
    close: () => void;
  }>((resolve, reject) => {
    const outgoing = request({ host: "127.0.0.1", port, path }, (response) => {
      response.once("data", (chunk: Buffer) =>
        resolve({
          status: response.statusCode ?? 0,
          headers: response.headers,
          first: chunk.toString(),
          close: () => outgoing.destroy(),
        }),
      );
    });
    outgoing.on("error", reject);
    outgoing.end();
  });
}

describe("server-sent events", () => {
  it("streams with the headers a proxy needs, and delivers what is published", async () => {
    const port = await start();
    const stream = await listen(port, "/api/events");
    expect(stream.status).toBe(200);
    expect(stream.headers["content-type"]).toMatch(/^text\/event-stream/);
    expect(stream.headers["cache-control"]).toContain("no-cache");
    expect(stream.headers["x-accel-buffering"]).toBe("no");
    expect(stream.first).toBe("retry: 3000\n\n");
    expect(events.size).toBe(1);
    stream.close();
    for (let i = 0; i < 100 && events.size > 0; i++) await new Promise((resolve) => setTimeout(resolve, 5));
    expect(events.size).toBe(0);
  });

  it("answers 503 when too many pages listen, and logs that once", async () => {
    const port = await start();
    const open = [];
    for (let i = 0; i < MAX_LISTENERS; i++) open.push(await listen(port, "/api/events"));
    const refused = await send(port, "GET", "/api/events");
    expect(refused.status).toBe(503);
    expect(refused.text).not.toBe("");
    expect((await send(port, "GET", "/api/events")).status).toBe(503);
    expect(log.warn).toHaveBeenCalledTimes(1);
    for (const stream of open) stream.close();
  });
});

describe("behind a reverse proxy under a path prefix", () => {
  it("answers under the prefix and without it, and redirects the bare prefix", async () => {
    const port = await start({}, "/glimmer");
    expect((await send(port, "GET", "/glimmer/healthz")).status).toBe(200);
    expect((await send(port, "GET", "/healthz")).status).toBe(200);
    const bare = await send(port, "GET", "/glimmer");
    expect(bare.status).toBe(308);
    expect(bare.text).toBe("");
    expect(bare.headers.location).toBe("/glimmer/");
    expect((await send(port, "GET", "/glimmer/")).text).toBe(ASSETS.html);
    expect((await send(port, "GET", "/glimmerx/healthz")).status).toBe(404);
  });

  it("accepts a change under the prefix and the stream with the headers Nginx needs", async () => {
    const port = await start({}, "/glimmer");
    expect((await post(port, "/glimmer/api/settings", "{}")).status).toBe(200);
    expect((await post(port, "/glimmer/api/weather:search", '["x"]')).status).toBe(200);
    const stream = await new Promise<Record<string, string | string[] | undefined>>((resolve, reject) => {
      const outgoing = request({ host: "127.0.0.1", port, path: "/glimmer/api/events" }, (response) => {
        resolve(response.headers);
        outgoing.destroy();
      });
      outgoing.on("error", reject);
      outgoing.end();
    });
    expect(stream["x-accel-buffering"]).toBe("no");
    expect(stream["content-type"]).toMatch(/^text\/event-stream/);
  });

  it("takes the public name from PUBLIC_URL and the forwarded headers from a trusted proxy", async () => {
    const port = await start({ publicUrl: "https://glimmer.example.org", trustProxy: true }, "/glimmer");
    const answer = await post(port, "/glimmer/api/settings", "{}", {
      Host: "127.0.0.1:8080",
      "X-Forwarded-Host": "glimmer.example.org",
      "X-Forwarded-Proto": "https",
      Origin: "https://glimmer.example.org",
    });
    expect(answer.status).toBe(200);
  });
});

describe("the listener", () => {
  it("reports a port that is taken", async () => {
    const port = await start();
    const handler = createRequestHandler({
      log,
      login,
      routes: routes(),
      guard: new RequestGuard({ allowedHosts: [], trustProxy: false }),
      basePath: "",
    });
    await expect(startHttpServer(handler, port, "127.0.0.1")).rejects.toThrow();
  });

  it("stops although an event stream is still open", async () => {
    const port = await start();
    const stream = await listen(port, "/api/events");
    await (server as RunningHttpServer).close();
    server = null;
    stream.close();
  });

  it("closes open connections when it stops", async () => {
    const port = await start();
    await send(port, "GET", "/healthz");
    await (server as RunningHttpServer).close();
    server = null;
    await expect(send(port, "GET", "/healthz")).rejects.toThrow();
  });
});

// Sent over a plain socket: every HTTP client tidies the target up first.
const sendRaw = (port: number, target: string): Promise<string> =>
  new Promise((resolve, reject) => {
    let text = "";
    const socket = connect(port, "127.0.0.1", () =>
      socket.write(`GET ${target} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`),
    );
    socket.on("data", (chunk) => (text += String(chunk)));
    socket.on("close", () => resolve(text));
    socket.on("error", reject);
  });

// Runs the handler directly, with an error in the first thing it asks.
const failing = (response: object): void => {
  const guard = {
    checkHost: () => {
      throw new Error("broken");
    },
  } as unknown as RequestGuard;
  createRequestHandler({ log, login, routes: routes(), guard, basePath: "" })({} as never, response as never);
};

describe("a request that must not end the process", () => {
  it.each(["//", "///", "//[", "http://["])(
    "answers 400 to the target %s and keeps running",
    async (target) => {
      const port = await start();
      expect(await sendRaw(port, target)).toMatch(/^HTTP\/1\.1 400 /);
      expect(await sendRaw(port, "/healthz")).toMatch(/^HTTP\/1\.1 200 /);
    },
  );

  it("answers 500 when the handler throws", () => {
    const writeHead = vi.fn();
    failing({ headersSent: false, writeHead, end: vi.fn() });
    expect(writeHead.mock.calls[0]?.[0]).toBe(500);
    expect(log.error).toHaveBeenCalledWith(expect.stringContaining("broken"));
  });

  it("drops the connection when the answer had already begun", () => {
    const destroy = vi.fn();
    failing({ headersSent: true, destroy });
    expect(destroy).toHaveBeenCalledOnce();
  });
});
