/**
 * The log of the server goes to stdout, one line per record; Docker's log driver keeps and rotates it.
 * There is no log file of its own.
 */

import type { LogRecord, LogSink } from "../../../src/shared/diagnostics/logger";

/**
 * Format one record as a log line: time, level, message. Line breaks in the message are escaped, so a
 * record is always exactly one line.
 * @param record the record
 * @returns the line, ending with a newline
 */
export function formatLogLine(record: LogRecord): string {
  const message = record.message.replace(/\r?\n/g, "\\n");
  return `${record.timestamp} ${record.level.toUpperCase().padEnd(5)} ${message}\n`;
}

/**
 * A log sink that writes formatted lines.
 * @param write where a line goes (process.stdout.write in production)
 * @returns the sink for `Logger.addSink`
 */
export function createLineSink(write: (line: string) => void): LogSink {
  return (record) => write(formatLogLine(record));
}
