import { describe, expect, it, vi } from "vitest";
import { InProcessIpc, isServerCall, SERVER_CALL } from "./inProcessIpc";
import type { IpcSenderEvent } from "../../../src/core/ipcAuth";

describe("InProcessIpc", () => {
  it("calls the handler of a channel as the server and returns its value", async () => {
    const ipc = new InProcessIpc();
    const handler = vi.fn((_event: IpcSenderEvent, a: unknown, b: unknown) => `${String(a)}${String(b)}`);
    ipc.handle("clock:start", handler as never);
    await expect(ipc.invoke("clock:start", 1, 2)).resolves.toBe("12");
    expect(handler.mock.calls[0]![0]).toBe(SERVER_CALL);
  });

  it("refuses a second handler and a channel without one", async () => {
    const ipc = new InProcessIpc();
    ipc.handle("clock:start", () => undefined);
    // Both errors name the channel, so the log says which one is meant.
    expect(() => ipc.handle("clock:start", () => undefined)).toThrow(/clock:start/);
    await expect(ipc.invoke("steam:start")).rejects.toThrow(/steam:start/);
  });

  it("passes on what a handler throws", async () => {
    const ipc = new InProcessIpc();
    ipc.handle("clock:start", () => {
      throw new Error("refused");
    });
    await expect(ipc.invoke("clock:start")).rejects.toThrow("refused");
  });

  it("sends to every listener of a channel, and to none of another", () => {
    const ipc = new InProcessIpc();
    const first = vi.fn();
    const second = vi.fn();
    ipc.on("clock:stop", first);
    ipc.on("clock:stop", second);
    ipc.send("clock:stop", "x");
    ipc.send("steam:stop");
    expect(first).toHaveBeenCalledWith(SERVER_CALL, "x");
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe("isServerCall", () => {
  it("trusts only the server's own event", () => {
    expect(isServerCall(SERVER_CALL)).toBe(true);
    expect(isServerCall({ sender: null, senderFrame: null } as unknown as IpcSenderEvent)).toBe(false);
  });
});
