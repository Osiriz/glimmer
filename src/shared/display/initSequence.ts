/**
 * Display initialization sequence that runs once the serial port is open.
 * Split out of connection.ts so the reset → close → reopen ordering is
 * unit-testable in Node without Web Serial or a DOM.
 *
 * Why the reopen matters: Cmd.RESET reboots the panel, which drops and
 * re-enumerates the USB device. The SerialPort that sent the RESET is dead
 * afterwards, so every further command must go through a freshly opened
 * session. The Python original does the same (Reset → closeSerial →
 * sleep 5 s → openSerial).
 */

import { backlightLevel, type PanelCapabilities } from "./panelDriver";

/** Time the panel needs to reboot after Cmd.RESET (Python original: 5 s). */
export const RESET_REBOOT_MS = 5000;

/** Minimal LCD surface the init sequence drives. */
export interface InitLcd {
  readonly capabilities: Pick<PanelCapabilities, "dimming">;
  reset(): Promise<void>;
  screenOn(): Promise<void>;
  setBrightness(level: number): Promise<void>;
}

/** Side effects the init sequence needs; injected so tests can fake them. */
export interface InitSequenceDeps<L extends InitLcd> {
  /** Close the current serial session (streams, send loop, port). */
  closeSession(): Promise<void>;
  /** Wait for the panel to re-enumerate and open a fresh session on it. */
  reopenSession(): Promise<L>;
  /** Send the selected orientation through the currently active session. */
  applyOrientation(): Promise<void>;
  /** Delay helper (fake timers in tests). */
  sleep(ms: number): Promise<void>;
  /** Info-level log sink. */
  log(message: string): void;
}

/** Options for one init run. */
export interface InitSequenceOptions {
  /** Send a hardware RESET first (auto-reconnect after an unplanned loss of a panel that has one). */
  resetFirst: boolean;
  /** Backlight level to apply (already clamped by the caller), read when it is sent: a reset takes seconds, in which the
   *  user may pick another one. */
  brightness: () => number;
}

/**
 * Initialize the panel with pacing (cheap panels drop back-to-back commands).
 * With `resetFirst`, the panel is reset and the session reopened before the
 * regular init commands run, so they never target the dead pre-reset port.
 * @param lcd the LCD of the freshly opened session
 * @param options whether to reset first and which brightness to apply
 * @param deps injected side effects (session close/reopen, sleep, log)
 * @returns the LCD of the session that is live after the init
 */
export async function runInitSequence<L extends InitLcd>(
  lcd: L,
  options: InitSequenceOptions,
  deps: InitSequenceDeps<L>,
): Promise<L> {
  let active = lcd;
  if (options.resetFirst) {
    deps.log("Connection loss detected — sending a hardware reset to the display.");
    await active.reset();
    await deps.closeSession();
    await deps.sleep(RESET_REBOOT_MS);
    active = await deps.reopenSession();
    deps.log("Display reopened after the reset.");
  }
  await active.screenOn();
  await deps.sleep(150);
  await active.setBrightness(backlightLevel(active.capabilities, options.brightness()));
  await deps.sleep(150);
  // Send orientation twice: some panels need it again after the power-on ramp.
  await deps.applyOrientation();
  await deps.sleep(200);
  await deps.applyOrientation();
  await deps.sleep(200);
  return active;
}
