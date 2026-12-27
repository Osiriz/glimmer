/** What the form of Discord may save and when it is valid, and the texts for a list that could not be read. */

import type { MessageKey } from "../../../shared/i18n/messages";
import type { AppSettings } from "../../../shared/settings";
import { DISCORD_TOKEN_PATTERN, type DiscordListReason } from "../model";
import { checkSecret, formCheck, type FormCheck, pick, saveSecret } from "../../../sourcekit/form/check";

/**
 * Check the form.
 * @param draft the settings of the controls
 * @param token the typed bot token
 * @param stored whether a token is stored
 * @returns what to save, or the text of the wrong field
 */
export function checkDiscord(draft: AppSettings, token: string, stored: boolean): FormCheck {
  const typed = token.trim();
  return formCheck(
    {
      secret: checkSecret(typed, stored, {
        pattern: DISCORD_TOKEN_PATTERN,
        invalid: "discord.tokenInvalid",
        missing: "discord.tokenMissing",
      }),
    },
    pick(draft, ["discordGuildId", "discordChannelId"]),
    saveSecret("discord:saveSecret", typed),
  );
}

/** The text of every reason a Discord list could not be read. */
const DISCORD_TEXTS: Readonly<Record<DiscordListReason, MessageKey>> = {
  "no-token": "discord.noToken",
  unauthorized: "discord.unauthorized",
  "not-found": "discord.notFound",
  "rate-limited": "discord.rateLimited",
  unreachable: "discord.unreachable",
  error: "discord.error",
};

/**
 * The text for a Discord list that could not be read.
 * @param reason the reason the host gave
 * @returns the catalogue key
 */
export function discordReasonText(reason: DiscordListReason): MessageKey {
  return DISCORD_TEXTS[reason];
}
