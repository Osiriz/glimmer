/**
 * Logging setup of the main process: console mirror, size-bounded log file and
 * the channel through which the renderer forwards its own records.
 */

import { app, ipcMain } from "electron";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { LOG_FILE_NAME } from "./appInfo";
import { RotatingLogFile } from "./logFile";
import type { IsMainRenderer } from "../core/ipcAuth";
import { redactPaths } from "../core/security";
import { parseIpcArgs, tryParseIpcArgs } from "../shared/ipc";
import type { LogLevel, LogRecord, Logger } from "../shared/diagnostics/logger";

/**
 * Write a log line to the console without throwing on a broken pipe.
 * @param level the log level (selects the console method)
 * @param line the formatted log line
 */
function writeConsole(level: LogLevel, line: string): void {
  try {
    if (level === "error") console.error(line);
    else if (level === "warn") console.warn(line);
    else if (level === "info" || level === "notice") console.info(line);
    else console.debug(line);
  } catch {
    // stdout/stderr unavailable (closed pipe) — the log file still gets it.
  }
}

/**
 * Whether a record is kept in the log file (and shown on the console of a packaged build).
 * @param record the record
 * @returns true for notice, warn and error
 */
function isPersisted(record: LogRecord): boolean {
  return record.level === "notice" || record.level === "warn" || record.level === "error";
}

/**
 * Configure the application logger:
 * - Log file: only "notice", "warn" and "error" records are persisted, with file paths masked.
 * - Console: all levels during development, notice/warn/error when packaged.
 * - Accepts forwarded records from the renderer via the "log:append" channel.
 * @param logger the application logger to attach the sinks to
 * @param isMainRenderer the sender check of the main window
 * @returns waits until every record so far is in the log file (before the app exits)
 */
export function setupLogging(logger: Logger, isMainRenderer: IsMainRenderer): () => Promise<void> {
  const logDir = app.getPath("logs");
  const logFile = path.join(logDir, LOG_FILE_NAME);

  // A terminal that launched the app may be closed (e.g. started from a script
  // or a background session) while the app keeps running in the tray. Writing a
  // log line to that broken stdout/stderr pipe then throws EPIPE, which would
  // crash the main process as an uncaught exception. Swallow the stream errors
  // and never let logging take the app down.
  // After any other stream error the console is not written to again: reporting the error writes to the
  // console, which would fail again and loop, filling the log file.
  let consoleBroken = false;
  for (const stream of [process.stdout, process.stderr]) {
    stream.on("error", (error: NodeJS.ErrnoException) => {
      // Broken pipe / reset stream: the consumer went away, nothing to do.
      if (error.code === "EPIPE" || error.code === "ECONNRESET" || consoleBroken) return;
      consoleBroken = true;
      // Re-emit other errors so genuine failures are still observable (in the log file).
      logger.error(`Console stream error: ${error.message}`);
    });
  }

  // Best effort: create the logs directory if it does not exist yet. Writes
  // wait for it, so the very first line is not lost to a missing directory.
  const logDirReady = fs.mkdir(logDir, { recursive: true }).then(
    () => {},
    () => {},
  );
  // Size-bounded: rotates to <file>.1 at 5 MB, so a long-running tray app
  // cannot fill the disk with a warning loop.
  const logFileWriter = new RotatingLogFile(logFile, fs);

  logger.addSink((record) => {
    // A single log file holding only notices, warnings and errors.
    if (isPersisted(record)) {
      // One record, one line: a line break in a message (a stack, a forwarded renderer text) must not start
      // what looks like a record of its own in the file the report hands on.
      // Paths are masked here once for all records: they hold the user name, and the report is made to be shared.
      const message = redactPaths(record.message).replace(/\r\n|\r|\n/g, "\\n");
      const line = `[${record.timestamp}] [${record.level.toUpperCase()}] ${message}\n`;
      // Never let a failed log write break the app (append never rejects).
      void logDirReady.then(() => logFileWriter.append(line));
    }

    // Console output: everything in dev, only what is persisted in packaged builds.
    if (!consoleBroken && (!app.isPackaged || isPersisted(record))) {
      const line = `[${record.timestamp}] [${record.level.toUpperCase()}] ${record.message}`;
      writeConsole(record.level, line);
    }
  });

  ipcMain.on("log:append", (event, ...args: unknown[]) => {
    if (!isMainRenderer(event)) return;
    const parsed = tryParseIpcArgs("log:append", args);
    if (!parsed) return;
    const [level, message] = parsed;
    logger.write({ level, message, timestamp: new Date().toISOString() });
  });

  ipcMain.handle("app:isPackaged", (event, ...args: unknown[]) => {
    if (!isMainRenderer(event)) throw new Error("Unauthorized renderer.");
    parseIpcArgs("app:isPackaged", args);
    return app.isPackaged;
  });

  ipcMain.handle("app:getVersion", (event, ...args: unknown[]) => {
    if (!isMainRenderer(event)) throw new Error("Unauthorized renderer.");
    parseIpcArgs("app:getVersion", args);
    return app.getVersion();
  });

  return () => logDirReady.then(() => logFileWriter.flush());
}
