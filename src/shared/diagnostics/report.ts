/**
 * The problem report that the "Report a problem" button copies to the clipboard: the facts that a person who
 * helps needs (versions, system, what was active) and the end of the log file. The text is built from plain
 * values only; the main process collects them. The log holds no secrets, addresses or names (AGENTS.md).
 */

import { z } from "zod";
import { ScreenModeSchema } from "../settings";

/** The most log lines the report carries. */
export const REPORT_LOG_MAX_LINES = 60;

/** The most log characters the report carries (a line is cut from the front when the last lines are longer). */
export const REPORT_LOG_MAX_CHARS = 8000;

/** What only the renderer knows: the active content and whether the display is connected. */
export const ReportContextSchema = z.object({
  mode: ScreenModeSchema.nullable(),
  connected: z.boolean(),
});
export type ReportContext = z.infer<typeof ReportContextSchema>;

/** Everything the report text is made of. */
export interface ReportInput {
  readonly version: string;
  readonly packaged: boolean;
  readonly electron: string;
  readonly chrome: string;
  readonly node: string;
  /** The operating system, for example "win32 10.0.26300 x64". */
  readonly system: string;
  readonly context: ReportContext;
  /** The log file as text, or null when it could not be read (or does not exist yet). */
  readonly log: string | null;
  readonly createdAt: Date;
}

/**
 * The end of a log: at most `maxLines` lines and `maxChars` characters, without empty lines.
 * @param text the whole log
 * @param maxLines the most lines to keep
 * @param maxChars the most characters to keep
 * @returns the last lines, oldest first
 */
export function tailLog(text: string, maxLines: number, maxChars: number): string {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  const tail = lines.slice(-maxLines).join("\n");
  return tail.length > maxChars ? tail.slice(-maxChars) : tail;
}

/**
 * Build the text of the report.
 * @param input the collected facts
 * @returns the report as plain text
 */
export function buildReport(input: ReportInput): string {
  const { context } = input;
  const tail = input.log === null ? "" : tailLog(input.log, REPORT_LOG_MAX_LINES, REPORT_LOG_MAX_CHARS);
  return [
    "Glimmer problem report",
    `Created: ${input.createdAt.toISOString()}`,
    `App: ${input.version} (${input.packaged ? "installed" : "development build"})`,
    `Electron ${input.electron}, Chromium ${input.chrome}, Node ${input.node}`,
    `System: ${input.system}`,
    `Active content: ${context.mode ?? "unknown"}`,
    `Display connected: ${context.connected ? "yes" : "no"}`,
    "",
    `Log (last warnings and errors, at most ${REPORT_LOG_MAX_LINES} lines):`,
    tail === "" ? "(none)" : tail,
    "",
  ].join("\n");
}
