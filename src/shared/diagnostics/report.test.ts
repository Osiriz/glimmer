import { describe, expect, it } from "vitest";
import {
  REPORT_LOG_MAX_CHARS,
  REPORT_LOG_MAX_LINES,
  ReportContextSchema,
  buildReport,
  collapseRepeats,
  tailLog,
  reportSettingsOf,
  type ReportInput,
  type ReportSettings,
} from "./report";
import { ConnectionFacts } from "./connectionFacts";
import { DEFAULT_CAPABILITIES } from "../display/panelDriver";
import { DEFAULT_SETTINGS } from "../settings";

const CREATED = Date.parse("2026-12-11T09:00:00.000Z");

/** @returns a recorder with a fixed clock */
const recorder = () => new ConnectionFacts(() => CREATED);

const settings: ReportSettings = reportSettingsOf(DEFAULT_SETTINGS);

/** @returns the facts of a connected Rev A display */
function connectedFacts() {
  const facts = recorder();
  facts.found({ ids: { vendor: 0x1a86, product: 0x5722 }, way: "serial", protocol: "revA" });
  facts.sized({ width: 320, height: 480 }, DEFAULT_CAPABILITIES);
  facts.connected();
  return facts.snapshot();
}

/** @returns the facts before anything happened */
const noFacts = () => recorder().snapshot();

const input = (overrides: Partial<ReportInput> = {}): ReportInput => ({
  version: "1.2.3",
  variant: "installed",
  runtime: "Electron 45.0.0, Chromium 156.0.0, Node 24.0.0",
  system: "win32 10.0.1 x64",
  context: { mode: "clock", facts: connectedFacts() },
  settings,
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

  it("names the variant and differs between connected and not", () => {
    expect(buildReport(input({ variant: "Docker" }))).toContain("1.2.3 (Docker)");
    const off = buildReport(input({ context: { mode: "clock", facts: noFacts() } }));
    expect(off).not.toBe(buildReport(input()));
  });

  it("copes with an unknown mode and with a missing or empty log", () => {
    const unknown = buildReport(input({ context: { mode: null, facts: noFacts() }, log: null }));
    expect(unknown).not.toContain("clock");
    expect(buildReport(input({ log: "" }))).toBe(buildReport(input({ log: null })));
  });

  it("limits the log to the allowed lines and characters", () => {
    const many = Array.from({ length: REPORT_LOG_MAX_LINES + 5 }, (_, i) => `line-${i}`).join("\n");
    const report = buildReport(input({ log: many }));
    expect(report).toContain(`line-${REPORT_LOG_MAX_LINES + 4}`);
    expect(report).not.toContain("line-4\n");
    const long = buildReport(input({ log: "x".repeat(REPORT_LOG_MAX_CHARS * 3) }));
    expect(long.length).toBeLessThan(REPORT_LOG_MAX_CHARS + 1000);
  });
});

describe("ReportContextSchema", () => {
  it("names an unsupported display without a protocol", () => {
    const facts = recorder();
    facts.found({ ids: { vendor: 0x1a86, product: 0xfe0c }, way: "serial", protocol: null });
    const report = buildReport(input({ context: { mode: null, facts: facts.snapshot() } }));
    expect(report).toContain("1a86:fe0c");
    expect(report).not.toContain("protocol");
  });

  it("accepts a known mode, or none, and the facts", () => {
    expect(ReportContextSchema.safeParse({ mode: "pihole", facts: noFacts() }).success).toBe(true);
    expect(ReportContextSchema.safeParse({ mode: null, facts: connectedFacts() }).success).toBe(true);
  });

  it("refuses anything else", () => {
    const facts = connectedFacts();
    for (const context of [
      { mode: "../etc", facts },
      { mode: "clock" },
      { mode: "clock", facts: true },
      { mode: "clock", facts, note: "free text" },
      { mode: "clock", facts: { ...facts, note: "free text" } },
      { mode: "clock", facts: { ...facts, display: { ...facts.display, serial: "SN123" } } },
      { mode: "clock", facts: { ...facts, display: { ...facts.display, protocol: "SN123" } } },
      { mode: "clock", facts: { ...facts, display: { ...facts.display, width: 1e9 } } },
      { mode: "clock", facts: { ...facts, connection: { ...facts.connection, state: "/dev/x" } } },
      {
        mode: "clock",
        facts: {
          ...facts,
          seen: Array.from({ length: 17 }, () => ({ ids: null, way: "usb", verdict: "ignored" })),
        },
      },
    ]) {
      expect(ReportContextSchema.safeParse(context).success).toBe(false);
    }
  });
});

describe("reportSettingsOf", () => {
  it("takes only the named settings", () => {
    const all = { ...DEFAULT_SETTINGS, websiteUrl: "https://private.example/secret" };
    expect(Object.keys(reportSettingsOf(all)).toSorted()).toEqual(
      ["brightness", "darkMode", "displayModel", "orientation", "switcher"].toSorted(),
    );
    expect(reportSettingsOf(all, "auto").displayPath).toBe("auto");
  });
});

/**
 * The facts of a display that was lost after it had run.
 * @returns the snapshot
 */
function lostFacts() {
  const facts = recorder();
  facts.found({ ids: { vendor: 0x4e58, product: 0x1001 }, way: "usb", protocol: "beadaPanel" });
  facts.sized({ width: 480, height: 1280 }, DEFAULT_CAPABILITIES);
  facts.connected();
  facts.transfer({ kind: "full", bytes: 4321, ms: 12 });
  facts.failed("notResponding");
  facts.lost();
  facts.seen([
    { ids: { vendor: 0x4e58, product: 0x1001 }, way: "usb", verdict: "used" },
    { ids: null, way: "serial", verdict: "noAccess" },
  ]);
  return facts.snapshot();
}

describe("buildReport facts", () => {
  it("names the display after a loss, the failure, the pictures and the seen devices", () => {
    const report = buildReport(input({ context: { mode: "clock", facts: lostFacts() } }));
    for (const part of [
      "BeadaPanel",
      "480x1280",
      "4e58:1001",
      "lost",
      "notResponding",
      "running",
      "2026-12-11T09:00:00.000Z",
      "4321",
      "noAccess",
      "used",
    ]) {
      expect(report).toContain(part);
    }
  });

  it("copes with no display ever and names the display path of the server", () => {
    const report = buildReport(
      input({
        context: { mode: null, facts: noFacts() },
        settings: { ...settings, displayPath: "simulated" },
      }),
    );
    expect(report).toContain("simulated");
    expect(report).toContain("idle");
    expect(report).not.toContain("USB");
  });

  it("keeps the facts when the log is cut", () => {
    const long = Array.from({ length: REPORT_LOG_MAX_LINES * 3 }, (_, i) => `line-${i} ${"x".repeat(200)}`);
    const report = buildReport(input({ log: long.join("\n") }));
    expect(report).toContain("1a86:5722");
  });

  it("never holds a serial number, path, address, URL or e-mail address from the log", () => {
    const log = [
      "[t] [WARN] Display found (SN99887766 (USB 0x1a86:0x5722))",
      "[t] [WARN] serial:SN99887766 lost",
      "[t] [WARN] open /dev/serial/by-id/usb-Maker_SN99887766-if00 failed",
      "[t] [WARN] ECONNREFUSED 192.168.7.42:8085 and [fe80::1a2b:3c4d]:80",
      "[t] [WARN] GET https://user:pw@nas.home.example/api?token=abc failed",
      "[t] [WARN] getaddrinfo ENOTFOUND mybox; mail jane.doe@example.org",
    ].join("\n");
    const report = buildReport(input({ log }));
    for (const secret of [
      "SN99887766",
      "192.168.7.42",
      "fe80",
      "nas.home",
      "token=abc",
      "mybox",
      "jane.doe",
      "/dev/serial",
    ]) {
      expect(report).not.toContain(secret);
    }
  });
});

describe("buildReport layout", () => {
  it("ends with a blank line, the log heading, the log and a closing blank line", () => {
    const lines = buildReport(input({ log: "[t] [WARN] one" })).split("\n");
    expect(lines.slice(-2)).toEqual(["[t] [WARN] one", ""]);
    expect(lines.at(-4)).toBe("");
  });

  it("keeps several log lines on their own lines", () => {
    const lines = buildReport(input({ log: "[t] [WARN] one\n[t] [ERROR] two" })).split("\n");
    expect(lines.slice(-3, -1)).toEqual(["[t] [WARN] one", "[t] [ERROR] two"]);
  });

  it("shows an empty log as a line of its own", () => {
    const lines = buildReport(input({ log: null })).split("\n");
    expect(lines.at(-2)).not.toBe("");
    expect(lines.at(-3)).toContain("Log");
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
    expect(report.split("\n")).toHaveLength(buildReport(input({ log: null })).split("\n").length);
  });

  it("is named in front of the lines of the older file", () => {
    const lines = buildReport(input({ log: "[t] [WARN] old", logError: "EBUSY" })).split("\n");
    expect(lines.at(-3)).toContain("EBUSY");
    expect(lines.at(-2)).toBe("[t] [WARN] old");
  });
});
