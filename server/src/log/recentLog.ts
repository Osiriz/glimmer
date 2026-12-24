/**
 * The end of the log for the problem report: the same levels as the log file of the Windows app (`notice` and above),
 * kept in memory, because the server writes no log file. Paths and the serial number in the name of a USB device are
 * masked: the report is made to be sent to somebody.
 */

import type { LogLevel, LogSink } from "../../../src/shared/diagnostics/logger";
import { redactPaths } from "../../../src/shared/diagnostics/redactPaths";

/** The most lines that are kept (the report counts repeated ones and shows the last of them). */
export const RECENT_LOG_LINES = 500;

/** The most characters of a line that are kept (a stack can be long). */
export const RECENT_LOG_LINE_CHARS = 2000;

const REPORTED: ReadonlySet<LogLevel> = new Set(["notice", "warn", "error"]);

/** The last lines of the log. */
export interface RecentLog {
  /** The sink for `Logger.addSink`. */
  readonly sink: LogSink;
  /** @returns the lines, oldest first, in the format of the app's log file */
  text(): string;
}

/**
 * Keep the end of the log.
 * @returns the sink and its text
 */
export function createRecentLog(): RecentLog {
  const lines: string[] = [];
  return {
    sink: ({ level, message, timestamp }) => {
      if (!REPORTED.has(level)) return;
      const masked = redactPaths(message)
        .replace(/(\/dev\/serial\/by-id\/)\S+/g, "$1<name>")
        .replace(/\r?\n/g, "\\n");
      lines.push(`[${timestamp}] [${level.toUpperCase()}] ${masked}`.slice(0, RECENT_LOG_LINE_CHARS));
      if (lines.length > RECENT_LOG_LINES) lines.shift();
    },
    text: () => lines.join("\n"),
  };
}
