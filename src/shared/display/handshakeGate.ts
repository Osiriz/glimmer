/**
 * Remembers which displays did not answer a handshake that may restart them, so that nothing is sent to them again until the
 * user tries again. One instance per run of the app or the server, keyed by the USB IDs of the display.
 */
export class HandshakeGate {
  private readonly successes = new Set<string>();
  private readonly blocked = new Set<string>();

  /**
   * A handshake succeeded.
   * @param key the display
   */
  succeeded(key: string): void {
    this.successes.add(key);
    this.blocked.delete(key);
  }

  /**
   * A handshake failed. Without an earlier success the display is blocked.
   * @param key the display
   */
  failed(key: string): void {
    if (!this.successes.has(key)) this.blocked.add(key);
  }

  /**
   * Whether a handshake with the display has ever succeeded.
   * @param key the display
   * @returns true after a success
   */
  hasSucceeded(key: string): boolean {
    return this.successes.has(key);
  }

  /**
   * Whether nothing may be sent to the display.
   * @param key the display
   * @returns true after a failure without an earlier success, until `allowAgain()`
   */
  isBlocked(key: string): boolean {
    return this.blocked.has(key);
  }

  /** The user tries again: every display may be asked once more. */
  allowAgain(): void {
    this.blocked.clear();
  }
}
