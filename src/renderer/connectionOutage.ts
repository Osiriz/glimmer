/**
 * What the log says about a display that is not connected although it should be. A retry follows every few seconds, so
 * each different line is kept once per outage; when the display is back, one line says how long it was away. Otherwise a
 * port that another program holds would push the cause out of the log file within minutes.
 */

import { describeDuration } from "../shared/diagnostics/duration";
import type { Logger } from "../shared/diagnostics/logger";
import { logger } from "./elements";

/** The time from the first loss or failure to the next successful connect. */
export class ConnectionOutage {
  private readonly log: Pick<Logger, "info" | "notice" | "warn" | "error">;
  private readonly written = new Set<string>();
  private since: number | null = null;
  private failures = 0;
  private wasReset = false;

  /** @param log where the lines go */
  constructor(log: Pick<Logger, "info" | "notice" | "warn" | "error">) {
    this.log = log;
  }

  /**
   * Write a line that belongs to connecting, but only the first time until the display is connected.
   * @param level how bad it is
   * @param message the line
   */
  once(level: "warn" | "error", message: string): void {
    if (this.written.has(message)) {
      this.log.info(message);
      return;
    }
    this.written.add(message);
    this.log[level](message);
  }

  /**
   * The link dropped.
   * @param reason what noticed it
   */
  lost(reason: string): void {
    this.begin();
    this.once("warn", `Connection lost (${reason}) — trying to reconnect automatically.`);
  }

  /**
   * An attempt to connect failed.
   * @param error why
   */
  failed(error: unknown): void {
    this.begin();
    this.failures++;
    this.once("error", `Connection failed: ${error}`);
  }

  /** An automatic attempt found no device. */
  noDevice(): void {
    this.begin();
    this.once("warn", "No granted Turing port available — waiting for the device.");
  }

  /** The panel is being reset. */
  resetSent(): void {
    this.wasReset = true;
  }

  /** The display is connected: say how the outage went, if there was one. */
  connected(): void {
    if (this.since !== null) {
      this.log.notice(
        `Display connected again after ${describeDuration(Date.now() - this.since)} (failed attempts: ${this.failures}, hardware reset: ${this.wasReset ? "yes" : "no"}).`,
      );
    }
    this.clear();
  }

  /** Forget the outage: the display is connected, or the user does not want a connection any more. */
  clear(): void {
    this.written.clear();
    this.since = null;
    this.failures = 0;
    this.wasReset = false;
  }

  private begin(): void {
    this.since ??= Date.now();
  }
}

/** The outage of this window's display. */
export const outage = new ConnectionOutage(logger);
