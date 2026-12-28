/** What a source module says about its secret (`<name>:status`): the answer is cut down to this, everywhere. */

import * as z from "zod";
import { KeptNameSchema } from "../../../src/sources/customapi/keptCards";
import type { KeptName } from "../../../src/sources/customapi/keptCards";
import { OwnCardIdSchema } from "../../../src/sources/customapi/ownCards";

/**
 * What a status answer may contain: two booleans, the ids of the own cards with an address and the names of those
 * this version cannot read, nothing else (a path or a stray secret is cut off).
 */
export const StatusAnswerSchema = z.object({
  hasKey: z.boolean(),
  encryptionAvailable: z.boolean(),
  stored: z.array(OwnCardIdSchema).optional(),
  kept: z.array(KeptNameSchema).optional(),
});

/** Whether a secret is stored. */
export interface SecretStatus {
  readonly hasKey: boolean;
  readonly encryptionAvailable: boolean;
  /** The own cards with a stored address. */
  readonly stored?: readonly string[] | undefined;
  /** The own cards this version cannot read. */
  readonly kept?: readonly KeptName[] | undefined;
}
