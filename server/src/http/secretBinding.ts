/**
 * A stored secret belongs to the address it was typed for. Whoever reaches the page could otherwise point the address of
 * Pi-hole, Unraid or LibreHardwareMonitor at a machine of their own and let the server log in there with the stored
 * password, key or login. So a change of that address (host, port or scheme) deletes the secret of the source; it has
 * to be typed again for the new address. The other sources talk to a fixed address and need no binding.
 *
 * An address that was empty or unusable before binds nothing yet: a key saved before the address is typed stays.
 */

import type { IpcChannel } from "../../../src/shared/ipc";
import type { AppSettings } from "../../../src/shared/settings";
import { SECRET_MODES, SOURCES } from "../../../src/sources/registry";

/** The settings that name an address a secret is bound to (a test compares them with the table of the sources). */
export const ADDRESS_KEYS = [
  "piholeUrl",
  "unraidUrl",
  "lhmHost",
  "lhmPort",
] as const satisfies readonly (keyof AppSettings)[];

/**
 * Whether a change names an address a secret is bound to.
 * @param patch the change (untrusted)
 * @returns true when it holds one of these settings
 */
export function namesBoundAddress(patch: unknown): boolean {
  return typeof patch === "object" && patch !== null && ADDRESS_KEYS.some((key) => Object.hasOwn(patch, key));
}

/**
 * Which secrets lose their address with a change.
 * @param previous the settings before
 * @param next the settings after
 * @returns the channels that delete the secrets whose address changed
 */
export function secretsToClear(previous: AppSettings, next: AppSettings): IpcChannel[] {
  return SECRET_MODES.filter((mode) => {
    const { address } = SOURCES[mode].secret;
    const before = address === null ? null : address.origin(previous);
    return before !== null && before !== address?.origin(next);
  }).map((mode) => `${mode}:clearSecret` as const);
}
