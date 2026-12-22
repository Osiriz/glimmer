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
