import { beforeEach, describe, expect, it, vi } from "vitest";

const { controls, bridge, selects, tray } = vi.hoisted(() => {
  /** Minimal stand-in for a DOM control that can fire events. */
  class FakeControl extends EventTarget {
    value = "";
    textContent = "";
    placeholder = "";
    disabled = false;
    hidden = false;
    focus = vi.fn();
    setCustomValidity = vi.fn();
    reportValidity = vi.fn();
  }
  return {
    controls: {
      discordForm: new FakeControl(),
      discordTokenInput: new FakeControl(),
      discordGuildSelect: new FakeControl(),
      discordChannelSelect: new FakeControl(),
      discordReloadBtn: new FakeControl(),
      discordLoadBtn: new FakeControl(),
      discordClearTokenBtn: new FakeControl(),
      discordStatus: new FakeControl(),
    },
    bridge: {
      status: vi.fn(),
      saveSecret: vi.fn(),
      clearSecret: vi.fn(),
      guilds: vi.fn(),
      channels: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    },
    selects: {
      // Like the real one: the selected ID when it is in the list, else "".
      fill: vi.fn((_select: unknown, items: readonly { id: string }[], selected: string) =>
        items.some((item) => item.id === selected) ? selected : "",
      ),
    },
    tray: { setSecretStored: vi.fn() },
  };
});

vi.mock("./elements", () => controls);
vi.mock("./bridge", () => ({ discord: bridge }));
vi.mock("../../../renderer/elements", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../../../sourcekit/options/templateCard", () => ({
  startTemplateCard: vi.fn(() => Promise.resolve()),
  removeStoredSecret: vi.fn(() => Promise.resolve()),
  wireCardSignals: vi.fn(),
}));
vi.mock("../../../renderer/settings", () => ({ saveSettings: vi.fn() }));
vi.mock("../../../renderer/trayModes", () => tray);
vi.mock("./selects", () => ({
  fillDiscordSelect: selects.fill,
}));

import {
  autoLoadDiscord,
  loadDiscord,
  loadDiscordGuilds,
  refreshDiscordStatus,
  wireDiscordControls,
} from "./options";
import { t } from "../../../shared/i18n/translate";
import { logger } from "../../../renderer/elements";
import { saveSettings } from "../../../renderer/settings";
import { state } from "../../../renderer/state";
import {
  removeStoredSecret,
  startTemplateCard,
  wireCardSignals,
} from "../../../sourcekit/options/templateCard";
import { discordState } from "./state";

// Placeholder until a promise hands out its settle function.
const noop = (): void => undefined;

const TOKEN = `${"M".repeat(26)}.${"G".repeat(6)}.${"x".repeat(38)}`;
const GUILD = "123456789012345678";
const OTHER_GUILD = "290926798626999999";
const CHANNEL = "223456789012345678";

// Let pending promises finish.
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

// Submit the form.
async function submit(): Promise<Event> {
  const event = new Event("submit", { cancelable: true });
  controls.discordForm.dispatchEvent(event);
  await settle();
  await settle();
  return event;
}

// Pick an entry of a dropdown.
async function pick(select: (typeof controls)["discordGuildSelect"], value: string): Promise<void> {
  select.value = value;
  select.dispatchEvent(new Event("change"));
  await settle();
}

// The spec the last card start was given.
function lastSpec() {
  const spec = vi.mocked(startTemplateCard).mock.calls.at(-1)?.[0];
  if (!spec) throw new Error("the card was not started");
  return spec;
}

// Wire the controls once; the listeners stay for every test.
wireDiscordControls();
const signalWiring = [...vi.mocked(wireCardSignals).mock.calls];

beforeEach(async () => {
  // Removing the token also forgets that the server list was read.
  controls.discordClearTokenBtn.dispatchEvent(new Event("click"));
  await settle();
  vi.clearAllMocks();
  for (const control of Object.values(controls)) {
    control.value = "";
    control.textContent = "";
    control.disabled = false;
  }
  bridge.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
  bridge.guilds.mockResolvedValue({ ok: true, items: [{ id: GUILD, name: "Server" }] });
  bridge.channels.mockResolvedValue({ ok: true, items: [{ id: CHANNEL, name: "general" }] });
  bridge.saveSecret.mockResolvedValue(undefined);
  Object.assign(state, {
    screenMode: "test",
    activeView: null,
  });
  Object.assign(discordState, { guildId: "", channelId: "" });
});

describe("wireDiscordControls", () => {
  it("connects the painted and connected signals of the template view", () => {
    expect(signalWiring).toEqual([["discord", bridge]]);
  });
});

describe("refreshDiscordStatus", () => {
  it("reflects a stored token", async () => {
    await expect(refreshDiscordStatus()).resolves.toEqual({ hasKey: true, encryptionAvailable: true });
    expect(controls.discordClearTokenBtn.hidden).toBe(false);
    expect(controls.discordTokenInput.placeholder).not.toBe("");
    expect(tray.setSecretStored).toHaveBeenCalledWith("discord", true);
  });

  it("reflects a missing token", async () => {
    bridge.status.mockResolvedValue({ hasKey: false, encryptionAvailable: true });
    await refreshDiscordStatus();
    expect(controls.discordClearTokenBtn.hidden).toBe(true);
    expect(tray.setSecretStored).toHaveBeenCalledWith("discord", false);
  });

  it("returns null when the status cannot be read", async () => {
    bridge.status.mockRejectedValue(new Error("ipc down"));
    await expect(refreshDiscordStatus()).resolves.toBeNull();
    bridge.status.mockResolvedValue({ hasKey: "yes" });
    await expect(refreshDiscordStatus()).resolves.toBeNull();
    expect(logger.warn).toHaveBeenCalledTimes(2);
  });
});

describe("loadDiscordGuilds", () => {
  it("picks the only server and reads its channels", async () => {
    const pending = loadDiscordGuilds();
    expect(controls.discordReloadBtn.disabled).toBe(true);
    await pending;
    expect(controls.discordReloadBtn.disabled).toBe(false);
    expect(discordState.guildId).toBe(GUILD);
    expect(bridge.channels).toHaveBeenCalledWith(GUILD);
    expect(selects.fill).toHaveBeenLastCalledWith(
      controls.discordChannelSelect,
      [{ id: CHANNEL, name: "general" }],
      "",
      t("discord.noChannel"),
    );
    expect(saveSettings).toHaveBeenCalled();
    expect(controls.discordStatus.textContent).toBe("");
  });

  it("keeps the saved server and channel when the bot is still there", async () => {
    bridge.guilds.mockResolvedValue({
      ok: true,
      items: [
        { id: OTHER_GUILD, name: "A" },
        { id: GUILD, name: "B" },
      ],
    });
    Object.assign(discordState, { guildId: GUILD, channelId: CHANNEL });
    await loadDiscordGuilds();
    expect(discordState).toEqual({ guildId: GUILD, channelId: CHANNEL });
  });

  it("does not pick one of several servers by itself", async () => {
    bridge.guilds.mockResolvedValue({
      ok: true,
      items: [
        { id: OTHER_GUILD, name: "A" },
        { id: GUILD, name: "B" },
      ],
    });
    await loadDiscordGuilds();
    expect(discordState.guildId).toBe("");
    expect(bridge.channels).not.toHaveBeenCalled();
    expect(selects.fill).toHaveBeenLastCalledWith(
      controls.discordChannelSelect,
      [],
      "",
      t("discord.noChannel"),
    );
  });

  it("drops a saved server the bot is no longer in", async () => {
    Object.assign(discordState, { guildId: OTHER_GUILD, channelId: CHANNEL });
    bridge.guilds.mockResolvedValue({ ok: true, items: [] });
    await loadDiscordGuilds();
    expect(discordState).toEqual({ guildId: "", channelId: "" });
    expect(controls.discordStatus.textContent).not.toBe("");
  });

  it("explains why the list could not be read", async () => {
    const texts: string[] = [];
    for (const reason of ["no-token", "unauthorized", "not-found", "rate-limited", "unreachable", "error"]) {
      bridge.guilds.mockResolvedValue({ ok: false, reason });
      await loadDiscordGuilds();
      texts.push(controls.discordStatus.textContent);
    }
    expect(new Set(texts).size).toBe(6);
    expect(bridge.channels).not.toHaveBeenCalled();
    expect(controls.discordReloadBtn.disabled).toBe(false);
  });

  it("shows an IPC failure", async () => {
    bridge.guilds.mockRejectedValue(new Error("ipc down"));
    await loadDiscordGuilds();
    expect(controls.discordStatus.textContent).toContain("ipc down");
    expect(logger.warn).toHaveBeenCalled();
  });

  it("keeps the channels when their list cannot be read", async () => {
    bridge.channels.mockResolvedValue({ ok: false, reason: "not-found" });
    await loadDiscordGuilds();
    expect(selects.fill).toHaveBeenCalledTimes(1);
    expect(controls.discordStatus.textContent).not.toBe("");
  });

  it("drops a channel list of a server that was changed meanwhile", async () => {
    let answer: (value: unknown) => void = noop;
    bridge.channels.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const pending = loadDiscordGuilds();
    await settle();
    discordState.guildId = OTHER_GUILD;
    answer({ ok: true, items: [{ id: CHANNEL, name: "general" }] });
    await pending;
    expect(selects.fill).toHaveBeenCalledTimes(1);
  });
});

describe("the reload button", () => {
  it("reads the servers again", async () => {
    controls.discordReloadBtn.dispatchEvent(new Event("click"));
    await settle();
    expect(bridge.guilds).toHaveBeenCalledTimes(1);
  });
});

describe("loadDiscord", () => {
  it("starts the card with the picked server and channel", async () => {
    Object.assign(discordState, { guildId: GUILD, channelId: CHANNEL });
    await loadDiscord();
    const spec = lastSpec();
    expect(spec).toMatchObject({ mode: "discord", bridge, loadButton: controls.discordLoadBtn });
    await spec.start();
    expect(bridge.start).toHaveBeenCalledWith(GUILD, CHANNEL);
    spec.setStatus("text");
    expect(controls.discordStatus.textContent).toBe("text");
  });
});

describe("autoLoadDiscord", () => {
  it("does nothing without a token", async () => {
    bridge.status.mockResolvedValue({ hasKey: false, encryptionAvailable: true });
    await autoLoadDiscord();
    expect(bridge.guilds).not.toHaveBeenCalled();
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("reads the servers once and starts a saved server", async () => {
    discordState.guildId = GUILD;
    await autoLoadDiscord();
    await settle();
    await autoLoadDiscord();
    expect(bridge.guilds).toHaveBeenCalledTimes(1);
    expect(startTemplateCard).toHaveBeenCalledTimes(2);
  });

  it("reads the servers again while none is picked", async () => {
    bridge.guilds.mockResolvedValue({ ok: true, items: [] });
    await autoLoadDiscord();
    await settle();
    bridge.guilds.mockResolvedValue({ ok: true, items: [{ id: GUILD, name: "Server" }] });
    await autoLoadDiscord();
    await settle();
    expect(bridge.guilds).toHaveBeenCalledTimes(2);
    expect(discordState.guildId).toBe(GUILD);
  });

  it("does not start without a picked server", async () => {
    bridge.guilds.mockResolvedValue({ ok: true, items: [] });
    await autoLoadDiscord();
    expect(startTemplateCard).not.toHaveBeenCalled();
  });
});

describe("the form", () => {
  it("refuses a malformed token", async () => {
    controls.discordTokenInput.value = "not a token";
    const event = await submit();
    expect(event.defaultPrevented).toBe(true);
    expect(controls.discordTokenInput.setCustomValidity).toHaveBeenLastCalledWith(expect.stringMatching(/./));
    expect(controls.discordTokenInput.reportValidity).toHaveBeenCalled();
    expect(bridge.saveSecret).not.toHaveBeenCalled();
  });

  it("clears the validity message while typing", () => {
    controls.discordTokenInput.dispatchEvent(new Event("input"));
    expect(controls.discordTokenInput.setCustomValidity).toHaveBeenCalledWith("");
  });

  it("stores a new token, reads the servers and starts the card", async () => {
    controls.discordTokenInput.value = ` ${TOKEN} `;
    await submit();
    expect(bridge.saveSecret).toHaveBeenCalledWith(TOKEN);
    expect(controls.discordTokenInput.value).toBe("");
    expect(bridge.guilds).toHaveBeenCalledTimes(1);
    expect(lastSpec().mode).toBe("discord");
  });

  it("reads the servers again after a new token", async () => {
    discordState.guildId = GUILD;
    await submit();
    controls.discordTokenInput.value = TOKEN;
    await submit();
    expect(bridge.guilds).toHaveBeenCalledTimes(2);
    await submit();
    expect(bridge.guilds).toHaveBeenCalledTimes(2);
  });

  it("shows a failed save", async () => {
    bridge.saveSecret.mockRejectedValue(new Error("no encryption"));
    controls.discordTokenInput.value = TOKEN;
    await submit();
    expect(controls.discordStatus.textContent).toContain("no encryption");
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("asks for a token when none is stored", async () => {
    bridge.status.mockResolvedValue({ hasKey: false, encryptionAvailable: true });
    await submit();
    expect(controls.discordStatus.textContent).not.toBe("");
    expect(controls.discordTokenInput.focus).toHaveBeenCalled();
    expect(bridge.guilds).not.toHaveBeenCalled();
  });

  it("asks for a server when none is picked", async () => {
    bridge.guilds.mockResolvedValue({
      ok: true,
      items: [
        { id: OTHER_GUILD, name: "A" },
        { id: GUILD, name: "B" },
      ],
    });
    await submit();
    expect(controls.discordStatus.textContent).not.toBe("");
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("reads the servers again on Load while none is picked (the bot was invited meanwhile)", async () => {
    bridge.guilds.mockResolvedValue({ ok: true, items: [] });
    await submit();
    expect(controls.discordStatus.textContent).not.toBe("");
    expect(startTemplateCard).not.toHaveBeenCalled();
    const notOnAny = controls.discordStatus.textContent;
    bridge.guilds.mockResolvedValue({ ok: true, items: [{ id: GUILD, name: "Server" }] });
    await submit();
    expect(bridge.guilds).toHaveBeenCalledTimes(2);
    expect(discordState.guildId).toBe(GUILD);
    expect(controls.discordStatus.textContent).not.toBe(notOnAny);
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it("keeps the explanation when the bot is on no server", async () => {
    bridge.guilds.mockResolvedValue({ ok: true, items: [] });
    await submit();
    const text = controls.discordStatus.textContent;
    bridge.guilds.mockResolvedValue({
      ok: true,
      items: [
        { id: OTHER_GUILD, name: "A" },
        { id: GUILD, name: "B" },
      ],
    });
    await submit();
    expect(controls.discordStatus.textContent).not.toBe(text);
  });

  it("keeps the list error when the servers cannot be read", async () => {
    bridge.guilds.mockResolvedValue({ ok: false, reason: "unauthorized" });
    await submit();
    const shown = controls.discordStatus.textContent;
    bridge.guilds.mockResolvedValue({ ok: false, reason: "unreachable" });
    await submit();
    expect(controls.discordStatus.textContent).not.toBe(shown);
    expect(startTemplateCard).not.toHaveBeenCalled();
  });
});

describe("picking a server or channel", () => {
  it("reads the channels of a picked server and saves the choice", async () => {
    discordState.channelId = CHANNEL;
    await pick(controls.discordGuildSelect, GUILD);
    expect(discordState.guildId).toBe(GUILD);
    expect(bridge.channels).toHaveBeenCalledWith(GUILD);
    expect(saveSettings).toHaveBeenCalled();
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("restarts a running card with the new server", async () => {
    Object.assign(state, { screenMode: "discord", activeView: "discord" });
    await pick(controls.discordGuildSelect, GUILD);
    await settle();
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
    await pick(controls.discordGuildSelect, "");
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it("saves a picked channel and restarts a running card", async () => {
    await pick(controls.discordChannelSelect, CHANNEL);
    expect(discordState.channelId).toBe(CHANNEL);
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(startTemplateCard).not.toHaveBeenCalled();
    Object.assign(state, { screenMode: "discord", activeView: "discord" });
    await pick(controls.discordChannelSelect, "");
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });
});

describe("removing the token", () => {
  it("deletes it through the main process and refreshes the form", async () => {
    controls.discordClearTokenBtn.dispatchEvent(new Event("click"));
    await settle();
    const spec = vi.mocked(removeStoredSecret).mock.calls[0]?.[0];
    expect(spec?.refresh).toBe(refreshDiscordStatus);
    await spec?.clear();
    expect(bridge.clearSecret).toHaveBeenCalled();
    spec?.setStatus("done");
    expect(controls.discordStatus.textContent).toBe("done");
  });
});

describe("details of the Discord form", () => {
  it("shows a hint for the token field while no token is stored", async () => {
    bridge.status.mockResolvedValue({ hasKey: false, encryptionAvailable: true });
    await refreshDiscordStatus();
    const empty = controls.discordTokenInput.placeholder;
    expect(empty).not.toBe("");
    bridge.status.mockResolvedValue({ hasKey: true, encryptionAvailable: true });
    await refreshDiscordStatus();
    expect(controls.discordTokenInput.placeholder).not.toBe(empty);
  });

  it("drops a saved server that is not the only one in the list, instead of taking the only one", async () => {
    Object.assign(discordState, { guildId: OTHER_GUILD, channelId: CHANNEL });
    bridge.guilds.mockResolvedValue({ ok: true, items: [{ id: GUILD, name: "Server" }] });
    await loadDiscordGuilds();
    expect(discordState.guildId).toBe("");
    expect(discordState.channelId).toBe("");
  });

  it("forgets the channel of an earlier server when the only server is picked by itself", async () => {
    Object.assign(discordState, { guildId: "", channelId: CHANNEL });
    await loadDiscordGuilds();
    expect(discordState.guildId).toBe(GUILD);
    expect(discordState.channelId).toBe("");
  });

  it("stays quiet when the token status cannot be read", async () => {
    bridge.status.mockRejectedValue(new Error("ipc down"));
    await expect(autoLoadDiscord()).resolves.toBeUndefined();
    expect(bridge.guilds).not.toHaveBeenCalled();
  });

  it("asks for a token when the token status cannot be read on submit", async () => {
    bridge.status.mockRejectedValue(new Error("ipc down"));
    await submit();
    expect(controls.discordStatus.textContent).not.toBe("");
    expect(controls.discordTokenInput.focus).toHaveBeenCalled();
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("clears the validity message of a well-formed token and marks a malformed one with the cursor", async () => {
    controls.discordTokenInput.value = TOKEN;
    await submit();
    expect(controls.discordTokenInput.setCustomValidity).toHaveBeenLastCalledWith("");
    vi.clearAllMocks();
    controls.discordTokenInput.value = "not a token";
    await submit();
    expect(controls.discordTokenInput.focus).toHaveBeenCalledTimes(1);
  });

  it("forgets the channel and saves the choice even when the channel list cannot be read", async () => {
    bridge.channels.mockResolvedValue({ ok: false, reason: "not-found" });
    discordState.channelId = CHANNEL;
    await pick(controls.discordGuildSelect, GUILD);
    expect(discordState.channelId).toBe("");
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });

  it.each([
    { title: "another source is shown", mode: "test", loaded: true },
    { title: "the card is not loaded", mode: "discord", loaded: false },
  ])("does not restart the card after a pick when $title", async ({ mode, loaded }) => {
    Object.assign(state, { screenMode: mode, activeView: loaded ? mode : null });
    await pick(controls.discordGuildSelect, GUILD);
    await pick(controls.discordChannelSelect, CHANNEL);
    expect(startTemplateCard).not.toHaveBeenCalled();
  });
});
