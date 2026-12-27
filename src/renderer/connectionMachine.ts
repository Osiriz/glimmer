/**
 * The state of the connection to the display, as a state machine without DOM and Web Serial: in which phase it is,
 * whether a connection is wanted, and what the automatic reconnect has to remember. connection.ts does the work and
 * reports what happened; only the methods here change the state, so impossible combinations (connecting while
 * closing, connected without a port) cannot exist.
 *
 *     idle -> connecting -> connected -> closing -> idle
 *
 * A failed attempt goes from connecting (or connected, when starting the content failed) back to idle. A disconnect
 * may start closing in every phase. The open port and the LCD are resources, not state: they stay on
 * `state`, and the timers in portList.ts and reconnectTimer.ts.
 */

import { shouldResetOnConnect } from "../shared/display/connectionLogic";

/** One try to connect. It stays the owner of the connection until that is closed or has failed. */
export interface ConnectAttempt {
  /** Whether the init sequence starts with a hardware RESET (see shouldResetOnConnect). */
  readonly resetFirst: boolean;
}

/** Where the connection is. */
export type ConnectionPhase =
  | { readonly kind: "idle" }
  | { readonly kind: "connecting"; readonly attempt: ConnectAttempt }
  | { readonly kind: "connected"; readonly attempt: ConnectAttempt; readonly portDesc: string }
  // The screen is turned off and the port is closed: no new frame may reach the display.
  | { readonly kind: "closing" };

const IDLE: ConnectionPhase = { kind: "idle" };

/** The connection's phase, the wish for a connection and the memory of the automatic reconnect. */
export class ConnectionMachine {
  private current: ConnectionPhase = IDLE;
  // True while the user (or autostart) wants a connection. Only a disconnect by the user or a dismissed chooser
  // clears it; a USB loss and a suspend leave it set, so the app reconnects by itself.
  private isWanted = false;
  // Retries since the last success: they set the backoff.
  private retries = 0;
  // A RESET was sent since the last success. It drops the USB link itself, so it must not repeat on every retry.
  private resetDone = false;
  private autoStartDone = false;
  // The computer sleeps, is about to, or has just woken up: nothing may connect by itself (D94).
  private asleep = false;

  /** @returns the phase now */
  get phase(): ConnectionPhase {
    return this.current;
  }

  /** @returns true while a connect attempt is in flight */
  get isConnecting(): boolean {
    return this.current.kind === "connecting";
  }

  /** @returns true while the session is being closed */
  get isClosing(): boolean {
    return this.current.kind === "closing";
  }

  /** @returns true while the user (or autostart) wants a connection */
  get wanted(): boolean {
    return this.isWanted;
  }

  /** @returns the retries since the last success */
  get reconnectAttempts(): number {
    return this.retries;
  }

  /** @returns true when a connection is wanted, nothing is connecting, connected or closing, and the computer is awake */
  get shouldReconnect(): boolean {
    return this.isWanted && !this.asleep && this.current.kind === "idle";
  }

  /**
   * The automatic connect after the start of the app: allowed once, and only while nothing else is going on.
   * @returns true for the one caller that may connect
   */
  claimAutoStart(): boolean {
    if (this.autoStartDone || this.asleep || this.current.kind !== "idle") return false;
    this.autoStartDone = true;
    return true;
  }

  /**
   * idle -> connecting. From now on a connection is wanted. A connect of the user also ends the pause of a sleep.
   * @returns the attempt, or null when something else is going on
   */
  beginConnect(): ConnectAttempt | null {
    if (this.current.kind !== "idle") return null;
    const attempt = { resetFirst: shouldResetOnConnect(this.retries, this.resetDone) };
    this.current = { kind: "connecting", attempt };
    this.isWanted = true;
    this.asleep = false;
    return attempt;
  }

  /**
   * Whether an attempt still owns the connection. After a disconnect it does not, even while its code is still
   * waiting for something: it must not touch a session any more, which may belong to a newer attempt.
   * @param attempt the attempt
   * @returns true while it is connecting or connected
   */
  owns(attempt: ConnectAttempt): boolean {
    return "attempt" in this.current && this.current.attempt === attempt;
  }

  /** The RESET of the running attempt was sent. */
  resetSent(): void {
    this.resetDone = true;
  }

  /**
   * connecting -> connected. The backoff starts from the beginning again, and the next loss may send a RESET.
   * @param attempt the attempt that succeeded
   * @param portDesc the description of the connected port
   * @throws Error when the attempt no longer owns the connection
   */
  established(attempt: ConnectAttempt, portDesc: string): void {
    if (!this.owns(attempt)) throw new Error("The session ended during initialization.");
    this.current = { kind: "connected", attempt, portDesc };
    this.retries = 0;
    this.resetDone = false;
    this.autoStartDone = true;
  }

  /**
   * connected -> closing, because the link dropped. A loss in another phase needs no handling: an attempt notices it
   * by itself, and an unplug often reports twice (the disconnect event and a failed write).
   * @returns true when the caller has to close the session
   */
  beginLoss(): boolean {
    if (this.current.kind !== "connected") return false;
    this.current = { kind: "closing" };
    return true;
  }

  /** any phase -> closing, for a disconnect. */
  beginDisconnect(): void {
    this.current = { kind: "closing" };
  }

  /** Back to idle: the session is closed, or the attempt found no device. */
  ended(): void {
    this.current = IDLE;
  }

  /** The user disconnected: no automatic reconnect. */
  stopWanting(): void {
    this.isWanted = false;
    this.resetDone = false;
  }

  /** The user dismissed the port chooser: no automatic reconnect, and the next attempt is a fresh one. */
  dismissed(): void {
    this.stopWanting();
    this.retries = 0;
  }

  /** The computer goes to sleep: no automatic connect until {@link wokeUp}. */
  fellAsleep(): void {
    this.asleep = true;
  }

  /** The computer is awake again and the display had time to start. */
  wokeUp(): void {
    this.asleep = false;
  }

  /** Another retry was scheduled: the next one waits longer. */
  retryScheduled(): void {
    this.retries++;
  }
}

/** The connection of this window. */
export const connection = new ConnectionMachine();
