/**
 * What the log says about an answer that is only complete in part: the card shows what it has and leaves a gap, so
 * without a line nobody could tell why. Like {@link OutageLog} it belongs to the service and not to a run.
 */

import type { SourceLog } from "./outageLog";

/** A part of an answer that could not be used. */
export interface MissingSection {
  /** A fixed identifier from our own code, never a text of the answer. */
  readonly name: string;
  /** The failure category; the same section failing in another way is reported again. */
  readonly kind: string;
  /** The text for the log, without secrets, addresses or names. */
  readonly report: string;
}

/** The missing sections of one source over all its runs. */
export class SectionLog {
  private readonly log: Pick<SourceLog, "notice" | "warn">;
  private readonly source: string;
  private reported = "";

  /**
   * @param log where the lines go
   * @param source the name at the start of every line ("Pi-hole")
   */
  constructor(log: Pick<SourceLog, "notice" | "warn">, source: string) {
    this.log = log;
    this.source = source;
  }

  /**
   * An answer arrived; written when other sections are missing than in the one before.
   * @param missing the sections that could not be used, in a fixed order
   */
  report(missing: readonly MissingSection[]): void {
    const key = missing.map(({ name, kind }) => `${name} ${kind}`).join();
    if (key === this.reported) return;
    this.reported = key;
    if (missing.length === 0) {
      this.log.notice(`${this.source}: the answer is complete again.`);
      return;
    }
    const list = missing.map(({ name, report }) => `${name}: ${report}`).join("; ");
    this.log.warn(`${this.source}: parts of the answer are missing (${list}).`);
  }

  /** Forget what was reported: the user changed the address or the secret. */
  reset(): void {
    this.reported = "";
  }
}
