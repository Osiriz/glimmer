/**
 * What the log says about the failures of a source: the first failure and every change of its kind, then once that the
 * source answers again. It belongs to the service and not to a run: the Content Source Switcher starts a source again
 * and again, and a server that is off must not be reported with every rotation.
 */

import { describeDuration } from "../../../shared/diagnostics/duration";

/** Where a source writes its log. */
export interface SourceLog {
  /** Only on the console of a development build. */
  info(message: string): void;
  /** Kept in the log file although it is no problem: the end of an outage. */
  notice(message: string): void;
  warn(message: string): void;
}

/** The failures of one source (or one feed) over all its runs. */
export class OutageLog {
  private readonly log: Pick<SourceLog, "notice" | "warn">;
  private readonly source: string;
  private readonly now: () => number;
  private kind: string | null = null;
  private failures = 0;
  private since = 0;

  /**
   * @param log where the lines go
   * @param source the name at the start of every line ("Unraid")
   * @param now the wall clock
   */
  constructor(log: Pick<SourceLog, "notice" | "warn">, source: string, now: () => number) {
    this.log = log;
    this.source = source;
    this.now = now;
  }

  /**
   * A request failed; written when the last one did not fail in the same way.
   * @param kind the failure category
   * @param report the text for the log (`NotedFailure.report`), without secrets, addresses or names
   * @param consequence what happens now, when it is not a retry ("stopped until the key is changed")
   */
  failed(kind: string, report: string, consequence?: string): void {
    if (this.kind === null) this.since = this.now();
    this.failures += 1;
    if (this.kind === kind) return;
    this.kind = kind;
    this.log.warn(
      `${this.source}: request failed (${report})${consequence === undefined ? "" : `; ${consequence}`}.`,
    );
  }

  /** A request was answered; written when it ends an outage. */
  answered(): void {
    if (this.kind === null) return;
    const duration = describeDuration(this.now() - this.since);
    this.log.notice(
      `${this.source}: answers again (failed requests: ${this.failures}, first one ${duration} ago).`,
    );
    this.reset();
  }

  /** Forget the outage without a line: the user changed the address or the secret, so the next failure is a new one. */
  reset(): void {
    this.kind = null;
    this.failures = 0;
  }
}
