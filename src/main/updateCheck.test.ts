import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FetchInit, FetchResponse } from "../core/http";
import { thrownMessage, unreadBody } from "../testUtils";
import type { StartupFs } from "./startupConfig";
import {
  CHECK_INTERVAL_MS,
  FIRST_CHECK_DELAY_MS,
  registerUpdateIpc,
  RETRY_DELAY_MS,
  UpdateCheck,
} from "./updateCheck";

/**
 * An answer of GitHub.
 * @param body the JSON body, or a text that is sent as it is
 * @param status the HTTP status
 * @returns the fake response
 */
function answer(body: unknown, status = 200): FetchResponse {
  const bytes = new TextEncoder().encode(typeof body === "string" ? body : JSON.stringify(body));
  return {
    ok: status === 200,
    status,
    headers: { get: () => null },
    json: () => Promise.reject(new Error("json() must not be used")),
    arrayBuffer: () => Promise.resolve(bytes.buffer as ArrayBuffer),
  };
}

/**
 * An update check of version 1.2.3 with fakes.
 * @param options what the file holds and whether writing fails
 * @returns the check and its fakes
 */
function setup(options: { config?: string; failWrite?: boolean } = {}) {
  const files = new Map<string, string>();
  if (options.config !== undefined) files.set("startup.json", options.config);
  const fs: StartupFs = {
    readFileSync: (path) => files.get(path) ?? "",
    writeFileSync: (path, data) => {
      if (options.failWrite) throw new Error("EACCES C:\\Users\\someone\\startup.json.tmp");
      files.set(path, data);
    },
    renameSync: (from, to) => {
      files.set(to, files.get(from) ?? "");
      files.delete(from);
    },
  };
  const fetchFn = vi.fn((_url: string, _init: FetchInit) => Promise.resolve(answer({ tag_name: "v1.2.3" })));
  const onAvailable = vi.fn();
  const log = { info: vi.fn(), warn: vi.fn() };
  const updates = new UpdateCheck({
    file: "startup.json",
    currentVersion: "1.2.3",
    fetchFn,
    onAvailable,
    log,
    fs,
  });
  return { updates, files, fetchFn, onAvailable, log };
}

/**
 * Register the channels with fakes.
 * @param available the version that was found
 * @param authorized whether the sender is the main window
 * @returns a caller of the channels and the fakes
 */
function channels(available: string | null, authorized = true) {
  const handlers = new Map<string, (event: never, ...args: unknown[]) => unknown>();
  const status = { automatic: true, available };
  const updates = {
    status,
    setAutomatic: vi.fn(),
    check: vi.fn(() => Promise.resolve("current" as const)),
  };
  const openExternal = vi.fn(() => Promise.resolve());
  registerUpdateIpc({
    ipc: { handle: (channel, listener) => handlers.set(channel, listener) },
    isMainRenderer: () => authorized,
    updates,
    openExternal,
  });
  const call = async (channel: string, ...args: unknown[]) => handlers.get(channel)!({} as never, ...args);
  return { call, updates, openExternal };
}

const OFF = '{"softwareRendering": true, "language": "de", "updateCheck": false}';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("check", () => {
  it("asks GitHub for the newest release without any data of the user", async () => {
    const { updates, fetchFn } = setup();
    await updates.check();
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe("https://api.github.com/repos/Osiriz/glimmer/releases/latest");
    expect(init.redirect).toBe("error");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.method).toBeUndefined();
    expect(init.body).toBeUndefined();
    expect(init.headers).toEqual({
      Accept: "application/vnd.github+json",
      "User-Agent": "Glimmer",
      "X-GitHub-Api-Version": "2022-11-28",
    });
  });

  it("knows that this is the newest version", async () => {
    const { updates, onAvailable } = setup();
    await expect(updates.check()).resolves.toBe("current");
    expect(updates.status).toEqual({ automatic: true, available: null });
    expect(onAvailable).not.toHaveBeenCalled();
  });

  it("tells of a newer version once and keeps it", async () => {
    const { updates, fetchFn, onAvailable } = setup();
    fetchFn.mockImplementation(() => Promise.resolve(answer({ tag_name: "v1.3.0" })));
    await expect(updates.check()).resolves.toBe("available");
    await expect(updates.check()).resolves.toBe("available");
    expect(onAvailable.mock.calls).toEqual([["1.3.0"]]);
    fetchFn.mockRejectedValue(new Error("offline"));
    await expect(updates.check()).resolves.toBe("failed");
    expect(updates.status.available).toBe("1.3.0");
  });

  it("shares a check that is already running", async () => {
    const { updates, fetchFn } = setup();
    await Promise.all([updates.check(), updates.check()]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await updates.check();
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["no network", () => Promise.reject(new Error("net::ERR https://api.github.com")), "Error"],
    ["a thrown text", () => Promise.reject("offline" as unknown as Error), "unknown"],
    [
      "a connection lost in the answer",
      () =>
        Promise.resolve({ ...answer({}), arrayBuffer: () => Promise.reject(new Error("net::ERR_FAILED")) }),
      "ERR_FAILED",
    ],
  ])("fails quietly with %s", async (_name, reply, cause) => {
    const { updates, fetchFn, onAvailable, log } = setup();
    fetchFn.mockImplementation(reply);
    await expect(updates.check()).resolves.toBe("failed");
    expect(onAvailable).not.toHaveBeenCalled();
    expect(log.info).toHaveBeenCalledTimes(1);
    expect(log.info).toHaveBeenCalledWith(expect.not.stringContaining("github.com"));
    expect(log.info).toHaveBeenCalledWith(expect.stringContaining(`(${cause})`));
    expect(log.warn).not.toHaveBeenCalled();
  });

  it.each([
    ["no release yet", () => answer({}, 404), "404"],
    ["a tag of another shape", () => answer({ tag_name: "nightly" }), "tag_name"],
    ["no JSON", () => answer("<html>"), ""],
    ["an oversized answer", () => answer(" ".repeat(1024 * 1024 + 1)), ""],
  ])("warns once per run of %s", async (_name, reply, detail) => {
    const { updates, fetchFn, onAvailable, log } = setup();
    fetchFn.mockImplementation(() => Promise.resolve(reply()));
    await expect(updates.check()).resolves.toBe("failed");
    await expect(updates.check()).resolves.toBe("failed");
    expect(onAvailable).not.toHaveBeenCalled();
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining(detail));
    expect(log.warn).toHaveBeenCalledWith(expect.not.stringMatching(/nightly|html/));
  });

  it("accepts an answer of exactly the size limit", async () => {
    const { updates, fetchFn } = setup();
    const json = JSON.stringify({ tag_name: "v1.3.0" });
    fetchFn.mockResolvedValue(answer(json.padEnd(1024 * 1024)));
    await expect(updates.check()).resolves.toBe("available");
  });

  it("releases the body of an error answer", async () => {
    const { updates, fetchFn } = setup();
    const { response, released } = unreadBody(answer({}, 403));
    fetchFn.mockResolvedValue(response);
    await updates.check();
    expect(released()).toBe(1);
  });
});

describe("the automatic check", () => {
  it("asks once a day, and an hour later when there was no answer", () => {
    expect(CHECK_INTERVAL_MS).toBe(86_400_000);
    expect(RETRY_DELAY_MS).toBe(3_600_000);
  });

  it("runs some time after the start and then once a day", async () => {
    const { updates, fetchFn } = setup();
    updates.start();
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS - 1);
    expect(fetchFn).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS - 1);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("tries again after an hour without an answer", async () => {
    const { updates, fetchFn } = setup();
    fetchFn.mockRejectedValueOnce(new Error("offline"));
    updates.start();
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS + RETRY_DELAY_MS);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("never runs when it is turned off, but a check on request does", async () => {
    const { updates, fetchFn } = setup({ config: OFF });
    updates.start();
    await vi.advanceTimersByTimeAsync(3 * CHECK_INTERVAL_MS);
    expect(fetchFn).not.toHaveBeenCalled();
    await expect(updates.check()).resolves.toBe("current");
  });

  it("stops when it is turned off, also while a request runs", async () => {
    const { updates, fetchFn } = setup();
    const finish: ((result: FetchResponse) => void)[] = [];
    fetchFn.mockReturnValueOnce(new Promise((resolve) => finish.push(resolve)));
    updates.start();
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS);
    updates.setAutomatic(false);
    finish[0]!(answer({ tag_name: "v1.2.3" }));
    await vi.advanceTimersByTimeAsync(3 * CHECK_INTERVAL_MS);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("checks at once when it is turned on, with one timer only", async () => {
    const { updates, fetchFn } = setup();
    updates.start();
    updates.setAutomatic(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS - 1);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("does not begin by turning it on in a build that never started it", async () => {
    const { updates, fetchFn } = setup({ config: OFF });
    updates.setAutomatic(true);
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("setAutomatic", () => {
  it("saves the choice and keeps the rest of the file", () => {
    const { updates, files } = setup({ config: OFF });
    updates.setAutomatic(true);
    expect(updates.status.automatic).toBe(true);
    expect(JSON.parse(files.get("startup.json") ?? "")).toEqual({
      softwareRendering: true,
      language: "de",
      updateCheck: true,
    });
  });

  it("explains a failed write without its path", () => {
    const { updates } = setup({ failWrite: true });
    const message = thrownMessage(() => updates.setAutomatic(false));
    expect(message).not.toBe("");
    expect(message).not.toContain("someone");
    expect(updates.status.automatic).toBe(true);
  });
});

describe("registerUpdateIpc", () => {
  it("answers with the status and passes the choice and a check on", async () => {
    const { call, updates } = channels("2.0.0");
    await expect(call("update:status")).resolves.toEqual({ automatic: true, available: "2.0.0" });
    await call("update:setAutomatic", false);
    expect(updates.setAutomatic).toHaveBeenCalledWith(false);
    await expect(call("update:check")).resolves.toBe("current");
  });

  it("opens the page of the found version, and nothing without one", async () => {
    const found = channels("2.0.0");
    await found.call("update:openRelease");
    expect(found.openExternal).toHaveBeenCalledWith("https://github.com/Osiriz/glimmer/releases/tag/v2.0.0");
    const none = channels(null);
    await none.call("update:openRelease");
    expect(none.openExternal).not.toHaveBeenCalled();
  });

  it.each([
    ["update:status", []],
    ["update:setAutomatic", [true]],
    ["update:check", []],
    ["update:openRelease", []],
  ])("%s refuses a foreign sender and wrong arguments", async (channel, args) => {
    const foreign = channels("2.0.0", false);
    await expect(foreign.call(channel, ...args)).rejects.toThrow(/\S/);
    const own = channels("2.0.0");
    await expect(own.call(channel, "wrong", "arguments")).rejects.toThrow();
    for (const { updates, openExternal } of [foreign, own]) {
      expect(updates.setAutomatic).not.toHaveBeenCalled();
      expect(updates.check).not.toHaveBeenCalled();
      expect(openExternal).not.toHaveBeenCalled();
    }
  });
});
