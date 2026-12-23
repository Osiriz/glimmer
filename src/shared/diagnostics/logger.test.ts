import { describe, expect, it } from "vitest";
import { Logger, type LogRecord } from "./logger";

function collect(): { sink: (record: LogRecord) => void; records: LogRecord[] } {
  const records: LogRecord[] = [];
  const sink = (record: LogRecord) => {
    records.push(record);
  };
  return { sink, records };
}

describe("Logger", () => {
  it("distributes records to all sinks with level and timestamp", () => {
    const logger = new Logger();
    const a = collect();
    const b = collect();
    logger.addSink(a.sink);
    logger.addSink(b.sink);

    logger.info("hello");

    expect(a.records).toHaveLength(1);
    expect(b.records).toHaveLength(1);
    expect(a.records[0]!.level).toBe("info");
    expect(a.records[0]!.message).toBe("hello");
    expect(a.records[0]!.timestamp).toBeDefined();
    expect(Number.isNaN(Date.parse(a.records[0]!.timestamp))).toBe(false);
  });

  it("exposes every level through its shortcut method", () => {
    const logger = new Logger();
    const { sink, records } = collect();
    logger.addSink(sink);

    logger.debug("d");
    logger.info("i");
    logger.notice("n");
    logger.warn("w");
    logger.error("e");

    expect(records.map((r) => r.level)).toEqual(["debug", "info", "notice", "warn", "error"]);
  });

  it("filters records below the minimum level", () => {
    const logger = new Logger();
    const { sink, records } = collect();
    logger.addSink(sink);
    logger.setMinLevel("warn");

    logger.debug("d");
    logger.info("i");
    logger.notice("n");
    logger.warn("w");
    logger.error("e");

    expect(records.map((r) => r.level)).toEqual(["warn", "error"]);
  });

  it("min level is all levels by default", () => {
    const logger = new Logger();
    const { sink, records } = collect();
    logger.addSink(sink);

    logger.debug("d");

    expect(records).toHaveLength(1);
  });

  it("write() forwards an external record and respects the minimum level", () => {
    const logger = new Logger();
    const { sink, records } = collect();
    logger.addSink(sink);
    logger.setMinLevel("warn");

    logger.write({ level: "info", message: "dropped", timestamp: "t" });
    logger.write({ level: "error", message: "kept", timestamp: "t" });

    expect(records.map((r) => r.message)).toEqual(["kept"]);
  });

  it("write() with no sinks is a no-op", () => {
    const logger = new Logger();
    expect(() => logger.write({ level: "error", message: "x", timestamp: "t" })).not.toThrow();
  });
});
