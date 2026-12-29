/**
 * The problem report of the "Report a problem" button: the facts that a person who helps needs (versions, system, what
 * was active, display and connection) and the end of the log. The text is built from plain values only; the main process
 * of the Windows app and the server collect them. The log holds no secrets (AGENTS.md); addresses, paths and serial
 * numbers are masked here again, because the report ends up in a public issue.
 */

import * as z from "zod";
import { ScreenModeSchema, type AppSettings } from "../settings";
import {
  FactsSnapshotSchema,
  displayName,
  formatUsbIds,
  isExperimental,
  type FactsSnapshot,
} from "./displayFacts";
import { redactReport } from "./redactReport";

/** The most log lines the report carries. */
export const REPORT_LOG_MAX_LINES = 200;

/** The most log characters the report carries (a line is cut from the front when the last lines are longer). */
export const REPORT_LOG_MAX_CHARS = 20_000;

/** What only the renderer knows: the active content and the facts of the display and its connection. */
export const ReportContextSchema = z.strictObject({
  mode: ScreenModeSchema.nullable(),
  facts: FactsSnapshotSchema,
});
export type ReportContext = z.infer<typeof ReportContextSchema>;

/** The settings the report names. */
export interface ReportSettings {
  readonly displayModel: AppSettings["displayModel"];
  readonly orientation: AppSettings["orientation"];
  readonly brightness: number;
  readonly darkMode: boolean;
  readonly switcher: boolean;
  /** The kind of `DISPLAY_PATH`; the server only. */
  readonly displayPath?: "auto" | "path" | "simulated";
}

/**
 * Pick the settings the report names; no other ones, some hold addresses and names.
 * @param settings all settings
 * @param displayPath the kind of `DISPLAY_PATH`, for the server
 * @returns the settings of the report
 */
export function reportSettingsOf(
  settings: AppSettings,
  displayPath?: ReportSettings["displayPath"],
): ReportSettings {
  return {
    displayModel: settings.displayModel,
    orientation: settings.orientation,
    brightness: settings.brightness,
    darkMode: settings.darkModeEnabled,
    switcher: settings.switcherEnabled,
    ...(displayPath === undefined ? {} : { displayPath }),
  };
}

/** Everything the report text is made of. */
export interface ReportInput {
  readonly version: string;
  /** What kind of app it is, for example "installed" or "Docker". */
  readonly variant: string;
  /** What it runs on, with the versions, for example "Electron 45.0.0, Chromium 156.0.0, Node 24.0.0". */
  readonly runtime: string;
  /** The operating system, for example "win32 10.0.26300 x64". */
  readonly system: string;
  readonly context: ReportContext;
  readonly settings: ReportSettings;
  /** The log as text (the older one in front of it), or null when there is none. */
  readonly log: string | null;
  /** The error code when the log file exists but could not be read, else null. */
  readonly logError: string | null;
  readonly createdAt: Date;
}

/** A log line and how often it came. */
interface CountedLine {
  readonly line: string;
  /** The line without its time: what makes two lines the same. */
  readonly text: string;
  count: number;
  lastTime: string;
}

/** The longest group of lines that is recognised when it repeats (a retry that logs several lines). */
const REPEAT_GROUP_MAX = 3;

/**
 * Take the last group of lines away when it only repeats the group before it, and count it there.
 * @param lines the lines so far; changed in place
 */
function foldRepeat(lines: CountedLine[]): void {
  for (let size = 1; size <= REPEAT_GROUP_MAX && 2 * size <= lines.length; size++) {
    const group = lines.slice(-size);
    const before = lines.slice(-2 * size, -size);
    if (!group.every((entry, index) => entry.text === before[index]!.text)) continue;
    for (const [index, entry] of group.entries()) {
      before[index]!.count += entry.count;
      before[index]!.lastTime = entry.lastTime;
    }
    lines.length -= size;
    return;
  }
}

/**
 * Write repeated lines only once, with their number and the last time: a retry that goes on for hours would push its
 * first cause out of the report. Lines are the same when only their time differs; a group of up to three lines that
 * repeats counts as well.
 * @param text the whole log
 * @returns the log with every line of a repeat once
 */
export function collapseRepeats(text: string): string {
  const lines: CountedLine[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === "") continue;
    const [, time = "", rest = line] = /^\[([^\]]*)\] (.*)$/.exec(line) ?? [];
    lines.push({ line, text: rest, count: 1, lastTime: time });
    foldRepeat(lines);
  }
  return lines
    .map(({ line, count, lastTime }) =>
      count === 1 ? line : `${line} (${count} times${lastTime === "" ? "" : `, last ${lastTime}`})`,
    )
    .join("\n");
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
 * A yes or no in words.
 * @param value the flag
 * @returns `yes` or `no`
 */
function yesNo(value: boolean): string {
  return value ? "yes" : "no";
}

/**
 * A moment as text.
 * @param at milliseconds since 1970
 * @returns the ISO time
 */
function isoTime(at: number): string {
  return new Date(at).toISOString();
}

/**
 * The blocks about the display, the settings and the connection.
 * @param facts what was recorded
 * @param settings the settings of the report
 * @returns the lines
 */
function factLines(facts: FactsSnapshot, settings: ReportSettings): string[] {
  const { display, connection, pictures, seen } = facts;
  const { lastFailure, connectedSince } = connection;
  const capabilities = display?.capabilities;
  return [
    `Display: ${displayName(display)}`,
    ...(display === null
      ? []
      : [
          `  Way: ${display.way}` +
            (display.protocol === null
              ? ""
              : `, protocol: ${display.protocol}, experimental: ${yesNo(isExperimental({ protocol: display.protocol }))}`),
        ]),
    ...(capabilities
      ? [
          `  Capabilities: dimming ${yesNo(capabilities.dimming)}, reset ${yesNo(capabilities.reset)}, ` +
            `partial ${yesNo(capabilities.partial)}, pixel format ${capabilities.pixelFormat}`,
        ]
      : []),
    `Settings: display model ${settings.displayModel}, orientation ${settings.orientation}, ` +
      `brightness ${settings.brightness} %, dark mode ${yesNo(settings.darkMode)}, ` +
      `switcher ${yesNo(settings.switcher)}` +
      (settings.displayPath === undefined ? "" : `, display path ${settings.displayPath}`),
    `Connection: ${connection.state}` +
      (connectedSince === null ? "" : ` since ${isoTime(connectedSince)}`) +
      `, losses ${connection.losses}, reconnects ${connection.reconnects}`,
    ...(lastFailure === null
      ? []
      : [`  Last failure: ${lastFailure.code} at step ${lastFailure.step}, ${isoTime(lastFailure.at)}`]),
    `Pictures: sent ${pictures.sent}, failed ${pictures.failed}, retried ${pictures.retried}` +
      (pictures.lastBytes === null ? "" : `, last ${pictures.lastBytes} B in ${pictures.lastMs} ms`),
    `Seen devices: ${seen.length === 0 ? "none" : ""}`.trimEnd(),
    ...seen.map(
      ({ ids, way, verdict }) =>
        `  ${ids === null ? "no USB IDs" : `USB ${formatUsbIds(ids)}`}, ${way}, ${verdict}`,
    ),
  ];
}

/**
 * Build the text of the report.
 * @param input the collected facts
 * @returns the report as plain text
 */
export function buildReport(input: ReportInput): string {
  const { context } = input;
  const log = collapseRepeats(redactReport(input.log ?? ""));
  const tail = tailLog(log, REPORT_LOG_MAX_LINES, REPORT_LOG_MAX_CHARS);
  return [
    "Glimmer problem report",
    `Created: ${input.createdAt.toISOString()}`,
    `App: ${input.version} (${input.variant})`,
    input.runtime,
    `System: ${input.system}`,
    `Active content: ${context.mode ?? "unknown"}`,
    ...factLines(context.facts, input.settings),
    "",
    `Log (at most ${REPORT_LOG_MAX_LINES} lines, repeated ones counted):`,
    ...(input.logError === null ? [] : [`(could not be read: ${input.logError})`]),
    ...(tail === "" && input.logError === null ? ["(none)"] : []),
    ...(tail === "" ? [] : [tail]),
    "",
  ].join("\n");
}
