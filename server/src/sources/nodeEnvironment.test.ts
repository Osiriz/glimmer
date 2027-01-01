import { afterEach, describe, expect, it, vi } from "vitest";
import { InProcessIpc } from "./inProcessIpc";
import type { SafeStorageLike } from "../../../src/core/keyStore";
import { nodeSourceEnvironment } from "./nodeEnvironment";
import { memorySettings } from "../../../src/sources/customapi/host/testSettings";
import { FETCH_CONTRACT, startContractServer } from "../../../src/testContracts/fetchContract";

const safeStorage = {} as SafeStorageLike;
const settings = memorySettings();

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("nodeSourceEnvironment", () => {
  it("passes the registrar, the data folder and the encryption, and offers no file dialog", () => {
    const ipc = new InProcessIpc();
    const env = nodeSourceEnvironment({ ipc, dataDir: "/data", safeStorage, settings });
    expect(env.ipc).toBe(ipc);
    expect(env.dataDir).toBe("/data");
    expect(env.pickPath).toBeUndefined();
    expect(env.safeStorage).toBe(safeStorage);
    expect(env.settings).toBe(settings);
    // Others can open the page: they must not reach the services of the host through it.
    expect(env.allowLoopback).toBe(false);
  });

  it("says whether the connected display is round at the moment it is asked", () => {
    const display: { capabilities: { round?: true } } = { capabilities: {} };
    const options = { ipc: new InProcessIpc(), dataDir: "/data", safeStorage, settings };
    const env = nodeSourceEnvironment({ ...options, display });
    expect(env.isRound?.()).toBe(false);
    display.capabilities = { round: true };
    expect(env.isRound?.()).toBe(true);
    expect(nodeSourceEnvironment(options).isRound?.()).toBe(false);
    expect(nodeSourceEnvironment({ ...options, display: {} }).isRound?.()).toBe(false);
  });

  it("uses Node's own fetch and WebSocket", async () => {
    const response = { ok: true };
    const fetchMock = vi.fn(async () => response);
    const sockets: string[] = [];
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal(
      "WebSocket",
      vi.fn(function (url: string) {
        sockets.push(url);
      }),
    );
    const env = nodeSourceEnvironment({ ipc: new InProcessIpc(), dataDir: "/data", safeStorage, settings });
    const init = { signal: new AbortController().signal };
    await expect(env.fetchFn("http://example.test/", init)).resolves.toBe(response);
    expect(fetchMock).toHaveBeenCalledWith("http://example.test/", init);
    env.openWebSocket("wss://gateway.example.test/");
    expect(sockets).toEqual(["wss://gateway.example.test/"]);
  });
});

describe("fetchFn (contract shared with the app)", () => {
  it.each(FETCH_CONTRACT)("$name", async ({ check }) => {
    const server = await startContractServer();
    try {
      const { fetchFn } = nodeSourceEnvironment({
        ipc: new InProcessIpc(),
        dataDir: "/data",
        safeStorage,
        settings,
      });
      await check({ fetchFn, server });
    } finally {
      await server.close();
    }
  });
});
