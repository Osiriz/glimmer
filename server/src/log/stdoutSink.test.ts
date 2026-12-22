import { describe, expect, it } from "vitest";
import { Logger } from "../../../src/shared/diagnostics/logger";
import { createLineSink, formatLogLine } from "./stdoutSink";

describe("formatLogLine", () => {
  it("writes time, padded level and message on one line", () => {
    const line = formatLogLine({
      level: "info",
      message: "Listening",
      timestamp: "2026-12-19T10:00:00.000Z",
    });
    expect(line).toBe("2026-12-19T10:00:00.000Z INFO  Listening\n");
  });

  it("escapes line breaks so a record stays one line", () => {
    const line = formatLogLine({ level: "error", message: "a\nb\r\nc", timestamp: "t" });
    expect(line.split("\n")).toHaveLength(2);
    expect(line).toContain("a\\nb\\nc");
  });
});

describe("createLineSink", () => {
  it("hands every record of a logger to the writer", () => {
    const lines: string[] = [];
    const logger = new Logger();
    logger.addSink(createLineSink((line) => lines.push(line)));
    logger.warn("one");
    logger.error("two");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/ WARN  one\n$/);
    expect(lines[1]).toMatch(/ ERROR two\n$/);
  });
});
