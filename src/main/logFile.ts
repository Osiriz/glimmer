/**
 * Size-bounded append-only log file. Writes are serialized (one at a time, in
 * order); when the file would grow beyond `maxBytes`, it is renamed to
 * `<file>.1` (replacing an older one) and a fresh file is started. So at most
 * two files of roughly `maxBytes` each exist.
 *
 * The filesystem is injected so the rotation logic is unit-testable without
 * touching the disk.
 */

/** The filesystem operations the log file needs (subset of fs/promises). */
export interface LogFs {
  stat(path: string): Promise<{ size: number }>;
  appendFile(path: string, data: string, encoding: "utf8"): Promise<void>;
  rename(from: string, to: string): Promise<void>;
}

/** Default size limit of one log file. */
export const DEFAULT_MAX_LOG_BYTES = 5 * 1024 * 1024;

/** Append-only log file with size-based rotation. */
export class RotatingLogFile {
  private readonly file: string;
  private readonly fs: LogFs;
  private readonly maxBytes: number;
  private size: number | null = null;
  private queue: Promise<void> = Promise.resolve();

  /**
   * @param file absolute path of the log file
   * @param fs the filesystem operations to use
   * @param maxBytes rotate once the file would exceed this size
   */
  constructor(file: string, fs: LogFs, maxBytes: number = DEFAULT_MAX_LOG_BYTES) {
    this.file = file;
    this.fs = fs;
    this.maxBytes = maxBytes;
  }

  /**
   * Queue one line for writing. Never rejects: a failed write must not break
   * the app (the line is dropped).
   * @param line the complete line, including its trailing newline
   * @returns a promise that settles once this line was handled
   */
  append(line: string): Promise<void> {
    this.queue = this.queue.then(() => this.write(line)).catch(() => {});
    return this.queue;
  }

  /** @returns a promise that settles once every line queued so far was handled */
  flush(): Promise<void> {
    return this.queue;
  }

  private async write(line: string): Promise<void> {
    const bytes = Buffer.byteLength(line, "utf8");
    if (this.size === null) {
      try {
        this.size = (await this.fs.stat(this.file)).size;
      } catch {
        this.size = 0; // no file yet
      }
    }
    if (this.size > 0 && this.size + bytes > this.maxBytes) {
      try {
        await this.fs.rename(this.file, `${this.file}.1`);
        this.size = 0;
      } catch {
        // rename failed (e.g. locked): keep appending to the current file. The size stays,
        // so the next line retries the rotation instead of growing by another maxBytes.
        // While it stays locked, the file stops at twice the limit: further lines are dropped.
        if (this.size + bytes > 2 * this.maxBytes) return;
      }
    }
    await this.fs.appendFile(this.file, line, "utf8");
    this.size += bytes;
  }
}
