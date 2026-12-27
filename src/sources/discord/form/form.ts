/**
 * The form of Discord with its server and channel lists, for the app window and the page of the server. Thin DOM code:
 * the rules are in `check.ts`.
 */

import { t } from "../../../shared/i18n/translate";
import { dropdown, statusLine } from "../../../sourcekit/form/controls";
import { button, el } from "../../../sourcekit/form/dom";
import type { FormParts, SourceForm } from "../../../sourcekit/form/formParts";
import { DiscordListSchema, type DiscordOption } from "../model";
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
  for (const item of items)
    select.append(el("option", { text: item.name === "" ? item.id : item.name, attrs: { value: item.id } }));
  if (current !== "" && !items.some((item) => item.id === current)) {
    select.append(el("option", { text: saved, attrs: { value: current } }));
  }
  select.value = current;
}

/** The lists of the form. */
interface ServerLists {
  readonly root: HTMLElement;
  /** Read the servers again while none is picked: the bot may have been invited since. */
  readonly lookAgain: () => void;
}

/**
 * The server and channel lists of the Discord source. They are read once the form is on the screen: the app builds all
 * forms when it starts, and nobody may be asked then. A new token reads them again.
 * @param parts what the form is built with
 * @returns the node and how to read the servers again
 */
function serverLists(parts: FormParts): ServerLists {
  const { draft } = parts;
  const status = statusLine();
  const guilds = dropdown(t("discord.server"), [], "", () => undefined);
  const channels = dropdown(t("discord.newestFrom"), [], "", () => undefined);
  /**
   * Read a list.
   * @param channel the channel to ask
   * @param args its arguments
   * @param stale whether the answer is no longer wanted
   * @returns the entries, or null when there are none to show (the line says why)
   */
  const read = async (
    channel: "discord:guilds" | "discord:channels",
    args: readonly string[],
    stale: () => boolean,
  ): Promise<readonly DiscordOption[] | null> => {
    const answer = await parts.ask(channel, args, DiscordListSchema);
    if (stale()) return null;
    if (answer.ok && answer.value.ok) {
      status.say("");
      return answer.value.items;
    }
    status.say(
      answer.ok ? t(answer.value.ok ? "discord.error" : discordReasonText(answer.value.reason)) : answer.text,
    );
    return null;
  };
  const showGuilds = (items: readonly DiscordOption[]): void =>
    fillOptions(guilds.select, t("discord.noServer"), t("discord.savedServer"), items, draft.discordGuildId);
  const showChannels = (items: readonly DiscordOption[]): void =>
    fillOptions(
      channels.select,
      t("discord.noChannel"),
      t("discord.savedChannel"),
      items,
      draft.discordChannelId,
    );
  const drawChannels = async (): Promise<void> => {
    const guild = draft.discordGuildId;
    channels.select.disabled = true;
    // The server was changed while the list was on its way: that change loads its own.
    const stale = (): boolean => guild !== draft.discordGuildId;
    const items = guild === "" ? [] : await read("discord:channels", [guild], stale);
    if (stale()) return;
    showChannels(items ?? []);
    channels.select.disabled = false;
  };
  const pick = (discordGuildId: string): void => {
    parts.change({ discordGuildId, discordChannelId: "" });
  };
  let newest = 0;
  /** Whether the servers were read with the stored token and one is picked. */
  let known = false;
  const drawGuilds = async (): Promise<void> => {
    newest += 1;
    const mine = newest;
    known = false;
    if (!parts.hasSecret) {
      status.say(t("discord.noToken"));
      return;
    }
    const items = await read("discord:guilds", [], () => mine !== newest);
    if (items === null) return;
    const [only] = items;
    if (draft.discordGuildId === "" && only !== undefined && items.length === 1) pick(only.id);
    known = draft.discordGuildId !== "";
    showGuilds(items);
    await drawChannels();
    if (items.length === 0) status.say(t("discord.noServers"));
  };
  guilds.select.addEventListener("change", () => {
    pick(guilds.select.value);
    // The channels of the server before are no choice any more.
    showChannels([]);
    void drawChannels();
  });
  channels.select.addEventListener("change", () => parts.set("discordChannelId", channels.select.value));
  showGuilds([]);
  showChannels([]);
  const reload = button(t("common.reload"), () => void drawGuilds(), { class: "btn-secondary btn-block" });
  const root = el(
    "div",
    { class: "form-row form-row--stack" },
    el("div", { class: "form-row" }, guilds.root, reload),
    channels.root,
    status.root,
  );
  new IntersectionObserver((entries) => {
    if (!known && entries.some((entry) => entry.isIntersecting)) void drawGuilds();
  }).observe(root);
  parts.drawnWithSecret(() => {
    known = false;
    if (root.checkVisibility()) void drawGuilds();
  });
  return {
    root,
    lookAgain: () => {
      if (parts.hasSecret && draft.discordGuildId === "") void drawGuilds();
    },
  };
}

/**
 * Build the form.
 * @param parts what it is built with
 * @returns the fields and their check
 */
export function discordForm(parts: FormParts): SourceForm {
  const token = parts.secret("common.botToken", {
    removeLabel: "common.removeStoredToken",
    placeholder: "common.botToken",
    maxLength: 256,
    info: {
      label: "discord.tokenInfoLabel",
      texts: ["discord.tokenInfo1", "discord.tokenInfo2", "discord.tokenInfo3"],
      links: [{ url: "https://discord.com/developers/applications", text: "discord.portal" }],
    },
  });
  const lists = serverLists(parts);
  return {
    nodes: [token.root, lists.root],
    check: () => {
      // The form is sent; a server picked by itself then starts the card.
      lists.lookAgain();
      return checkDiscord(parts.draft, token.input.value, parts.hasSecret);
    },
  };
}
