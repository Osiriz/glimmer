import { describe, expect, it, vi } from "vitest";
import { registerRenderingIpc } from "./renderingIpc";
import type { StartupFs } from "../core/startupConfig";
import { thrownMessage } from "../testUtils";

type Handler = (event: never, ...args: unknown[]) => unknown;

/**
 * Register the channels with fakes.
 * @param options the parts to change
 * @returns the handlers by channel and the fakes
 */
function setup(options: { authorized?: boolean; running?: boolean; failWrite?: boolean } = {}) {
  const handlers = new Map<string, Handler>();
  const files = new Map<string, string>();
  const fs: StartupFs = {
    readFileSync: (path) => {
      const content = files.get(path);
      if (content === undefined)
        throw Object.assign(new Error("ENOENT C:\\Users\\someone\\startup.json"), { code: "ENOENT" });
      return content;
    },
    writeFileSync: (path, data) => {
      if (options.failWrite) throw new Error("EACCES C:\\Users\\someone\\startup.json.tmp");
      files.set(path, data);
    },
    renameSync: (from, to) => {
      files.set(to, files.get(from) ?? "");
      files.delete(from);
    },
  };
  const restart = vi.fn();
  registerRenderingIpc({
    ipc: { handle: (channel, listener) => handlers.set(channel, listener as Handler) },
    isMainRenderer: () => options.authorized ?? true,
    file: "startup.json",
    running: options.running ?? false,
    restart,
    fs,
  });
  const call = (channel: string, ...args: unknown[]) =>
    handlers.get(channel)!({ sender: "main" } as never, ...args);
  return { call, restart, files };
}

describe("registerRenderingIpc", () => {
  it("reports the saved choice and the one of this run", () => {
    const { call } = setup({ running: true });
    expect(call("app:getRendering")).toEqual({ saved: false, running: true });
  });

  it("saves a choice and reports it as saved without changing the running one", () => {
    const { call } = setup({ running: false });
    call("app:setSoftwareRendering", true);
    expect(call("app:getRendering")).toEqual({ saved: true, running: false });
  });

  it("restarts on request", () => {
    const { call, restart } = setup();
    call("app:restart");
    expect(restart).toHaveBeenCalledTimes(1);
  });

  it("refuses an invalid argument", () => {
    const { call, files } = setup();
    expect(() => call("app:setSoftwareRendering", "yes")).toThrow();
    expect(() => call("app:setSoftwareRendering")).toThrow();
    expect(() => call("app:getRendering", 1)).toThrow();
    expect(() => call("app:restart", 1)).toThrow();
    expect(files.size).toBe(0);
  });

  it("does not leak the path of a failed write", () => {
    const { call } = setup({ failWrite: true });
    expect(() => call("app:setSoftwareRendering", true)).toThrow(/^(?!.*Users).*$/);
  });

  it("refuses every channel for a sender that is not the main window", () => {
    const { call, restart, files } = setup({ authorized: false });
    expect(() => call("app:getRendering")).toThrow();
    expect(() => call("app:setSoftwareRendering", true)).toThrow();
    expect(() => call("app:restart")).toThrow();
    expect(restart).not.toHaveBeenCalled();
    expect(files.size).toBe(0);
  });
});

describe("registerRenderingIpc messages", () => {
  it("explains every refusal and a failed write", () => {
    const refused = setup({ authorized: false });
    for (const [channel, args] of [
      ["app:getRendering", []],
      ["app:setSoftwareRendering", [true]],
      ["app:restart", []],
    ] as const) {
      expect(thrownMessage(() => refused.call(channel, ...args))).not.toBe("");
    }
    const failing = setup({ failWrite: true });
    expect(thrownMessage(() => failing.call("app:setSoftwareRendering", true))).not.toBe("");
  });
});
