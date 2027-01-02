import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../../src/shared/settings";
import { createApi, type FetchFn } from "./api";

/** A valid `/api/state` answer. */
const STATE = {
  version: "1.0.0",
  language: "en",
  display: {
    state: "connected",
    target: "simulated",
    width: 320,
    height: 480,
    retentionRemainingMs: null,
    dimming: true,
    leds: false,
    partial: true,
    fullFrameBytes: 307206,
    baud: 115200,
    makerSoftware: false,
    round: false,
  },
  mode: "clock",
  modes: [{ mode: "clock", usable: true }],
  websiteRetrying: false,
  updates: { automatic: true, available: null },
  secrets: { steam: { hasKey: false, encryptionAvailable: true } },
  settings: DEFAULT_SETTINGS,
  unavailable: { mediaplayerPriority: "windowsMediaSessions" },
  hostNetwork: false,
  galleryRoots: ["/media"],
  transfers: [],
  now: 0,
};

/** What a call sent. */
interface Sent {
  url: string;
  init: RequestInit | undefined;
}

/**
 * A `fetch` that answers once.
 * @param status the HTTP status
 * @param body the body (a string is sent as it is, to test a body that is no JSON)
 * @returns the function and what it was asked
 */
function answer(status: number, body: unknown): { send: FetchFn; sent: Sent[] } {
  const sent: Sent[] = [];
  const send: FetchFn = (url, init) => {
    sent.push({ url, init });
    return Promise.resolve(new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
  };
  return { send, sent };
}

/**
 * A `fetch` that cannot reach the server.
 * @returns a rejected promise
 */
const OFFLINE: FetchFn = () => Promise.reject(new TypeError("offline"));

describe("state", () => {
  it("reads a valid state", async () => {
    const { send, sent } = answer(200, STATE);
    const result = await createApi(send).state();
    expect(result.ok && result.value.display.width).toBe(320);
    expect(sent[0]?.url).toBe("api/state");
  });

  it("keeps the modes and secrets of the state", async () => {
    const { send } = answer(200, STATE);
    const result = await createApi(send).state();
    expect(result.ok && result.value.modes).toEqual(STATE.modes);
    expect(result.ok && result.value.secrets).toEqual(STATE.secrets);
  });

  it("refuses modes and secrets of the wrong shape", async () => {
    const modes = answer(200, { ...STATE, modes: [{ mode: "clock", usable: "yes" }] });
    expect(await createApi(modes.send).state()).toEqual({ ok: false, problem: { kind: "other" } });
    const secrets = answer(200, { ...STATE, secrets: { steam: { hasKey: "yes" } } });
    expect(await createApi(secrets.send).state()).toEqual({ ok: false, problem: { kind: "other" } });
  });

  it("does not read the body of a failed answer as a state", async () => {
    const { send } = answer(500, STATE);
    expect(await createApi(send).state()).toEqual({ ok: false, problem: { kind: "other" } });
  });

  it("refuses a state it cannot read", async () => {
    const { send } = answer(200, { ...STATE, language: "xx" });
    expect(await createApi(send).state()).toEqual({ ok: false, problem: { kind: "other" } });
  });

  it("reports an unreachable server", async () => {
    expect(await createApi(OFFLINE).state()).toEqual({ ok: false, problem: { kind: "network" } });
  });

  it("reports a refused host", async () => {
    const { send } = answer(403, "Host not allowed\n");
    expect(await createApi(send).state()).toEqual({ ok: false, problem: { kind: "refused" } });
  });
});

describe("saveSettings", () => {
  it("sends the patch as JSON and reads what happened", async () => {
    const { send, sent } = answer(200, { ok: true, changed: ["screenMode"], outcome: { shown: "clock" } });
    const result = await createApi(send).saveSettings({ screenMode: "clock" });
    expect(result).toEqual({
      ok: true,
      value: { changed: ["screenMode"], shown: "clock", startError: null },
    });
    expect(sent[0]?.url).toBe("api/settings");
    expect(sent[0]?.init?.method).toBe("POST");
    expect(sent[0]?.init?.headers).toEqual({ "Content-Type": "application/json" });
    expect(sent[0]?.init?.body).toBe('{"screenMode":"clock"}');
  });

  it("treats a failed status or a body of the wrong shape as a failure", async () => {
    const failed = answer(500, { ok: true, changed: [], outcome: { shown: null } });
    expect(await createApi(failed.send).saveSettings({})).toEqual({ ok: false, problem: { kind: "other" } });
    const wrong = answer(200, { nope: true });
    expect(await createApi(wrong.send).saveSettings({})).toEqual({ ok: false, problem: { kind: "other" } });
  });

  it("passes on why a source did not start", async () => {
    const { send } = answer(200, { ok: true, changed: [], outcome: { shown: null, error: "no browser" } });
    const result = await createApi(send).saveSettings({});
    expect(result.ok && result.value.startError).toBe("no browser");
  });

  it("names the settings the server did not accept", async () => {
    const { send } = answer(400, { ok: false, error: "invalidSettings", invalid: ["brightness"] });
    expect(await createApi(send).saveSettings({})).toEqual({
      ok: false,
      problem: { kind: "invalid", names: ["brightness"] },
    });
    const none = answer(400, { ok: false, error: "invalidSettings" });
    expect(await createApi(none.send).saveSettings({})).toEqual({
      ok: false,
      problem: { kind: "invalid", names: [] },
    });
  });

  it("tells apart the failures of the server", async () => {
    const write = answer(500, { ok: false, error: "writeFailed" });
    expect(await createApi(write.send).saveSettings({})).toEqual({
      ok: false,
      problem: { kind: "writeFailed" },
    });
    const refused = answer(403, { ok: false, error: "refused", reason: "origin" });
    expect(await createApi(refused.send).saveSettings({})).toEqual({
      ok: false,
      problem: { kind: "refused", reason: "origin" },
    });
    const plain = answer(403, { ok: false, error: "refused" });
    expect(await createApi(plain.send).saveSettings({})).toEqual({ ok: false, problem: { kind: "refused" } });
    expect(await createApi(OFFLINE).saveSettings({})).toEqual({ ok: false, problem: { kind: "network" } });
  });
});

describe("ownCard", () => {
  const REMOVE = { action: "remove", id: "main" } as const;

  it("sends the change and reads what happened", async () => {
    const { send, sent } = answer(200, {
      ok: true,
      changed: ["customapiCards"],
      outcome: { shown: "customapi:main" },
    });
    expect(await createApi(send).ownCard(REMOVE)).toEqual({
      ok: true,
      value: { changed: ["customapiCards"], shown: "customapi:main", startError: null },
    });
    expect(sent[0]?.url).toBe("api/own-card");
    expect(JSON.parse(String(sent[0]?.init?.body))).toEqual(REMOVE);
  });

  it("tells apart why a card is refused", async () => {
    for (const kind of ["ownCardGone", "ownCardExists", "ownCardName", "ownCardsFull"]) {
      const { send } = answer(409, { ok: false, error: kind });
      expect(await createApi(send).ownCard(REMOVE)).toEqual({ ok: false, problem: { kind } });
    }
    expect(await createApi(OFFLINE).ownCard(REMOVE)).toEqual({ ok: false, problem: { kind: "network" } });
  });
});

describe("setRetention", () => {
  it("sends whether a run is wanted", async () => {
    const { send, sent } = answer(200, { ok: true });
    expect(await createApi(send).setRetention(true)).toEqual({ ok: true, value: null });
    expect(sent[0]?.url).toBe("api/retention");
    expect(sent[0]?.init?.body).toBe('{"running":true}');
  });

  it("tells a refusal from an unreachable server", async () => {
    const { send } = answer(409, { ok: false, error: "displayNotConnected" });
    expect(await createApi(send).setRetention(true)).toEqual({ ok: false, problem: { kind: "other" } });
    expect(await createApi(OFFLINE).setRetention(false)).toEqual({ ok: false, problem: { kind: "network" } });
  });
});

describe("the editor of a source", () => {
  it("is reported as open", async () => {
    const { send, sent } = answer(200, { ok: true });
    expect(await createApi(send).setEditor(true)).toEqual({ ok: true, value: null });
    expect(sent[0]?.url).toBe("api/editor");
    expect(sent[0]?.init?.body).toBe('{"open":true}');
  });
});

describe("the setup of the webpage", () => {
  it("opens one and gives its id", async () => {
    const { send, sent } = answer(200, { ok: true, id: "s1" });
    expect(await createApi(send).openSetup()).toEqual({ ok: true, value: "s1" });
    expect(sent[0]?.url).toBe("api/website-setup");
    expect(sent[0]?.init?.body).toBe('{"action":"open"}');
  });

  it("reads the picture, or that there is none", async () => {
    const { send, sent } = answer(200, { ok: true, picture: "AQID" });
    expect(await createApi(send).lookAtSetup("s1")).toEqual({ ok: true, value: "AQID" });
    expect(sent[0]?.url).toBe("api/website-setup");
    expect(sent[0]?.init?.body).toBe('{"action":"look","id":"s1"}');
    const none = answer(200, { ok: true, picture: null });
    expect(await createApi(none.send).lookAtSetup("s1")).toEqual({ ok: true, value: null });
  });

  it("takes no id from a failed status, whatever the body says", async () => {
    const { send } = answer(500, { ok: true, id: "s1" });
    expect(await createApi(send).openSetup()).toEqual({ ok: false, problem: { kind: "other" } });
  });

  it("does not take anything else for a picture", async () => {
    const { send } = answer(200, { ok: true, picture: "https://example.com/" });
    expect(await createApi(send).lookAtSetup("s1")).toEqual({ ok: false, problem: { kind: "other" } });
  });

  it("sends the input and the end", async () => {
    const { send, sent } = answer(200, { ok: true });
    const api = createApi(send);
    expect(await api.enterInSetup("s1", { number: 3, input: { type: "key", key: "Tab" } })).toEqual({
      ok: true,
      value: null,
    });
    expect(await api.closeSetup("s1")).toEqual({ ok: true, value: null });
    expect(sent.map(({ url }) => url)).toEqual(["api/website-setup", "api/website-setup"]);
    expect(sent.map(({ init }) => init?.body)).toEqual([
      '{"action":"input","id":"s1","number":3,"input":{"type":"key","key":"Tab"}}',
      '{"action":"close","id":"s1"}',
    ]);
  });

  it.each(["setupBusy", "setupEnded", "websiteNotShown"])("says why there is none (%s)", async (error) => {
    const { send } = answer(409, { ok: false, error });
    expect(await createApi(send).openSetup()).toEqual({ ok: false, problem: { kind: error } });
    expect(await createApi(send).lookAtSetup("s1")).toEqual({ ok: false, problem: { kind: error } });
    expect(await createApi(OFFLINE).openSetup()).toEqual({ ok: false, problem: { kind: "network" } });
  });
});

describe("report", () => {
  it("reads the text of the problem report and the address of its issue form", async () => {
    const send = vi.fn(async () => new Response("the report", { headers: { "X-Issue-Url": "an address" } }));
    expect(await createApi(send).report()).toEqual({ text: "the report", issueUrl: "an address" });
    expect(send).toHaveBeenCalledWith("api/report");
  });

  it("gives null for a refusal and an unreachable server", async () => {
    expect(await createApi(async () => new Response("no", { status: 403 })).report()).toBeNull();
    expect(await createApi(OFFLINE).report()).toBeNull();
  });
});

describe("the update check", () => {
  it("sends the choice of the automatic check", async () => {
    const { send, sent } = answer(200, { ok: true });
    expect(await createApi(send).setUpdateCheck(false)).toEqual({ ok: true, value: null });
    expect(sent[0]?.url).toBe("api/update");
    expect(sent[0]?.init?.body).toBe('{"automatic":false}');
  });

  it("asks for a check and returns how it ended", async () => {
    const { send, sent } = answer(200, { ok: true, result: "available" });
    expect(await createApi(send).checkForUpdate()).toBe("available");
    expect(sent[0]?.url).toBe("api/update");
    expect(sent[0]?.init?.body).toBe('{"check":true}');
  });

  it("counts anything but a result as failed", async () => {
    const { send } = answer(503, { ok: false, error: "sourcesNotRunning" });
    expect(await createApi(send).checkForUpdate()).toBe("failed");
    expect(await createApi(OFFLINE).checkForUpdate()).toBe("failed");
  });
});

describe("call", () => {
  it("sends the arguments as a list and returns the result", async () => {
    const { send, sent } = answer(200, { ok: true, result: [{ name: "Berlin" }] });
    const result = await createApi(send).call("weather:search", ["Berlin"]);
    expect(result).toEqual({ ok: true, value: [{ name: "Berlin" }] });
    expect(sent[0]?.url).toBe("api/weather:search");
    expect(sent[0]?.init?.body).toBe('["Berlin"]');
  });

  it("returns what a secret change did to the display", async () => {
    const { send } = answer(200, { ok: true, outcome: { shown: "steam" } });
    expect(await createApi(send).call("steam:saveSecret", ["k"])).toEqual({
      ok: true,
      value: { shown: "steam" },
    });
  });

  it("sends the settings a secret was typed for along with it", async () => {
    const { send, sent } = answer(200, { ok: true });
    await createApi(send).call("pihole:saveSecret", ["k"], { piholeUrl: "http://pi" });
    expect(sent[0]?.init?.body).toBe('{"args":["k"],"settings":{"piholeUrl":"http://pi"}}');
  });

  it("returns null for a call without an answer", async () => {
    const { send } = answer(200, { ok: true });
    expect(await createApi(send).call("rss:check", ["x"])).toEqual({ ok: true, value: null });
  });

  it("passes on the message of a module that said no", async () => {
    const { send } = answer(422, { ok: false, error: "The key was refused" });
    expect(await createApi(send).call("steam:saveSecret", ["k"])).toEqual({
      ok: false,
      problem: { kind: "module", message: "The key was refused" },
    });
  });

  it("tells apart the other failures", async () => {
    const off = answer(503, { ok: false, error: "sourcesNotRunning" });
    expect(await createApi(off.send).call("rss:check", [])).toEqual({
      ok: false,
      problem: { kind: "sourcesNotRunning" },
    });
    const ended = answer(401, { ok: false, error: "loginRequired" });
    expect(await createApi(ended.send).call("rss:check", [])).toEqual({
      ok: false,
      problem: { kind: "loginRequired" },
    });
    const changed = answer(409, { ok: false, error: "addressChanged" });
    expect(await createApi(changed.send).call("pihole:saveSecret", ["k"])).toEqual({
      ok: false,
      problem: { kind: "addressChanged" },
    });
    const unknown = answer(404, { ok: false, error: "unknownChannel" });
    expect(await createApi(unknown.send).call("x:y", [])).toEqual({ ok: false, problem: { kind: "other" } });
    const garbage = answer(502, "<html>");
    expect(await createApi(garbage.send).call("rss:check", [])).toEqual({
      ok: false,
      problem: { kind: "other" },
    });
    expect(await createApi(OFFLINE).call("rss:check", [])).toEqual({
      ok: false,
      problem: { kind: "network" },
    });
  });

  it("treats a failed status as a failure even when the body looks like a success", async () => {
    const { send } = answer(500, { ok: true, result: 1 });
    expect(await createApi(send).call("rss:check", [])).toEqual({ ok: false, problem: { kind: "other" } });
  });

  it("treats a success that has the wrong shape as a failure", async () => {
    const { send } = answer(200, { nope: true });
    expect(await createApi(send).call("rss:check", [])).toEqual({ ok: false, problem: { kind: "other" } });
  });
});
