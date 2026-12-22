/**
 * The guard of an async start against a racing stop, shared by the template-card sources
 * (`templateSourceIpc.ts`). Electron-free, so the Docker variant can use it too.
 */

/** Error message of a start that was cancelled by a concurrent stop. */
export const START_ABORTED = "Start aborted.";

/** A running start request, see StartGuard. */
export interface StartTicket {
  /** True once stop() was called after this start began. */
  aborted(): boolean;
  /** True while no newer start began (only then may this start close the shared host). */
  isLatest(): boolean;
}

/**
 * Detects a stop() that arrives while an async start is still awaiting (key
 * load, view load). Such a start must not open the view or start polling
 * afterwards, otherwise the source would run forever without being selected.
 */
export class StartGuard {
  private generation = 0;
  private sequence = 0;

  /**
   * Register a new start.
   * @returns the ticket to check after every await of the start
   */
  begin(): StartTicket {
    const generation = this.generation;
    const sequence = ++this.sequence;
    return {
      aborted: () => this.generation !== generation,
      isLatest: () => this.sequence === sequence,
    };
  }

  /** Abort all starts that are currently in flight (call on stop). */
  cancel(): void {
    this.generation++;
  }
}
