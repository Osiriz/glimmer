// Level-based logger shared by the main process and the renderer.
//
// The main process persists "notice", "warn" and "error" records to a log file
// (PROD); "debug"/"info" are console-only. "notice" is for the few lines a log
// needs to be understood later and that are no problem themselves: the start of
// the app with its version, the end of an outage, sleep and resume (D95). The renderer forwards its records
// to the main process over IPC (it cannot write files), see preload.ts and
// the "log:append" handler in main.ts.

export type LogLevel = "debug" | "info" | "notice" | "warn" | "error";

const LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  notice: 2,
  warn: 3,
  error: 4,
};

export interface LogRecord {
  level: LogLevel;
  message: string;
  timestamp: string;
}

export type LogSink = (record: LogRecord) => void;

/**
 * Level-based logger with pluggable sinks and a configurable minimum level.
 * The main process persists notice/warn/error records to a file; the renderer
 * forwards its records over IPC.
 */
export class Logger {
  private minOrder = LEVEL_ORDER.debug;
  private sinks: LogSink[] = [];

  /** Only records at or above this level reach the sinks. Default: all levels.
   *  @param level the minimum level to emit */
  setMinLevel(level: LogLevel): void {
    this.minOrder = LEVEL_ORDER[level];
  }

  /** Register a sink that receives every record above the minimum level.
   *  @param sink the callback invoked per log record */
  addSink(sink: LogSink): void {
    this.sinks.push(sink);
  }

  debug(message: string): void {
    this.log("debug", message);
  }

  info(message: string): void {
    this.log("info", message);
  }

  notice(message: string): void {
    this.log("notice", message);
  }

  warn(message: string): void {
    this.log("warn", message);
  }

  error(message: string): void {
    this.log("error", message);
  }

  /** Feed a record from an external source (e.g. forwarded over IPC).
   *  @param record the log record to distribute to the sinks */
  write(record: LogRecord): void {
    if (LEVEL_ORDER[record.level] < this.minOrder) return;
    for (const sink of this.sinks) sink(record);
  }

  private log(level: LogLevel, message: string): void {
    this.write({ level, message, timestamp: new Date().toISOString() });
  }
}
