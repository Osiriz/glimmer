import { describe, expect, it } from "vitest";
import { Logger } from "../../../src/shared/diagnostics/logger";
import { createRecentLog, RECENT_LOG_LINE_CHARS, RECENT_LOG_LINES } from "./recentLog";

/** @returns a logger and the end of its log */
function setup() {
  const logger = new Logger();
  const recent = createRecentLog();
  logger.addSink(recent.sink);
  return { logger, recent };
}

describe("createRecentLog", () => {
  it("keeps notices, warnings and errors in the format of the app's log file", () => {
    const { logger, recent } = setup();
    expect(recent.text()).toBe("");
    logger.debug("one");
    logger.info("two");
    logger.notice("three");
    logger.warn("four");
    logger.error("five\r\nsix\nseven");
    const lines = recent.text().split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/^\[\d{4}-[^\]]+\] \[NOTICE\] three$/);
    expect(lines[1]).toMatch(/\[WARN\] four$/);
    expect(lines[2]).toMatch(/\[ERROR\] five\\nsix\\nseven$/);
  });

  it("drops the oldest lines and the end of a long one", () => {
    const { logger, recent } = setup();
    for (let i = 0; i <= RECENT_LOG_LINES; i++) logger.warn(`line-${i}.`);
    logger.warn("x".repeat(RECENT_LOG_LINE_CHARS * 2));
    const lines = recent.text().split("\n");
    expect(lines).toHaveLength(RECENT_LOG_LINES);
    expect(lines[0]).toMatch(/line-2\.$/);
    expect(lines.at(-1)).toHaveLength(RECENT_LOG_LINE_CHARS);
  });

  it("masks paths and the serial number of a USB device", () => {
    const { logger, recent } = setup();
    logger.warn("open '/data/private/file' failed; /dev/serial/by-id/usb-Maker_SN12345-if00 is no display.");
    logger.warn("/dev/serial/by-id/usb-A_SN1 and /dev/serial/by-id/usb-B_SN2");
    expect(recent.text()).not.toMatch(/private|SN\d/);
    expect(recent.text()).toContain("/dev/serial/by-id/<name> is no display.");
  });
});
