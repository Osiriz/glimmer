import * as path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { deleteRemovedSourceFiles, REMOVED_SOURCE_FILES } from "./removedSources";

const DATA = path.resolve("data");

describe("deleteRemovedSourceFiles", () => {
  it("deletes the stored Claude login and its file path, and accepts that they are gone", async () => {
    const rm = vi.fn(async () => undefined);
    const log = { warn: vi.fn() };
    await deleteRemovedSourceFiles(DATA, { rm }, log);
    expect(rm.mock.calls).toEqual(
      [
        "claude-token.bin",
        "claude-token.bin.tmp",
        "claude-credentials-path.bin",
        "claude-credentials-path.bin.tmp",
      ].map((name) => [path.join(DATA, name), { force: true }]),
    );
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("reports a file that cannot be deleted by name, and goes on with the others", async () => {
    const rm = vi.fn(async () => undefined).mockRejectedValueOnce(new Error("EBUSY"));
    const log = { warn: vi.fn() };
    await deleteRemovedSourceFiles(DATA, { rm }, log);
    expect(rm).toHaveBeenCalledTimes(REMOVED_SOURCE_FILES.length);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(String(log.warn.mock.calls[0]?.[0])).toContain("claude-token.bin");
    expect(String(log.warn.mock.calls[0]?.[0])).not.toContain(DATA);
  });
});
