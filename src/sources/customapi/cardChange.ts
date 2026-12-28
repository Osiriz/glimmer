/** Saving, recolouring and deleting one own card with its address: what is asked for, and what became of it. */

import * as z from "zod";
import { AppSettingsSchema } from "../../shared/settings";
import type { MessageKey } from "../../shared/i18n/messages";
import { CONNECTION_PATTERN } from "./connection";
import { CustomapiSetupSchema, fitsSettings } from "./model";
import { OwnCardIdSchema, OwnCardSchema } from "./ownCards";

// Shape only; the main process checks the address and the login in it (readConnection).
export const ConnectionTextSchema = z.string().regex(CONNECTION_PATTERN);

// Small enough to be saved with the request of the configuration page.
export const SetupToShowSchema = CustomapiSetupSchema.refine((setup) => fitsSettings(setup));

/**
 * A change of one own card. Only the card is sent, never the whole list: two open pages do not overwrite each other's
 * cards, and the request stays small.
 */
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

/** The settings a change of a card touches: the list, the selection and the rotation. */
const CardListSchema = AppSettingsSchema.pick({
  customapiCards: true,
  screenMode: true,
  switcherOrder: true,
});
export type CardList = z.infer<typeof CardListSchema>;

/** What became of a change. */
export const OwnCardOutcomeSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    /** The names of the settings that are different now. */
    changed: z.array(AppSettingsSchema.keyof()),
    settings: CardListSchema,
  }),
  z.object({
    ok: z.literal(false),
    error: z.enum([
      "ownCardExists",
      "ownCardGone",
      "ownCardsFull",
      "ownCardName",
      "writeFailed",
      /** The address could not be stored or deleted; the message says why. */
      "address",
    ]),
    message: z.string(),
  }),
]);
export type OwnCardOutcome = z.infer<typeof OwnCardOutcomeSchema>;
export type OwnCardProblem = Extract<OwnCardOutcome, { ok: false }>["error"];

/** The texts of the problems that both pages word alike. */
export const OWN_CARD_PROBLEM_TEXTS = {
  ownCardGone: "customapi.gone",
  // Only when the new card could not move to another id (the page of the server).
  ownCardExists: "customapi.nameTaken",
  ownCardName: "customapi.nameTaken",
  ownCardsFull: "customapi.tooMany",
} as const satisfies Partial<Record<OwnCardProblem, MessageKey>>;
