/**
 * Discord content mode (renderer side): the bot token, the server and channel dropdowns, starting
 * and stopping the template view, and capturing its frames for the display.
 *
 * The token is only ever sent to the main process (encrypted storage) — it is never kept in the
 * renderer, localStorage or the logs. The server and channel lists are read through the main
 * process with the stored token; the picked IDs are settings. The card itself is rendered by the
 * template view in the main process; this module captures its frames whenever the template
 * reports that it painted a new card (no polling).
 */

import { isViewOpen } from "../../../renderer/activeView";
import type { MessageKey } from "../../../shared/i18n/messages";
import { t } from "../../../shared/i18n/translate";
import { logger } from "../../../renderer/elements";
import { discord } from "./bridge";
import {
  discordChannelSelect,
  discordClearTokenBtn,
  discordForm,
  discordGuildSelect,
  discordLoadBtn,
  discordReloadBtn,
  discordStatus,
  discordTokenInput,
} from "./elements";
import { fillDiscordSelect } from "./selects";
import { ipcErrorMessage } from "../../../renderer/ipcErrors";
import { saveSettings } from "../../../renderer/settings";
import { state } from "../../../renderer/state";
import {
  removeStoredSecret,
  startTemplateCard,
  wireCardSignals,
} from "../../../sourcekit/options/templateCard";
import { setSecretStored } from "../../../renderer/trayModes";
import { DISCORD_TOKEN_PATTERN, DiscordListSchema, DiscordStatusSchema } from "../model";
import type { DiscordListReason, DiscordOption, DiscordStatus } from "../model";
import { discordState } from "./state";

/** The text the user is told (catalogue key) when a list could not be read. */
const LIST_KEYS: Readonly<Record<DiscordListReason, MessageKey>> = {
  "no-token": "discord.noToken",
  unauthorized: "discord.unauthorized",
  "not-found": "discord.notFound",
  "rate-limited": "discord.rateLimited",
  unreachable: "discord.unreachable",
  error: "discord.error",
};

/** True once the server list was read with the current token (it is read once per token). */
let guildsLoaded = false;

/**
 * Show a line below the form.
 * @param text the status text ("" clears it)
 */
function setStatus(text: string): void {
  discordStatus.textContent = text;
}

/**
 * Whether the card is on the display right now (a changed choice must then be applied at once).
 * @returns true while the Discord mode is active and its card is loaded
 */
function cardIsRunning(): boolean {
  return state.screenMode === "discord" && isViewOpen();
}

/**
 * Query the token store and reflect it in the form (placeholder, "remove" button).
 * @returns the status, or null when it could not be read
 */
export async function refreshDiscordStatus(): Promise<DiscordStatus | null> {
  try {
    const status = DiscordStatusSchema.parse(await discord.status());
    discordTokenInput.placeholder = status.hasKey ? t("common.storedKeepEmpty") : t("common.botToken");
    discordClearTokenBtn.hidden = !status.hasKey;
    setSecretStored("discord", status.hasKey);
    return status;
  } catch (error) {
    logger.warn(`Discord status unreadable: ${ipcErrorMessage(error)}`);
    return null;
  }
}

/**
 * Read a list through the main process.
 * @param request the bridge call
 * @returns the entries, or null when the list could not be read (the reason is shown)
 */
async function readList(request: () => Promise<unknown>): Promise<DiscordOption[] | null> {
  try {
    const list = DiscordListSchema.parse(await request());
    if (list.ok) return list.items;
    setStatus(t(LIST_KEYS[list.reason]));
  } catch (error) {
    setStatus(ipcErrorMessage(error));
    logger.warn(`Discord list unreadable: ${ipcErrorMessage(error)}`);
  }
  return null;
}

/** Read the text channels of the picked server into the channel dropdown. */
async function loadChannels(): Promise<void> {
  const guildId = discordState.guildId;
  const channels = guildId === "" ? [] : await readList(() => discord.channels(guildId));
  // The server was changed while the list was on its way: that change loads its own.
  if (channels === null || guildId !== discordState.guildId) return;
  discordState.channelId = fillDiscordSelect(
    discordChannelSelect,
    channels,
    discordState.channelId,
    t("discord.noChannel"),
  );
  saveSettings();
}

/**
 * Read the servers the bot is in into the server dropdown (then the channels of the picked one).
 * The only server is picked by itself; a saved server the bot is no longer in is dropped.
 * @returns how many servers the bot is in, or null when the list could not be read (the status says why)
 */
export async function loadDiscordGuilds(): Promise<number | null> {
  discordReloadBtn.disabled = true;
  try {
    const guilds = await readList(() => discord.guilds());
    if (guilds === null) return null;
    guildsLoaded = true;
    const wanted = discordState.guildId === "" && guilds.length === 1 ? guilds[0]!.id : discordState.guildId;
    const picked = fillDiscordSelect(discordGuildSelect, guilds, wanted, t("discord.noServer"));
    if (picked !== discordState.guildId) discordState.channelId = "";
    discordState.guildId = picked;
    if (guilds.length === 0) setStatus(t("discord.noServers"));
    else setStatus("");
    await loadChannels();
    return guilds.length;
  } finally {
    discordReloadBtn.disabled = false;
  }
}

/**
 * Whether the server list has to be read (again): never read with this token yet, or no server is
 * picked (the bot may have been invited since).
 * @returns true when the list should be read
 */
function needsGuildList(): boolean {
  return !guildsLoaded || discordState.guildId === "";
}

/**
 * Open the template view and connect to the picked server. The first card arrives later; its
 * "painted" signal triggers the capture.
 */
export async function loadDiscord(): Promise<void> {
  await startTemplateCard({
    mode: "discord",
    label: "Discord",
    bridge: discord,
    loadButton: discordLoadBtn,
    setStatus,
    start: () => discord.start(discordState.guildId, discordState.channelId),
  });
}

/**
 * Start the card from the saved settings if a token is stored and a server is picked (used when
 * the mode is selected and after the display connected). The server list is read once per token.
 */
export async function autoLoadDiscord(): Promise<void> {
  const status = await refreshDiscordStatus();
  if (!status?.hasKey) return;
  if (needsGuildList()) void loadDiscordGuilds();
  if (discordState.guildId !== "") await loadDiscord();
}

/**
 * Handle the form submit: store a newly entered token, read the servers, then start the card.
 * @param event the submit event (prevented by default)
 */
async function submitDiscordForm(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  const token = discordTokenInput.value.trim();
  discordTokenInput.setCustomValidity("");
  if (token) {
    if (!DISCORD_TOKEN_PATTERN.test(token)) {
      discordTokenInput.setCustomValidity(t("discord.tokenInvalid"));
      discordTokenInput.reportValidity();
      discordTokenInput.focus();
      return;
    }
    try {
      await discord.saveSecret(token);
      discordTokenInput.value = "";
      guildsLoaded = false;
    } catch (error) {
      setStatus(ipcErrorMessage(error));
      return;
    }
  }
  const status = await refreshDiscordStatus();
  if (!status?.hasKey) {
    setStatus(t("discord.tokenMissing"));
    discordTokenInput.focus();
    return;
  }
  if (needsGuildList()) {
    // A failed read or a bot without servers has told the user why; nothing more to say then.
    const count = await loadDiscordGuilds();
    if (count === null || count === 0) return;
  }
  if (discordState.guildId === "") {
    setStatus(t("discord.pickServerFirst"));
    return;
  }
  await loadDiscord();
}

/** A server was picked: read its channels and, when the card runs, show the new server. */
async function pickGuild(): Promise<void> {
  discordState.guildId = discordGuildSelect.value;
  discordState.channelId = "";
  saveSettings();
  await loadChannels();
  if (cardIsRunning() && discordState.guildId !== "") await loadDiscord();
}

/** A channel was picked: save it and, when the card runs, show its messages. */
async function pickChannel(): Promise<void> {
  discordState.channelId = discordChannelSelect.value;
  saveSettings();
  if (cardIsRunning()) await loadDiscord();
}

/** Delete the stored token and stop the card. */
async function removeToken(): Promise<void> {
  guildsLoaded = false;
  await removeStoredSecret({
    source: "discord",
    clear: () => discord.clearSecret(),
    setStatus,
    message: t("discord.tokenDeleted"),
    refresh: refreshDiscordStatus,
  });
}

/** Wire the Discord form and the "card painted" signal of the template view. */
export function wireDiscordControls(): void {
  discordForm.addEventListener("submit", (event) => void submitDiscordForm(event));
  discordTokenInput.addEventListener("input", () => discordTokenInput.setCustomValidity(""));
  discordGuildSelect.addEventListener("change", () => void pickGuild());
  discordChannelSelect.addEventListener("change", () => void pickChannel());
  discordReloadBtn.addEventListener("click", () => void loadDiscordGuilds());
  discordClearTokenBtn.addEventListener("click", () => void removeToken());
  wireCardSignals("discord", discord);
}
