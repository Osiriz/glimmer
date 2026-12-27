/** What a source module says about its secret (`<name>:status`): the answer is cut down to this, everywhere. */

import * as z from "zod";
import { OwnCardIdSchema } from "../../../src/sources/customapi/ownCards";

/**
 * What a status answer may contain: two booleans and the ids of the own cards with an address, nothing else (a path or
 * a stray secret is cut off).
 */
export const StatusAnswerSchema = z.object({
  hasKey: z.boolean(),
  encryptionAvailable: z.boolean(),
  stored: z.array(OwnCardIdSchema).optional(),
});

/** Whether a secret is stored. */
export interface SecretStatus {
  readonly hasKey: boolean;
  readonly encryptionAvailable: boolean;
  /** The own cards with a stored address. */
  readonly stored?: readonly string[] | undefined;
}
