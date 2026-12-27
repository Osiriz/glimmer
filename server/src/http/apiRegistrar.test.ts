import { describe, expect, it, vi } from "vitest";
import { IpcArgsSchemas } from "../../../src/shared/ipc";
import { callChannel, isWebChannel, WEB_CHANNELS } from "./apiRegistrar";
import type { ApiDeps } from "./apiRegistrar";

/**
 * Dependencies whose modules answer with the given values.
 * @param answers channel → answer or error
 * @returns the dependencies
 */
function deps(answers: Record<string, unknown> = {}) {
  const invoke = vi.fn(async (channel: string, ..._args: unknown[]) => {
    const answer = answers[channel];
    if (answer instanceof Error || typeof answer === "string") throw answer;
    return answer;
  });
  const secretChanged = vi.fn(async () => ({ shown: null }));
  const changed = vi.fn();
  return { invoke, secretChanged, changed, log: { warn: vi.fn() } } satisfies ApiDeps;
}

describe("WEB_CHANNELS", () => {
  it("names only channels that have a schema", () => {
    for (const channel of WEB_CHANNELS) expect(Object.keys(IpcArgsSchemas)).toContain(channel);
  });

  it.each([
    "steam:start",
    "steam:capture",
    "lhm:setStyle",
    "clock:start",
    "calendar:start",
    "calendar:setStyle",
    "app:restart",
    "website:load",
    "log:append",
    "template:rendered",
    "gallery:readImage",
    "mediaplayer:start",
  ])("does not offer %s: the server starts and stops the sources itself", (channel) => {
    expect(isWebChannel(channel)).toBe(false);
  });

  it("does not offer the prototype's names", () => {
    expect(isWebChannel("constructor")).toBe(false);
    expect(isWebChannel("__proto__")).toBe(false);
  });
});

describe("callChannel", () => {
  it("refuses a channel that is not offered with 404, without calling a module", async () => {
    const d = deps();
    expect(await callChannel(d, "steam:start", ["76561198000000000"])).toEqual({
      status: 404,
      body: { ok: false, error: "unknownChannel" },
    });
    expect(d.invoke).not.toHaveBeenCalled();
  });

  it.each([
    ["no list", "x"],
    ["an object", { 0: "key" }],
    ["too few arguments", []],
    ["too many arguments", ["a", "b"]],
    ["a key of the wrong shape", ["short"]],
    ["a number", [42]],
  ])("rejects %s with 400 like the IPC handler does", async (_name, body) => {
    const d = deps();
    expect(await callChannel(d, "steam:saveSecret", body)).toEqual({
      status: 400,
      body: { ok: false, error: "invalidArguments" },
    });
    expect(d.invoke).not.toHaveBeenCalled();
  });

  it("stores and deletes a calendar without starting a source: the page saves the list right after", async () => {
    const id = "0123456789abcdef0123456789abcdef";
    const added = { ok: false, reason: "duplicate" };
    const d = deps({ "calendar:add": added, "calendar:import": added });
    const answer = { status: 200, body: { ok: true, result: added } };
    expect(await callChannel(d, "calendar:add", ["https://a.example/c.ics", [id]])).toEqual(answer);
    expect(await callChannel(d, "calendar:import", ["a.ics", "x", []])).toEqual(answer);
    expect(await callChannel(d, "calendar:remove", [id])).toEqual({
      status: 200,
      body: { ok: true, result: null },
    });
    expect((await callChannel(d, "calendar:remove", ["../secret.key"])).status).toBe(400);
    expect(d.secretChanged).not.toHaveBeenCalled();
  });

  it("does not store or delete the address of an own card by itself: it belongs to the card", async () => {
    const d = deps();
    expect((await callChannel(d, "customapi:saveSecret", ["main", "{}"])).status).toBe(404);
    expect((await callChannel(d, "customapi:clearSecret", ["main"])).status).toBe(404);
    expect(d.invoke).not.toHaveBeenCalled();
  });

  it("passes valid arguments on and answers with the result", async () => {
    const d = deps({ "weather:search": [{ name: "Berlin" }] });
    expect(await callChannel(d, "weather:search", ["Berlin"])).toEqual({
      status: 200,
      body: { ok: true, result: [{ name: "Berlin" }] },
    });
    expect(d.invoke).toHaveBeenCalledWith("weather:search", "Berlin");
    expect(d.changed).not.toHaveBeenCalled();
  });

  it("answers null for a call with no result", async () => {
    expect(await callChannel(deps(), "discord:guilds", [])).toEqual({
      status: 200,
      body: { ok: true, result: null },
    });
  });

  it("answers 422 with the message when the module refuses", async () => {
    const d = deps({ "weather:search": new Error("The search failed.") });
    expect(await callChannel(d, "weather:search", ["Berlin"])).toEqual({
      status: 422,
      body: { ok: false, error: "The search failed." },
    });
    const text = deps({ "weather:search": "plain" });
    expect(await callChannel(text, "weather:search", ["Berlin"])).toMatchObject({
      status: 422,
      body: { error: "plain" },
    });
  });

  it("masks the path a system error quotes", async () => {
    const d = deps({
      "steam:saveSecret": new Error("ENOENT: no such file or directory, open '/data/steam-key.bin.tmp'"),
    });
    const answer = await callChannel(d, "steam:saveSecret", ["A".repeat(32)]);
    expect(answer.status).toBe(422);
    expect(JSON.stringify(answer)).not.toContain("steam-key");
  });

  it("cuts a status answer down to the two booleans, so nothing else can be read back", async () => {
    const d = deps({
      "discord:status": {
        hasKey: true,
        encryptionAvailable: true,
        file: "/data/discord-token.bin",
        token: "s3cr3t-value",
      },
    });
    expect(await callChannel(d, "discord:status", [])).toEqual({
      status: 200,
      body: { ok: true, result: { hasKey: true, encryptionAvailable: true } },
    });
  });

  it("answers 502 when a status answer is not in the shape", async () => {
    const d = deps({ "steam:status": { hasKey: "yes" } });
    expect(await callChannel(d, "steam:status", [])).toEqual({
      status: 502,
      body: { ok: false, error: "invalidAnswer" },
    });
  });

  it("saving a secret tells the controller and the other pages, and never answers with the secret", async () => {
    const d = deps();
    const key = "A".repeat(32);
    const answer = await callChannel(d, "steam:saveSecret", [key]);
    expect(answer).toEqual({ status: 200, body: { ok: true, outcome: { shown: null } } });
    expect(JSON.stringify(answer)).not.toContain(key);
    expect(d.invoke).toHaveBeenCalledWith("steam:saveSecret", key);
    expect(d.secretChanged).toHaveBeenCalledWith("steam");
    expect(d.changed).toHaveBeenCalledTimes(1);
  });

  it("deleting a secret does the same", async () => {
    const d = deps();
    await callChannel(d, "lhm:clearSecret", []);
    expect(d.secretChanged).toHaveBeenCalledWith("lhm");
  });

  it("does not report a change when the module refused the secret", async () => {
    const d = deps({ "steam:saveSecret": new Error("Encryption is not available.") });
    expect(await callChannel(d, "steam:saveSecret", ["A".repeat(32)])).toMatchObject({ status: 422 });
    expect(d.secretChanged).not.toHaveBeenCalled();
    expect(d.changed).not.toHaveBeenCalled();
  });
});

it("logs a secret that could not be stored, without its path, and no failed question", async () => {
  const d = deps({
    "steam:clearSecret": new Error("EROFS: read-only file system, unlink '/data/steam-key.bin'"),
    "discord:guilds": new Error("unauthorized"),
  });
  await callChannel(d, "discord:guilds", []);
  expect(d.log.warn).not.toHaveBeenCalled();
  await callChannel(d, "steam:clearSecret", []);
  expect(d.log.warn).toHaveBeenCalledWith(expect.stringMatching(/steam:clearSecret.*EROFS/));
  expect(d.log.warn).not.toHaveBeenCalledWith(expect.stringContaining("/data"));
});
