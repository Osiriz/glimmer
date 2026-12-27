/** What the page sends to `POST /api/own-card`. A file of its own, so that the page can use the type. */

import * as z from "zod";
import { ConnectionTextSchema, SetupToShowSchema } from "../../../src/sources/customapi/ipc";
import { OwnCardIdSchema, OwnCardSchema } from "../../../src/sources/customapi/ownCards";

/** A change of one own card. */
export const OwnCardChangeSchema = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("save"),
    id: OwnCardIdSchema,
    /** Whether the card is not in the list yet: one that was deleted meanwhile does not come back. */
    isNew: z.boolean(),
    setup: SetupToShowSchema,
    /** The typed address and login, null to keep the stored ones. */
    connection: ConnectionTextSchema.nullable(),
  }),
  OwnCardSchema.omit({ setup: true })
    .extend({ action: z.literal("look") })
    .strict(),
  z.strictObject({ action: z.literal("remove"), id: OwnCardIdSchema }),
]);
export type OwnCardChange = z.infer<typeof OwnCardChangeSchema>;
