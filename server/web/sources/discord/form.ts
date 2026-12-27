/** The form of Discord with its server and channel lists. Thin DOM code: the rules are in `check.ts`. */

import { t } from "../../../../src/shared/i18n/translate";
import { DiscordListSchema, type DiscordOption } from "../../../../src/sources/discord/model";
import { dropdown } from "../../../../src/sourcekit/form/controls";
import { button, el } from "../../../../src/sourcekit/form/dom";
import { failure, type FormKit, type SourceForm, statusLine } from "../../ui/formKit";
import { checkDiscord, discordReasonText } from "./check";

/**
 * Fill a dropdown of Discord entries.
 * @param select the dropdown
 * @param empty the text of the entry for "none"
 * @param saved the text for a saved entry that is not in the list
 * @param items the entries
 * @param current the saved id
 */
function fillOptions(
  select: HTMLSelectElement,
  empty: string,
  saved: string,
  items: readonly DiscordOption[],
  current: string,
): void {
  select.replaceChildren(el("option", { text: empty, attrs: { value: "" } }));
  for (const item of items) select.append(el("option", { text: item.name, attrs: { value: item.id } }));
  if (current !== "" && !items.some((item) => item.id === current)) {
    select.append(el("option", { text: saved, attrs: { value: current } }));
  }
  select.value = current;
}

/**
 * The server and channel lists of the Discord source.
 * @param kit what the form is built with
 * @returns the node
 */
function serverLists(kit: FormKit): HTMLElement {
  const status = statusLine();
  const guilds = dropdown(t("discord.server"), [], "", () => undefined);
  const channels = dropdown(t("discord.newestFrom"), [], "", () => undefined);
  const load = async (
    channel: string,
    args: readonly unknown[],
    stale: () => boolean = () => false,
  ): Promise<readonly DiscordOption[] | null> => {
    const answer = await kit.ctx.api.call(channel, args);
    if (stale()) return null;
    if (!answer.ok) {
      status.say(failure(answer.problem));
      return null;
    }
    const list = DiscordListSchema.safeParse(answer.value);
    if (!list.success) {
      status.say(t("web.error.refused"));
      return null;
    }
    if (!list.data.ok) {
      status.say(t(discordReasonText(list.data.reason)));
      return null;
    }
    status.say(list.data.items.length === 0 ? t("discord.noServers") : "");
    return list.data.items;
  };
  const drawChannels = async (): Promise<void> => {
    const guild = kit.draft.discordGuildId;
    // The server was changed while the list was on its way: that change loads its own.
    const stale = (): boolean => guild !== kit.draft.discordGuildId;
    const items = guild === "" ? [] : ((await load("discord:channels", [guild], stale)) ?? []);
    if (stale()) return;
    fillOptions(
      channels.select,
      t("discord.noChannel"),
      t("discord.savedChannel"),
      items,
      kit.draft.discordChannelId,
    );
  };
  const drawGuilds = async (): Promise<void> => {
    const hasToken = kit.hasSecret;
    if (!hasToken) status.say(t("discord.noToken"));
    const items = hasToken ? await load("discord:guilds", []) : null;
    fillOptions(
      guilds.select,
      t("discord.noServer"),
      t("discord.savedServer"),
      items ?? [],
      kit.draft.discordGuildId,
    );
    await drawChannels();
  };
  guilds.select.addEventListener("change", () => {
    kit.draft.discordGuildId = guilds.select.value;
    kit.set("discordChannelId", "");
    void drawChannels();
  });
  channels.select.addEventListener("change", () => {
    kit.set("discordChannelId", channels.select.value);
  });
  void drawGuilds();
  const reload = button(t("common.reload"), () => void drawGuilds(), { class: "btn-secondary btn-block" });
  return el(
    "div",
    { class: "form-row form-row--stack" },
    el("div", { class: "form-row" }, guilds.root, reload),
    channels.root,
    status.root,
  );
}

/**
 * Build the form.
 * @param kit what it is built with
 * @returns the fields and their check
 */
export function discordForm(kit: FormKit): SourceForm {
  const token = kit.secret("common.botToken", {
    removeLabel: "common.removeStoredToken",
    info: {
      label: "discord.tokenInfoLabel",
      texts: ["discord.tokenInfo1", "discord.tokenInfo2", "discord.tokenInfo3"],
      links: [{ url: "https://discord.com/developers/applications", text: "discord.portal" }],
    },
  });
  return {
    nodes: [token.root, serverLists(kit)],
    check: () => checkDiscord(kit.draft, token.input.value, kit.hasSecret),
  };
}
