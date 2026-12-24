/**
 * Connection orchestration decisions, split out of connection.ts so the
 * autostart/reconnect/dropdown logic is unit-testable in Node without a DOM.
 *
 * These functions only transform plain data (port lists, state flags, string
 * values); the DOM/Web Serial side effects live in connection.ts.
 */

import { t } from "../i18n/translate";
import { Orientation } from "./panelDriver";
import { describePort, portKey, type PortLike } from "./deviceMatcher";

/** A single <option> for the port dropdown, ready to render. */
export interface PortOption {
  value: string;
  text: string;
}

/**
 * Map a <select> string value to a display orientation.
 * @param value the raw select value ("landscape", "reverse_portrait", …)
 * @returns the matching orientation, PORTRAIT for unknown values */
export function orientationFromString(value: string): Orientation {
  switch (value) {
    case "landscape":
      return Orientation.LANDSCAPE;
    case "reverse_portrait":
      return Orientation.REVERSE_PORTRAIT;
    case "reverse_landscape":
      return Orientation.REVERSE_LANDSCAPE;
    default:
      return Orientation.PORTRAIT;
  }
}

/**
 * Build the port dropdown options: a placeholder when no granted ports exist,
 * otherwise one entry per port labelled with its description. Simulated
 * displays (development builds) follow the granted ports; their values
 * continue the numbering, so a value is always an index into both lists
 * together.
 * @param ports the granted Turing ports to list
 * @param simulated the simulated displays to list after them
 * @returns the dropdown options */
export function buildPortOptions(
  ports: readonly PortLike[],
  simulated: readonly PortLike[] = [],
): PortOption[] {
  const granted =
    ports.length === 0
      ? [{ value: "", text: t("device.noPort") }]
      : ports.map((port, index) => ({
          value: String(index),
          text: t("device.portOption", { port: describePort(port) }),
        }));
  const fake = simulated.map((port, index) => ({
    value: String(ports.length + index),
    text: t("device.simulatedOption", { port: describePort(port) }),
  }));
  return [...granted, ...fake];
}

/**
 * True when the current dropdown options already match the desired ones
 * (avoids rebuilding the DOM list on every poll).
 * @param next the desired options
 * @param current the current <option> elements (value + text)
 * @returns true when the lists are identical */
export function portOptionsEqual(
  next: readonly PortOption[],
  current: ArrayLike<{ value: string; textContent: string | null }>,
): boolean {
  if (next.length !== current.length) return false;
  return next.every((option, index) => {
    const cur = current[index];
    return cur !== undefined && cur.value === option.value && cur.textContent === option.text;
  });
}

/**
 * Decide whether a connect attempt starts with a hardware RESET. Only an
 * automatic reconnect after an unplanned loss resets, and at most once per
 * loss episode: the RESET itself drops the USB link, so resetting on every
 * retry would turn each attempt into a new loss (endless reset loop).
 * @param reconnectAttempts consecutive failed/pending reconnect attempts
 * @param resetDoneThisEpisode a RESET was already sent since the last success
 * @returns true when this attempt should send a RESET first */
export function shouldResetOnConnect(reconnectAttempts: number, resetDoneThisEpisode: boolean): boolean {
  return reconnectAttempts > 0 && !resetDoneThisEpisode;
}

/**
 * Pick the panel's port after it re-enumerated (e.g. after a RESET). The
 * SerialPort object can change, so match by stable key first and fall back to
 * the only/first Turing port.
 * @param ports the granted Turing ports currently present
 * @param previousKey the portKey of the port used before the RESET
 * @returns the matching port, or null when none is present (yet) */
export function pickReappearedPort<P extends PortLike>(
  ports: readonly P[],
  previousKey: string | undefined,
): P | null {
  if (previousKey !== undefined) {
    const same = ports.find((p) => portKey(p) === previousKey);
    if (same) return same;
  }
  return ports[0] ?? null;
}
