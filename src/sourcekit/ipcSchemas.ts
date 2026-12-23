/**
 * The IPC channels every card source has, as schemas of their arguments. A source adds its own (at least
 * `<name>:start`) in the `ipc.ts` of its folder.
 */

import * as z from "zod";

/** A channel without arguments. */
export const NO_ARGS = z.tuple([]);

/**
 * The channels that end a card and capture a frame of it.
 * @param source the name of the source
 * @returns the schemas of `<name>:stop` and `<name>:capture`
 */
export function cardChannels<S extends string>(source: S) {
  return { [`${source}:stop`]: NO_ARGS, [`${source}:capture`]: NO_ARGS } as Record<
    `${S}:stop` | `${S}:capture`,
    typeof NO_ARGS
  >;
}

/**
 * The channels of a stored key, token, password or login: whether there is one, saving and deleting it. None of them
 * ever answers with the secret.
 * @param source the name of the source
 * @param secret the schema of what is saved; several parts are stored joined by a colon (user name and password)
 * @returns the schemas of `<name>:status`, `<name>:saveSecret` and `<name>:clearSecret`
 */
export function secretChannels<S extends string, T extends z.ZodType<string[]>>(source: S, secret: T) {
  return {
    [`${source}:status`]: NO_ARGS,
    [`${source}:saveSecret`]: secret,
    [`${source}:clearSecret`]: NO_ARGS,
  } as Record<`${S}:status` | `${S}:clearSecret`, typeof NO_ARGS> & Record<`${S}:saveSecret`, T>;
}
