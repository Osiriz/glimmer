import { describe, expect, it, vi } from "vitest";
import type { FetchInit, FetchLike, FetchResponse } from "../../../core/http";
import { BeszelApi, BeszelApiError, readSystemList } from "./api";
import type { BeszelSession, DetailRequest } from "./api";

/**
 * An answer; its body is served through arrayBuffer() only.
 * @param status the HTTP status
 * @param body the JSON
 * @returns the answer
 */
function jsonResponse(status: number, body: unknown = {}): FetchResponse {
  return {
    ok: status === 200,
    status,
    headers: { get: () => null },
    json: () => Promise.reject(new Error("json() must not be used")),
    arrayBuffer: async () => new TextEncoder().encode(JSON.stringify(body)).buffer as ArrayBuffer,
  };
}

const ORIGIN = "http://hub.example:8090";
const LOGIN = "me@example.test:pass:word";
const SYSTEMS = { items: [{ id: "s1", name: "homelab", status: "up" }] };
const EVERYTHING: DetailRequest = {
  stats: true,
  history: true,
  details: true,
  containers: true,
  smart: true,
};
const NOTHING: DetailRequest = {
  stats: false,
  history: false,
  details: false,
  containers: false,
  smart: false,
};

type Answer = FetchResponse | Error;

/**
 * A client whose network function answers with a table.
 * @param answers the answer per part of the address, the first match counts
 * @param token the token of an earlier login
 * @returns the client, its requests and its session
 */
function setup(answers: readonly (readonly [string, () => Answer])[], token: string | null = null) {
  const requests: { path: string; init: FetchInit }[] = [];
  const session: BeszelSession = { token };
  const fetchFn: FetchLike = (url, init) => {
    const path = decodeURIComponent(url.slice(ORIGIN.length)).replaceAll("+", " ");
    requests.push({ path, init });
    const answer = answers.find(([part]) => path.includes(part))?.[1]() ?? jsonResponse(500);
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  };
  const api = new BeszelApi(fetchFn, ORIGIN, LOGIN, new AbortController().signal, session);
  return { api, requests, session };
}

const ok = (body: unknown) => (): Answer => jsonResponse(200, body);
const code = (status: number, body?: unknown) => (): Answer => jsonResponse(status, body);
const signIn = ok({ token: "new" });

async function failure(promise: Promise<unknown>): Promise<BeszelApiError> {
  const error: unknown = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  if (!(error instanceof BeszelApiError)) throw new Error("expected a BeszelApiError");
  return error;
}

describe("the login", () => {
  it("posts the e-mail address and the password once and sends the token from then on", async () => {
    const { api, requests, session } = setup([
      ["auth-with-password", signIn],
      ["/systems/", ok(SYSTEMS)],
    ]);
    expect((await api.systems()).map(({ name }) => name)).toEqual(["homelab"]);
    await api.systems();
    expect(session.token).toBe("new");
    const [login, ...rest] = requests;
    expect(login!.init).toMatchObject({ method: "POST", redirect: "error" });
    expect(JSON.parse(login!.init.body!)).toEqual({ identity: "me@example.test", password: "pass:word" });
    expect(login!.init.headers).toEqual({
      Accept: "application/json",
      "User-Agent": "Glimmer",
      "Content-Type": "application/json",
    });
    expect(rest).toHaveLength(2);
    for (const { path, init } of rest) {
      expect(init).toMatchObject({ method: "GET", redirect: "error", headers: { Authorization: "new" } });
      expect(path).toContain("/api/collections/systems/records?");
    }
  });

  it("is repeated when the hub refuses the token", async () => {
    let refused = true;
    const { api, session, requests } = setup(
      [
        ["auth-with-password", signIn],
        [
          "/systems/",
          () => {
            if (!refused) return jsonResponse(200, SYSTEMS);
            refused = false;
            return jsonResponse(401);
          },
        ],
      ],
      "old",
    );
    expect(await api.systems()).toHaveLength(1);
    expect(session.token).toBe("new");
    expect(requests).toHaveLength(3);
  });

  it("is repeated when an older hub answers a token that is over with an empty list", async () => {
    let lists = 0;
    const { api, session } = setup(
      [
        ["auth-with-password", signIn],
        ["auth-refresh", code(401)],
        ["/systems/", () => jsonResponse(200, (lists += 1) === 1 ? { items: [] } : SYSTEMS)],
      ],
      "old",
    );
    expect(await api.systems()).toHaveLength(1);
    expect(session.token).toBe("new");
  });

  it("is not repeated when the user really sees no server", async () => {
    const { api, session, requests } = setup(
      [
        ["auth-refresh", ok({})],
        ["/systems/", ok({ items: [] })],
      ],
      "old",
    );
    expect(await api.systems()).toEqual([]);
    expect(session.token).toBe("old");
    expect(requests[1]!.init.method).toBe("POST");
  });

  it("keeps the token when the hub is only in trouble", async () => {
    const { api, session } = setup([["/systems/", code(502)]], "old");
    expect(await failure(api.systems())).toMatchObject({ kind: "server", status: 502 });
    expect(session.token).toBe("old");
  });

  it.each([
    ["auth", code(400, { message: "Failed to authenticate.", data: {} })],
    ["server", code(400, { error: "a proxy" })],
    ["disabled", code(401, { mfaId: "x" })],
    ["disabled", code(403)],
    ["rate", code(429)],
    ["server", code(500)],
    ["shape", ok({ record: {} })],
    ["network", () => new Error("refused")],
  ])("fails as %s", async (kind, answer) => {
    const { api } = setup([["auth-with-password", answer]]);
    const error = await failure(api.systems());
    expect(error.kind).toBe(kind);
    expect(`${error.message} ${error.causeCode}`).not.toMatch(/pass|example/);
  });
});

describe("the records", () => {
  it.each([
    ["rate", code(429)],
    ["server", code(300)],
    ["shape", ok({ items: "none" })],
    ["network", () => ({ ...jsonResponse(200), arrayBuffer: () => Promise.reject(new Error("dropped")) })],
    [
      "shape",
      () => ({ ...jsonResponse(200), arrayBuffer: async () => new TextEncoder().encode("<p>").buffer }),
    ],
  ] as const)("fail as %s", async (kind, answer) => {
    const { api } = setup([["/systems/", answer as () => Answer]], "old");
    expect((await failure(api.systems())).kind).toBe(kind);
  });

  it("of one server are asked for with its ID", async () => {
    const record = { created: "2026-06-17 12:34:00.000Z", stats: { cpu: 5 } };
    const { api, requests } = setup(
      [
        ["/system_stats/", ok({ items: [record] })],
        ["/system_details/", ok({ items: [{ cores: 8 }] })],
        ["/containers/", ok({ items: [{ name: "db" }] })],
        ["/smart_devices/", ok({ items: [{ name: "/dev/sda" }] })],
      ],
      "token",
    );
    const detail = await api.detail("s1", EVERYTHING);
    expect(detail.stats!.cpu).toBe(5);
    expect(detail.history).toHaveLength(1);
    expect(detail.details).toEqual({ cores: 8 });
    expect(detail.containers).toHaveLength(1);
    expect(detail.smart).toHaveLength(1);
    expect(requests).toHaveLength(5);
    for (const { path } of requests) expect(path).toContain('filter=system="s1"');
    expect(api.missing).toEqual([]);
  });

  it("are asked for only when they are needed", async () => {
    const { api, requests } = setup([], "token");
    expect(await api.detail("s1", NOTHING)).toEqual({
      stats: null,
      history: null,
      details: null,
      containers: null,
      smart: null,
    });
    expect(requests).toEqual([]);
  });

  it("tell when another request has found the token to be over", async () => {
    const { api } = setup([["/system_stats/", code(401)]]);
    expect((await failure(api.detail("s1", { ...NOTHING, stats: true }))).kind).toBe("session");
    const other = setup([["/containers/", code(401)]]).api;
    expect((await failure(other.detail("s1", { ...NOTHING, containers: true }))).kind).toBe("session");
  });

  it("may lack a part, which is named, and need no collection an older hub does not have", async () => {
    const { api } = setup(
      [
        ["perPage=1&", ok({ items: [] })],
        ["/system_details/", code(404)],
        ["/containers/", code(500)],
        ["/smart_devices/", () => new Error("gone")],
        ["/system_stats/", ok({ items: [] })],
      ],
      "token",
    );
    const detail = await api.detail("s1", { ...EVERYTHING });
    expect(detail).toMatchObject({ stats: null, history: [], containers: null, smart: null });
    expect(api.missing.map(({ name, kind }) => [name, kind])).toEqual([
      ["containers", "server"],
      ["smart", "network"],
    ]);
  });

  it("have no details without that collection", async () => {
    const { api } = setup([["/system_details/", code(404)]], "token");
    expect((await api.detail("s1", { ...NOTHING, details: true })).details).toBeNull();
    expect(api.missing).toEqual([]);
  });

  it("do not hide a bug as a missing part", async () => {
    const { api } = setup([], "token");
    const bug = new TypeError("bug");
    vi.spyOn(URLSearchParams.prototype, "toString").mockImplementationOnce(() => {
      throw bug;
    });
    await expect(api.detail("s1", { ...NOTHING, smart: true })).rejects.toBe(bug);
  });
});

/**
 * The query of the request for a collection.
 * @param requests the requests
 * @param collection the collection
 * @param perPage tells two requests of one collection apart
 * @returns the parameters
 */
function query(requests: readonly { path: string }[], collection: string, perPage: string) {
  for (const { path } of requests) {
    if (!path.startsWith(`/api/collections/${collection}/records?`)) continue;
    const search = Object.fromEntries(
      new URLSearchParams(path.slice(path.indexOf("?")).replaceAll("&&", "%26%26")),
    );
    if (search["perPage"] === perPage) return search;
  }
  return null;
}

describe("a request", () => {
  it("asks for the fields the card reads, the newest values first", async () => {
    const { api, requests } = setup(
      [
        ["/systems/", ok(SYSTEMS)],
        ["/records", ok({ items: [] })],
      ],
      "token",
    );
    await api.systems();
    await api.detail("s1", EVERYTHING);
    expect(query(requests, "systems", "500")).toEqual({
      perPage: "500",
      skipTotal: "1",
      fields: "id,name,status,updated,info",
      sort: "name",
    });
    const minutes = { skipTotal: "1", filter: 'system="s1"&&type="1m"', sort: "-created" };
    expect(query(requests, "system_stats", "1")).toEqual({
      ...minutes,
      perPage: "1",
      fields: "created,stats",
    });
    expect(query(requests, "system_stats", "60")).toEqual({
      ...minutes,
      perPage: "60",
      fields: "created,stats.cpu,stats.mp,stats.b,stats.ns,stats.nr,stats.t,stats.g",
    });
    expect(query(requests, "system_details", "1")!["fields"]).toBe("cores");
    expect(query(requests, "containers", "500")!["fields"]).toBe("name,status,health,cpu,memory,updated");
    expect(query(requests, "smart_devices", "500")!["fields"]).toBe("name,state,temp");
  });

  it("is cancelled with the signal of the client", async () => {
    const signals: AbortSignal[] = [];
    const stop = new AbortController();
    const fetchFn: FetchLike = async (_url, init) => {
      signals.push(init.signal);
      return jsonResponse(200, SYSTEMS);
    };
    await new BeszelApi(fetchFn, ORIGIN, LOGIN, stop.signal, { token: "token" }).systems();
    stop.abort();
    expect(signals.map(({ aborted }) => aborted)).toEqual([true]);
  });

  it("releases the body of a refusal, and reads that of an answer", async () => {
    const refusal = new Response("no", { status: 403 });
    const answers = [
      new Response(JSON.stringify({ token: "t" })),
      new Response(JSON.stringify(SYSTEMS)),
      refusal,
    ];
    const fetchFn: FetchLike = async () => answers.shift()!;
    const { signal } = new AbortController();
    expect(await new BeszelApi(fetchFn, ORIGIN, LOGIN, signal, { token: null }).systems()).toHaveLength(1);
    const refused = new BeszelApi(fetchFn, ORIGIN, LOGIN, signal, { token: null }).systems();
    expect((await failure(refused)).kind).toBe("disabled");
    expect(refusal.bodyUsed).toBe(true);
  });
});

describe("the parts that fail", () => {
  it("are none before the first question", () => {
    expect(setup([]).api.missing).toEqual([]);
  });

  it("are named", async () => {
    const { api } = setup(
      [
        ["perPage=60&", code(500)],
        ["/system_details/", code(500)],
      ],
      "token",
    );
    const detail = await api.detail("s1", { ...NOTHING, history: true, details: true });
    expect(detail).toMatchObject({ history: null, details: null });
    expect(api.missing.map(({ name }) => name)).toEqual(["details", "history"]);
  });

  it("are null without a word when only the round view wanted them", async () => {
    const { api } = setup([["/containers/", code(500)]], "token");
    const detail = await api.detail("s1", { ...NOTHING, containers: true, spare: ["containers"] });
    expect(detail.containers).toBeNull();
    expect(api.missing).toEqual([]);
  });
});

describe("the list for the form", () => {
  it("has the ID and the name of every server", async () => {
    const { api } = setup([["/systems/", ok(SYSTEMS)]], "token");
    expect(await readSystemList(api, vi.fn())).toEqual({ ok: true, items: [{ id: "s1", name: "homelab" }] });
  });

  it.each([
    [new BeszelApiError("auth", 400), "rejected"],
    [new BeszelApiError("disabled", 401), "login-disabled"],
    [new BeszelApiError("rate", 429), "rate-limited"],
    [new BeszelApiError("network", 0), "unreachable"],
    [new BeszelApiError("network", 0, "DEPTH_ZERO_SELF_SIGNED_CERT"), "certificate"],
    [new BeszelApiError("server", 500), "error"],
    [new TypeError("bug"), "error"],
  ])("says why it could not be read: %s", async (error, reason) => {
    const report = vi.fn();
    const systems = () => Promise.reject(error);
    expect(await readSystemList({ systems }, report)).toEqual({ ok: false, reason });
    expect(report).toHaveBeenCalledTimes(1);
  });
});
