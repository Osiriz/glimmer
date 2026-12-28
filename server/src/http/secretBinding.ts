/**
 * A stored secret belongs to the address it was typed for. Whoever reaches the page could otherwise point the address of
 * Pi-hole, AdGuard Home, Unraid, Beszel or LibreHardwareMonitor at a machine of their own and let the server log in there with the stored
 * password, key or login. So a change of that address (host, port or scheme) deletes the secret of the source; it has
 * to be typed again for the new address. The other sources talk to a fixed address and need no binding.
 *
 * An address that was empty or unusable before binds nothing yet: a key saved before the address is typed stays.
 */

import type { IpcChannel } from "../../../src/shared/ipc";
import { AppSettingsSchema } from "../../../src/shared/settings";
import type { AppSettings } from "../../../src/shared/settings";
import { SECRET_MODES, SOURCES } from "../../../src/sources/registry";

/**
 * Which secrets lose their address with a change.
 * @param previous the settings before
 * @param next the settings after
 * @returns the channels that delete the secrets whose address changed
 */
export function secretsToClear(previous: AppSettings, next: AppSettings): IpcChannel[] {
  // The address of an own card is a part of its secret and changes with it.
  return SECRET_MODES.filter((mode) => mode !== "customapi")
    .filter((mode) => {
      const { address } = SOURCES[mode].secret;
      const before = address === null ? null : address.origin(previous);
      return before !== null && before !== address?.origin(next);
    })
    .map((mode) => `${mode}:clearSecret` as const);
}

/**
 * Whether a question of the page would take the stored login to another address than the saved one. The address is an
 * argument of the channel, because the app asks before it saves; the page saves first, so here it has to be the same.
 * @param channel the channel of the call
 * @param settings the settings now
 * @param args the arguments (untrusted; the channel itself refuses what is no address)
 * @returns true when the login must not go there
 */
export function asksOtherAddress(channel: string, settings: AppSettings, args: unknown): boolean {
  const asked: unknown = Array.isArray(args) ? args[0] : null;
  if (channel !== "beszel:systems" || typeof asked !== "string") return false;
  const { address } = SOURCES.beszel.secret;
  return address.origin({ ...settings, beszelUrl: asked }) !== address.origin(settings);
}

const TypedForSchema = AppSettingsSchema.partial();

/**
 * Whether a secret was typed for another address than the saved one: someone changed the address between the two
 * requests of the page, and the secret must not go there.
 * @param channel the channel of the call
 * @param settings the settings now
 * @param typedFor the settings the form sent with the secret (untrusted)
 * @returns true when the secret must not be stored
 */
export function typedForOtherAddress(channel: string, settings: AppSettings, typedFor: unknown): boolean {
  const mode = SECRET_MODES.find((name) => channel === `${name}:saveSecret`);
  const address = mode === undefined ? null : SOURCES[mode].secret.address;
  if (address === null) return false;
  const typed = TypedForSchema.safeParse(typedFor);
  if (!typed.success) return true;
  return address.origin({ ...settings, ...typed.data } as AppSettings) !== address.origin(settings);
}
