/** The wait before the next automatic connect. Only one can be running. */
export class ReconnectTimer {
  private timer: ReturnType<typeof setTimeout> | null = null;

  /** @returns true while a retry is waiting */
  get isPending(): boolean {
    return this.timer !== null;
  }

  /**
   * Wait for the next retry, in place of one that is waiting already.
   * @param delayMs how long
   * @param retry what to do then
   */
  start(delayMs: number, retry: () => void): void {
    this.cancel();
    this.timer = setTimeout(() => {
      this.timer = null;
      retry();
    }, delayMs);
  }

  /** Forget the retry that is waiting, if there is one. */
  cancel(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}

/** The timer of this window. */
export const reconnectTimer = new ReconnectTimer();
