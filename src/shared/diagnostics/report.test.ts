import { describe, expect, it } from "vitest";
import {
  REPORT_LOG_MAX_CHARS,
  REPORT_LOG_MAX_LINES,
  ReportContextSchema,
  buildReport,
  collapseRepeats,
  tailLog,
  type ReportInput,
} from "./report";

const input = (overrides: Partial<ReportInput> = {}): ReportInput => ({
  version: "1.2.3",
  packaged: true,
  electron: "45.0.0",
  chrome: "156.0.0",
  node: "24.0.0",
  system: "win32 10.0.1 x64",
  context: { mode: "clock", connected: true },
  log: "[t] [WARN] one\n[t] [ERROR] two\n",
  logError: null,
  createdAt: new Date("2026-12-11T10:00:00.000Z"),
  ...overrides,
});

describe("tailLog", () => {
  it("keeps the last lines in order and drops empty ones", () => {
    expect(tailLog("a\r\n\r\nb\n \nc\n", 2, 100)).toBe("b\nc");
  });

  it("keeps the end when the characters are too many", () => {
    expect(tailLog("abcdef\nghijkl", 10, 5)).toBe("hijkl");
  });

  it("returns an empty text for an empty log", () => {
    expect(tailLog("", 10, 100)).toBe("");
  });
});

describe("buildReport", () => {
  it("carries the facts and the log lines", () => {
    const report = buildReport(input());
    for (const fact of [
      "1.2.3",
      "45.0.0",
      "156.0.0",
      "24.0.0",
      "win32 10.0.1 x64",
      "2026-12-11T10:00:00.000Z",
      "clock",
    ]) {
      expect(report).toContain(fact);
    }
    expect(report).toContain("[WARN] one\n[t] [ERROR] two");
  });

  it("differs between a packaged and a development build and between connected and not", () => {
    expect(buildReport(input({ packaged: false }))).not.toBe(buildReport(input({ packaged: true })));
    const off = buildReport(input({ context: { mode: "clock", connected: false } }));
    expect(off).not.toBe(buildReport(input()));
  });

  it("copes with an unknown mode and with a missing or empty log", () => {
    const unknown = buildReport(input({ context: { mode: null, connected: false }, log: null }));
    expect(unknown).not.toContain("clock");
    expect(buildReport(input({ log: "" }))).toBe(buildReport(input({ log: null })));
  });

  it("limits the log to the allowed lines and characters", () => {
    const many = Array.from({ length: REPORT_LOG_MAX_LINES + 5 }, (_, i) => `line-${i}`).join("\n");
    const report = buildReport(input({ log: many }));
    expect(report).toContain(`line-${REPORT_LOG_MAX_LINES + 4}`);
    expect(report).not.toContain("line-4\n");
    const long = buildReport(input({ log: "x".repeat(REPORT_LOG_MAX_CHARS * 3) }));
    expect(long.length).toBeLessThan(REPORT_LOG_MAX_CHARS + 600);
  });
});

describe("ReportContextSchema", () => {
  it("accepts a known mode, or none, and a flag", () => {
    expect(ReportContextSchema.safeParse({ mode: "pihole", connected: false }).success).toBe(true);
    expect(ReportContextSchema.safeParse({ mode: null, connected: true }).success).toBe(true);
  });

  it("refuses anything else", () => {
    expect(ReportContextSchema.safeParse({ mode: "../etc", connected: true }).success).toBe(false);
    expect(ReportContextSchema.safeParse({ mode: "clock" }).success).toBe(false);
    expect(ReportContextSchema.safeParse({ mode: "clock", connected: "yes" }).success).toBe(false);
  });
});

describe("buildReport layout", () => {
  it("is seven facts, a blank line, the log heading, the log and a closing blank line", () => {
    const lines = buildReport(input({ log: "[t] [WARN] one" })).split("\n");
    expect(lines.length).toBe(11);
    for (const index of [0, 1, 2, 3, 4, 5, 6, 8]) expect(lines[index]).not.toBe("");
    expect(lines[7]).toBe("");
    expect(lines[9]).toBe("[t] [WARN] one");
    expect(lines[10]).toBe("");
  });

  it("keeps several log lines on their own lines", () => {
    const lines = buildReport(input({ log: "[t] [WARN] one\n[t] [ERROR] two" })).split("\n");
    expect(lines.slice(9, 11)).toEqual(["[t] [WARN] one", "[t] [ERROR] two"]);
  });

  it("fills every variable fact with some text, whatever the state", () => {
    for (const packaged of [true, false]) {
      for (const connected of [true, false]) {
        for (const mode of ["clock", null] as const) {
          const lines = buildReport(input({ packaged, context: { mode, connected }, log: null })).split("\n");
          expect(lines[2]).toMatch(/\(\S[^)]*\)$/);
          expect(lines[5]).toMatch(/: \S/);
          expect(lines[6]).toMatch(/: \S/);
          // an empty log is shown as a placeholder line
          expect(lines[9]).not.toBe("");
        }
      }
    }
  });
});

describe("collapseRepeats", () => {
  it("counts a line that comes again and keeps the last time", () => {
    const text = collapseRepeats("[t1] [WARN] a\n[t2] [WARN] a\r\n\n[t3] [WARN] a\n[t4] [WARN] b");
    const lines = text.split("\n");
    expect(lines).toHaveLength(2);
    for (const part of ["[t1] [WARN] a", "3", "t3"]) expect(lines[0]).toContain(part);
    expect(lines[1]).toBe("[t4] [WARN] b");
  });

  it.each([2, 3])("counts a repeated group of %i lines and keeps what came before it", (size) => {
    const group = ["x", "y", "z"].slice(0, size);
    const log = ["[t0] first cause"];
    for (let round = 1; round <= 40; round++) log.push(...group.map((line) => `[t${round}] ${line}`));
    const lines = collapseRepeats(log.join("\n")).split("\n");
    expect(lines).toHaveLength(size + 1);
    expect(lines[0]).toBe("[t0] first cause");
    for (const line of lines.slice(1)) {
      expect(line).toContain("40");
      expect(line).toContain("t40");
    }
  });

  it("does not take a longer group for a repeat", () => {
    const group = ["[t] a", "[t] b", "[t] c", "[t] d"];
    const log = [...group, ...group].join("\n");
    expect(collapseRepeats(log)).toBe(log);
  });

  it("skips blank lines and takes only a time at the start of a line for one", () => {
    expect(collapseRepeats("[t1] a\n  \n[t2] b")).toBe("[t1] a\n[t2] b");
    expect(collapseRepeats("one [t1] a\ntwo [t2] a")).toBe("one [t1] a\ntwo [t2] a");
  });

  it("leaves a log without repeats and lines without a time alone", () => {
    expect(collapseRepeats("a\nb\na\nc")).toBe("a\nb\na\nc");
    const same = collapseRepeats("a\na");
    expect(same.split("\n")).toHaveLength(1);
    expect(same).toContain("2");
    // The part with the last time is only there when the line has one.
    expect(same).not.toContain(",");
    expect(collapseRepeats("[t1] a\n[t2] a")).toContain(", ");
  });
});

describe("a log that could not be read", () => {
  it("is named with its code and does not look like a log without problems", () => {
    const report = buildReport(input({ log: null, logError: "EACCES" }));
    expect(report).toContain("EACCES");
    expect(report).not.toBe(buildReport(input({ log: null })));
    expect(report.split("\n")).toHaveLength(11);
  });

  it("is named in front of the lines of the older file", () => {
    const lines = buildReport(input({ log: "[t] [WARN] old", logError: "EBUSY" })).split("\n");
    expect(lines[9]).toContain("EBUSY");
    expect(lines[10]).toBe("[t] [WARN] old");
  });
});
