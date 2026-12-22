import { describe, expect, it, vi } from "vitest";
import { lockTtyExclusively, programRunner } from "./exclusiveLock";
import type { ExecFileLike } from "./exclusiveLock";

describe("programRunner", () => {
  it("resolves the exit code and rejects a program that could not run", async () => {
    const outcomes: ((Error & { code?: unknown }) | null)[] = [
      null,
      Object.assign(new Error("exit 3"), { code: 3 }),
      Object.assign(new Error("spawn perl ENOENT"), { code: "ENOENT" }),
    ];
    const execFile: ExecFileLike = vi.fn((_file, _args, _options, callback) => callback(outcomes.shift()!));
    const run = programRunner(execFile);
    await expect(run("perl", ["-e", "1"])).resolves.toBe(0);
    await expect(run("perl", ["-e", "1"])).resolves.toBe(3);
    await expect(run("perl", ["-e", "1"])).rejects.toThrow("ENOENT");
    expect(vi.mocked(execFile).mock.calls[0]!.slice(0, 3)).toEqual(["perl", ["-e", "1"], { timeout: 3000 }]);
  });
});

describe("lockTtyExclusively", () => {
  it("runs the Perl helper with the device as its only argument", async () => {
    const run = vi.fn(async () => 0);
    await expect(lockTtyExclusively(run, "/dev/ttyACM0")).resolves.toEqual({ ok: true });
    const [program, args] = run.mock.calls[0] as unknown as [string, string[]];
    expect(program).toBe("perl");
    expect(args[0]).toBe("-e");
    expect(args[1]).toContain("0x540C");
    expect(args.slice(2)).toEqual(["--", "/dev/ttyACM0"]);
  });

  it.each([
    [2, "opened"],
    [3, "exit code 3"],
  ])("says why exit code %i failed", async (code, text) => {
    const result = await lockTtyExclusively(async () => code, "/dev/ttyACM0");
    expect(result.ok).toBe(false);
    expect(result.ok ? "" : result.reason).toContain(text);
  });

  it("reports a helper that cannot be run", async () => {
    const missing = await lockTtyExclusively(async () => {
      throw new Error("spawn perl ENOENT");
    }, "/dev/ttyACM0");
    expect(missing.ok ? "" : missing.reason).toContain("ENOENT");
    const odd = await lockTtyExclusively(() => Promise.reject("odd"), "/dev/ttyACM0");
    expect(odd.ok ? "" : odd.reason).toContain("odd");
  });
});
