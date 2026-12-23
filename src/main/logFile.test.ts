import { describe, expect, it } from "vitest";
import { DEFAULT_MAX_LOG_BYTES, RotatingLogFile } from "./logFile";
import type { LogFs } from "./logFile";

/** In-memory filesystem with optional failure injection.
 *  @param initial files present at the start (path → content)
 *  @returns the fake filesystem plus its file map and failure switches */
function memoryFs(initial: Record<string, string> = {}): LogFs & {
  files: Record<string, string>;
  failAppend: boolean;
  failRename: boolean;
} {
  const files: Record<string, string> = { ...initial };
  return {
    files,
    failAppend: false,
    failRename: false,
    async stat(path) {
      const content = files[path];
      if (content === undefined) throw new Error("ENOENT");
      return { size: Buffer.byteLength(content, "utf8") };
    },
    async appendFile(path, data) {
      if (this.failAppend) throw new Error("EACCES");
      files[path] = (files[path] ?? "") + data;
    },
    async rename(from, to) {
      if (this.failRename) throw new Error("EBUSY");
      const content = files[from];
      if (content === undefined) throw new Error("ENOENT");
      files[to] = content;
      delete files[from];
    },
  };
}

describe("RotatingLogFile", () => {
  it("creates the file and appends lines in order", async () => {
    const fs = memoryFs();
    const log = new RotatingLogFile("app.log", fs, 100);
    void log.append("a\n");
    void log.append("b\n");
    await log.append("c\n");
    expect(fs.files["app.log"]).toBe("a\nb\nc\n");
  });

  it("continues an existing file and counts its size", async () => {
    const fs = memoryFs({ "app.log": "x".repeat(95) });
    const log = new RotatingLogFile("app.log", fs, 100);
    await log.append("1234\n"); // 95 + 5 = 100: still fits
    expect(fs.files["app.log"]).toBe(`${"x".repeat(95)}1234\n`);
    expect(fs.files["app.log.1"]).toBeUndefined();
  });

  it("rotates to .1 when the next line would exceed the limit", async () => {
    const fs = memoryFs({ "app.log": "x".repeat(98), "app.log.1": "old" });
    const log = new RotatingLogFile("app.log", fs, 100);
    await log.append("new\n");
    expect(fs.files["app.log.1"]).toBe("x".repeat(98)); // replaced the older backup
    expect(fs.files["app.log"]).toBe("new\n");
  });

  it("rotates repeatedly while running (size is tracked, not re-read)", async () => {
    const fs = memoryFs();
    const log = new RotatingLogFile("app.log", fs, 10);
    await log.append("12345678\n"); // 9 bytes
    await log.append("abc\n"); // 9 + 4 > 10 -> rotate
    await log.append("def\n"); // 4 + 4 = 8: fits
    expect(fs.files["app.log.1"]).toBe("12345678\n");
    expect(fs.files["app.log"]).toBe("abc\ndef\n");
  });

  it("never rotates an empty file, even for an oversized line", async () => {
    const fs = memoryFs();
    const log = new RotatingLogFile("app.log", fs, 4);
    await log.append("longer than limit\n");
    expect(fs.files["app.log"]).toBe("longer than limit\n");
    expect(fs.files["app.log.1"]).toBeUndefined();
  });

  it("keeps appending when the rename fails", async () => {
    const fs = memoryFs({ "app.log": "x".repeat(10) });
    fs.failRename = true;
    const log = new RotatingLogFile("app.log", fs, 10);
    await log.append("y\n");
    expect(fs.files["app.log"]).toBe(`${"x".repeat(10)}y\n`);
  });

  it("stops at twice the limit while the rename keeps failing", async () => {
    const fs = memoryFs({ "app.log": "x".repeat(10) });
    fs.failRename = true;
    const log = new RotatingLogFile("app.log", fs, 10);
    for (let i = 0; i < 10; i++) await log.append("y\n");
    expect(fs.files["app.log"]).toBe(`${"x".repeat(10)}${"y\n".repeat(5)}`);
    fs.failRename = false;
    await log.append("z\n");
    expect(fs.files["app.log"]).toBe("z\n");
  });

  it("retries the rotation on the next line after a failed rename", async () => {
    const fs = memoryFs({ "app.log": "x".repeat(10) });
    fs.failRename = true;
    const log = new RotatingLogFile("app.log", fs, 10);
    await log.append("y\n");
    fs.failRename = false;
    await log.append("z\n");
    expect(fs.files["app.log.1"]).toBe(`${"x".repeat(10)}y\n`);
    expect(fs.files["app.log"]).toBe("z\n");
  });

  it("swallows write errors and keeps the queue alive", async () => {
    const fs = memoryFs();
    const log = new RotatingLogFile("app.log", fs, 100);
    fs.failAppend = true;
    await expect(log.append("lost\n")).resolves.toBeUndefined();
    fs.failAppend = false;
    await log.append("kept\n");
    expect(fs.files["app.log"]).toBe("kept\n");
  });

  it("uses a 5 MB default limit", () => {
    expect(DEFAULT_MAX_LOG_BYTES).toBe(5 * 1024 * 1024);
  });
});

describe("RotatingLogFile details", () => {
  it("does not rotate an existing empty file for an oversized line", async () => {
    const fs = memoryFs({ "app.log": "" });
    const log = new RotatingLogFile("app.log", fs, 4);
    await log.append("longer than limit\n");
    expect(fs.files["app.log"]).toBe("longer than limit\n");
    expect(fs.files["app.log.1"]).toBeUndefined();
  });

  it("reads the size of the file once and writes as utf8", async () => {
    const stats: string[] = [];
    const encodings: unknown[] = [];
    const inner = memoryFs();
    const fs: LogFs = {
      stat: (path) => {
        stats.push(path);
        return inner.stat(path);
      },
      rename: (from, to) => inner.rename(from, to),
      appendFile: (path, data, encoding) => {
        encodings.push(encoding);
        return inner.appendFile(path, data, encoding);
      },
    };
    const log = new RotatingLogFile("app.log", fs, 1000);
    await log.append("a\n");
    await log.append("b\n");
    await log.append("c\n");
    expect(stats).toEqual(["app.log"]);
    expect(encodings).toEqual(["utf8", "utf8", "utf8"]);
  });
});

describe("flush", () => {
  it("waits for the lines queued so far", async () => {
    const fs = memoryFs();
    const log = new RotatingLogFile("app.log", fs, 100);
    void log.append("a\n");
    void log.append("b\n");
    await log.flush();
    expect(fs.files["app.log"]).toBe("a\nb\n");
  });
});
