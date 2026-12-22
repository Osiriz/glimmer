import { describe, expect, it } from "vitest";
import { isMessageKey } from "../../../../src/shared/i18n/messages";
import { DEFAULT_SETTINGS } from "../../../../src/shared/settings";
import { DISCORD_LIST_REASONS } from "../../../../src/sources/discord/model";
import { checkDiscord, discordReasonText } from "./check";

const TOKEN = `${"a".repeat(24)}.${"b".repeat(6)}.${"c".repeat(38)}`;
const draft = { ...DEFAULT_SETTINGS, discordGuildId: "123456789012345678", discordChannelId: "" };

describe("the form of Discord", () => {
  it("sends the server and the channel and stores a typed token", () => {
    expect(checkDiscord(draft, TOKEN, false)).toEqual({
      ok: true,
      patch: { discordGuildId: "123456789012345678", discordChannelId: "" },
      secrets: [{ channel: "discord:saveSecret", args: [TOKEN] }],
    });
    expect(checkDiscord(draft, "", true)).toMatchObject({ ok: true, secrets: [] });
  });

  it("refuses a missing token and one that is not a token", () => {
    expect(checkDiscord(draft, "", false)).toEqual({ ok: false, errors: { secret: "discord.tokenMissing" } });
    expect(checkDiscord(draft, "a b", false)).toEqual({
      ok: false,
      errors: { secret: "discord.tokenInvalid" },
    });
  });

  it("has a text for every reason a list could not be read", () => {
    for (const reason of DISCORD_LIST_REASONS) expect(isMessageKey(discordReasonText(reason))).toBe(true);
  });
});
