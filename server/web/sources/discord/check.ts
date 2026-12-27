/** What the form of Discord may send and when it is valid, and the texts for a list that could not be read. */

import type { MessageKey } from "../../../../src/shared/i18n/messages";
import type { AppSettings } from "../../../../src/shared/settings";
import { DISCORD_TOKEN_PATTERN, type DiscordListReason } from "../../../../src/sources/discord/model";
import {
  checkSecret,
  formCheck,
  type FormCheck,
  pick,
  saveSecret,
} from "../../../../src/sourcekit/form/check";

/**
 * Check the form.
 * @param draft the settings of the controls
 * @param token the typed bot token
 * @param stored whether the server holds a token
 * @returns what to send, or the text of the wrong field
 */
export function checkDiscord(draft: AppSettings, token: string, stored: boolean): FormCheck {
  return formCheck(
    {
      secret: checkSecret(token, stored, {
        pattern: DISCORD_TOKEN_PATTERN,
        invalid: "discord.tokenInvalid",
        missing: "discord.tokenMissing",
      }),
    },
    pick(draft, ["discordGuildId", "discordChannelId"]),
    saveSecret("discord:saveSecret", token),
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
 * @param reason the reason the server gave
 * @returns the catalogue key
 */
export function discordReasonText(reason: DiscordListReason): MessageKey {
  return DISCORD_TEXTS[reason];
}
