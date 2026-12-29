/** The reports of a HID device that nobody has read yet. */

/** The most reports that wait; the oldest is dropped. */
export const REPORT_QUEUE_MAX = 16;

/** Keeps what a device sends until it is asked for. */
export class ReportQueue {
  private readonly reports: Uint8Array[] = [];
  private readonly waiting: ((report: Uint8Array | null) => void)[] = [];

  /**
   * Keep a report, or hand it to who waits for one.
   * @param report the bytes
   */
  push(report: Uint8Array): void {
    const waiter = this.waiting.shift();
    if (waiter) {
      waiter(report);
      return;
    }
    this.reports.push(report);
    if (this.reports.length > REPORT_QUEUE_MAX) this.reports.shift();
  }

  /** Nothing more comes for now: whoever waits gets nothing. Reports that are here stay. */
  release(): void {
    for (const waiter of this.waiting.splice(0)) waiter(null);
  }

  /**
   * The next report.
   * @param timeoutMs the longest wait
   * @returns the bytes, null when nothing came in time
   */
  next(timeoutMs: number): Promise<Uint8Array | null> {
    const report = this.reports.shift();
    if (report) return Promise.resolve(report);
    return new Promise((resolve) => {
      const waiter = (value: Uint8Array | null) => {
        clearTimeout(timer);
        resolve(value);
      };
      const timer = setTimeout(() => {
        this.waiting.splice(this.waiting.indexOf(waiter), 1);
        resolve(null);
      }, timeoutMs);
      this.waiting.push(waiter);
    });
  }
}
