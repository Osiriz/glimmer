/**
 * The status/error card every card source can show instead of its data. Free of Electron/DOM access.
 */

import * as z from "zod";

/**
 * Why a status card is shown. A stable, language-independent code: code and
 * tests branch on it, never on the (translatable) title/detail text.
 */
export const MessageReasonSchema = z.enum([
  "no-credential",
  "unauthorized",
  "forbidden",
  "not-found",
  "offline",
  "rate-limited",
  "unresponsive",
  "internal",
  "idle",
  "unsupported",
]);
export type MessageReason = z.infer<typeof MessageReasonSchema>;

/** A status/error card ("API key invalid", "Steam unreachable", ...). */
export const MessageCardSchema = z.object({
  kind: z.literal("message"),
  reason: MessageReasonSchema,
  title: z.string(),
  detail: z.string(),
});
export type MessageCard = z.infer<typeof MessageCardSchema>;

/**
 * Build a status/error card.
 * @param reason the stable code of the situation
 * @param title the short headline
 * @param detail the explanation / next step for the user
 * @returns the message card
 */
export function messageCard(reason: MessageReason, title: string, detail: string): MessageCard {
  return { kind: "message", reason, title, detail };
}
