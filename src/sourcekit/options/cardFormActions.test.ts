import { beforeEach, describe, expect, it, vi } from "vitest";
import * as z from "zod";

vi.mock("../../renderer/appThemeForm", () => ({ onAppStyleChange: vi.fn() }));
vi.mock("../../renderer/elements", () => ({ logger: { warn: vi.fn() } }));
vi.mock("../../renderer/activeView", () => ({ isViewOpen: vi.fn() }));
vi.mock("../../renderer/state", () => ({ state: { screenMode: "pihole", activeView: null } }));
vi.mock("../../renderer/settings", () => ({ saveSettings: vi.fn() }));
vi.mock("../../renderer/trayModes", () => ({ setSecretStored: vi.fn() }));
vi.mock("./cardBridge", () => ({ askSource: vi.fn(), storeSecret: vi.fn() }));
vi.mock("./templateCard", () => ({
  removeStoredSecret: vi.fn(() => Promise.resolve()),
  setCardConnected: vi.fn(),
  startTemplateCard: vi.fn(),
  wireCardSignals: vi.fn(),
}));

import { isViewOpen } from "../../renderer/activeView";
import { onAppStyleChange } from "../../renderer/appThemeForm";
import { logger } from "../../renderer/elements";
import { saveSettings } from "../../renderer/settings";
import { state } from "../../renderer/state";
import { setSecretStored } from "../../renderer/trayModes";
import { type AppSettings, DEFAULT_SETTINGS } from "../../shared/settings";
import type { IpcChannel } from "../../shared/ipc";
import type { FormCheck } from "../form/check";
import type { Asked } from "../form/formParts";
import { askSource, storeSecret } from "./cardBridge";
import type { CardForm } from "./cardForm";
import { cardFormActions } from "./cardFormActions";
import { removeStoredSecret, setCardConnected, startTemplateCard, wireCardSignals } from "./templateCard";

const SECRET = { channel: "pihole:saveSecret", args: ["secret"] } as const;

/** Let pending promises finish. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

interface Options {
  readonly url?: string;
  readonly stored?: boolean;
  /** Without it the card needs its secret. */
  readonly secret?: "optional" | "none";
  readonly result?: FormCheck;
  /** The card also needs something picked, beside its secret. */
  readonly picks?: boolean;
}

const APP = { primary: 150, secondary: 60 };
const OWN = { clockHuePrimary: 11, clockHueSecondary: 22 };

// The actions with a fake form that holds its settings, and a bridge that remembers whether a secret is stored.
function setup(options: Options = {}) {
  const draft: AppSettings = { ...DEFAULT_SETTINGS, ...OWN, piholeUrl: options.url ?? "" };
  const form = {
    loadButton: { disabled: false },
    onSubmit: (): void => undefined,
    onChange: (_patch: Partial<AppSettings>): void => undefined,
    onAsk: (_channel: IpcChannel, _args: readonly unknown[]): Promise<Asked<unknown>> =>
      Promise.resolve({ ok: false, text: "" }),
    onRemoveSecret: () => Promise.resolve(),
    draft,
    settings: draft,
    appColors: APP,
    read: () => draft,
    keep: vi.fn((patch: Partial<AppSettings>) => void Object.assign(draft, patch)),
    check: vi.fn((): FormCheck => options.result ?? { ok: true, patch: {}, secrets: [] }),
    setStored: vi.fn(),
    secretStored: vi.fn(),
    showAppColors: vi.fn(),
    say: vi.fn(),
  };
  const bridge = {
    stop: vi.fn(),
    onRendered: vi.fn(),
    onConnected: vi.fn(),
    status: vi.fn((): Promise<unknown> => Promise.resolve({ hasKey: options.stored ?? false })),
    clearSecret: vi.fn(() => Promise.resolve()),
  };
  const open = vi.fn(() => Promise.resolve());
  const spec = {
    mode: "pihole",
    label: "Pi-hole",
    form: form as unknown as CardForm<"piholeUrl" | "clockUseAppColors" | "discordChannelId">,
    bridge,
    start: vi.fn(({ piholeUrl }: { piholeUrl: string }) => (piholeUrl === "" ? null : open)),
  } as const;
  const restyle = vi.fn();
  const apply = vi.fn();
  const actions = cardFormActions(
    options.secret === "none"
      ? {
          ...spec,
          apply,
          // The address stands in for what is picked: the card has something to show while it is not empty. It is one
          // of two settings, and each of them alone changes the content.
          content: { keys: ["piholeUrl", "discordChannelId"], empty: "rss.noFeeds" },
          look: {
            colors: {
              follow: "clockUseAppColors",
              primary: "clockHuePrimary",
              secondary: "clockHueSecondary",
            },
            restyle,
          },
        }
      : {
          ...spec,
          ...(options.picks ? { content: { keys: ["piholeUrl"], empty: "rss.noFeeds" } } : {}),
          secret: {
            store: bridge,
            status: z.object({ hasKey: z.boolean() }),
            required: options.secret !== "optional",
            removed: "pihole.passwordDeleted",
          },
        },
  );
  actions.wire();
  // Send the form and wait until everything it started is done.
  const submit = async (): Promise<void> => {
    form.onSubmit();
    await settle();
  };
  return { form, bridge, open, start: spec.start, restyle, apply, actions, submit };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(startTemplateCard).mockResolvedValue(null);
  vi.mocked(removeStoredSecret).mockResolvedValue();
});

describe("refreshStatus", () => {
  it.each([true, false])(
    "shows in the form and the tray menu that a secret is stored: %s",
    async (stored) => {
      const { form, actions } = setup({ stored });
      expect(await actions.refreshStatus!()).toBe(stored);
      expect(form.setStored).toHaveBeenCalledWith(stored);
      expect(setSecretStored).toHaveBeenCalledWith("pihole", stored);
    },
  );

  it.each([
    ["cannot be read", () => Promise.reject(new Error("no ipc"))],
    ["is malformed", () => Promise.resolve({ nonsense: 1 })],
  ])("counts as none and warns when the status %s", async (_name, status) => {
    const { form, bridge, actions } = setup();
    bridge.status.mockImplementation(status);
    expect(await actions.refreshStatus!()).toBe(false);
    expect(form.setStored).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });
});

describe("autoLoad", () => {
  it("starts the card with a stored secret and complete settings", async () => {
    const { form, bridge, open, actions } = setup({ url: "pi.hole", stored: true });
    await actions.autoLoad();
    const spec = vi.mocked(startTemplateCard).mock.calls[0]![0];
    expect(spec).toMatchObject({ mode: "pihole", label: "Pi-hole", bridge });
    expect(spec.loadButton).toBe(form.loadButton);
    await spec.start();
    expect(open).toHaveBeenCalledTimes(1);
    spec.setStatus("hello");
    expect(form.say.mock.calls).toEqual([["hello"]]);
  });

  it.each([
    ["no secret", { url: "pi.hole", stored: false }],
    ["incomplete settings", { url: "", stored: true }],
  ])("does nothing with %s", async (_name, options) => {
    const { actions } = setup(options);
    await actions.autoLoad();
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("does not need a secret that is optional", async () => {
    const { actions } = setup({ url: "pi.hole", secret: "optional" });
    await actions.autoLoad();
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it("shows as a failure why the card did not start", async () => {
    vi.mocked(startTemplateCard).mockResolvedValue("no answer");
    const { form, actions } = setup({ url: "pi.hole", stored: true });
    await actions.autoLoad();
    expect(form.say).toHaveBeenLastCalledWith("no answer", true);
  });
});

describe("sending the form", () => {
  const patch = { piholeUrl: "new.hole" };

  it("knows whether a secret is stored before it checks", async () => {
    const { form, submit } = setup({ stored: true });
    await submit();
    expect(form.setStored.mock.invocationCallOrder[0]).toBeLessThan(form.check.mock.invocationCallOrder[0]!);
  });

  it("saves and starts nothing when an entry is wrong", async () => {
    const { form, submit } = setup({
      url: "pi.hole",
      stored: true,
      result: { ok: false, errors: { piholeUrl: "pihole.urlInvalid" } },
    });
    await submit();
    expect(form.say).toHaveBeenLastCalledWith(expect.stringMatching(/\S/), true);
    expect(form.keep).not.toHaveBeenCalled();
    expect(saveSettings).not.toHaveBeenCalled();
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("saves the settings, then the secret, and starts the card", async () => {
    const { form, bridge, submit } = setup({ result: { ok: true, patch, secrets: [SECRET] } });
    await submit();
    expect(form.keep).toHaveBeenCalledWith(patch);
    expect(storeSecret).toHaveBeenCalledWith(SECRET);
    expect(vi.mocked(saveSettings).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(storeSecret).mock.invocationCallOrder[0]!,
    );
    expect(form.secretStored).toHaveBeenCalledTimes(1);
    expect(bridge.status).toHaveBeenCalledTimes(2);
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
    // The line of the last try is cleared.
    expect(form.say.mock.calls).toEqual([[""]]);
  });

  it("starts with the secret that is already stored", async () => {
    const { form, bridge, submit } = setup({ stored: true, result: { ok: true, patch, secrets: [] } });
    await submit();
    expect(storeSecret).not.toHaveBeenCalled();
    expect(form.secretStored).not.toHaveBeenCalled();
    expect(bridge.status).toHaveBeenCalledTimes(1);
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it("shows why the secret could not be stored, keeps what was typed and does not start", async () => {
    vi.mocked(storeSecret).mockRejectedValue(new Error("encryption unavailable"));
    const { form, submit } = setup({ stored: true, result: { ok: true, patch, secrets: [SECRET] } });
    await submit();
    expect(form.say).toHaveBeenLastCalledWith("encryption unavailable", true);
    expect(form.secretStored).not.toHaveBeenCalled();
    expect(startTemplateCard).not.toHaveBeenCalled();
  });
});

describe("wire", () => {
  it("listens to the signals of the card", () => {
    const { bridge } = setup();
    expect(wireCardSignals).toHaveBeenCalledWith("pihole", bridge);
  });

  it("removes the stored secret", async () => {
    const { form, bridge } = setup();
    await form.onRemoveSecret();
    const spec = vi.mocked(removeStoredSecret).mock.calls[0]![0];
    expect(spec).toMatchObject({ source: "pihole" });
    await spec.refresh();
    expect(form.setStored).toHaveBeenCalledWith(false);
    expect(spec.message).toMatch(/\S/);
    await spec.clear();
    expect(bridge.clearSecret).toHaveBeenCalledTimes(1);
    spec.setStatus("gone");
    expect(form.say).toHaveBeenLastCalledWith("gone");
  });
});

describe("removing a secret the card can do without", () => {
  beforeEach(() => {
    state.screenMode = "pihole";
    vi.mocked(isViewOpen).mockReturnValue(true);
  });

  it("starts the card on the display again", async () => {
    const { form, bridge } = setup({ url: "pi.hole", secret: "optional" });
    await form.onRemoveSecret();
    expect(removeStoredSecret).not.toHaveBeenCalled();
    expect(bridge.clearSecret).toHaveBeenCalledTimes(1);
    expect(form.say).toHaveBeenCalledWith(expect.stringMatching(/\S/));
    expect(form.setStored).toHaveBeenCalledWith(false);
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it("starts nothing when another source or no card is on the display", async () => {
    const { form } = setup({ url: "pi.hole", secret: "optional" });
    state.screenMode = "steam";
    await form.onRemoveSecret();
    state.screenMode = "pihole";
    vi.mocked(isViewOpen).mockReturnValue(false);
    await form.onRemoveSecret();
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("shows why it could not be removed and leaves the card alone", async () => {
    const { form, bridge } = setup({ url: "pi.hole", stored: true, secret: "optional" });
    bridge.clearSecret.mockRejectedValue(new Error("locked"));
    await form.onRemoveSecret();
    expect(form.say).toHaveBeenLastCalledWith("locked", true);
    expect(startTemplateCard).not.toHaveBeenCalled();
  });
});

describe("a source without a secret", () => {
  it("has no status and starts from its settings alone", async () => {
    const { bridge, actions, start } = setup({ url: "pi.hole", secret: "none" });
    expect(actions).not.toHaveProperty("refreshStatus");
    await actions.autoLoad();
    expect(bridge.status).not.toHaveBeenCalled();
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
    // The card follows the colours of the app by default.
    expect(start).toHaveBeenCalledWith(expect.anything(), APP);
  });

  it("saves and starts when the form is sent", async () => {
    const { bridge, submit } = setup({ url: "pi.hole", secret: "none" });
    await submit();
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(bridge.status).not.toHaveBeenCalled();
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it("changes nothing when the form asks to remove one", async () => {
    const { form, bridge } = setup({ secret: "none" });
    await form.onRemoveSecret();
    expect(bridge.clearSecret).not.toHaveBeenCalled();
  });
});

describe("the look of the card", () => {
  it("changes at once with a control, and is saved", () => {
    const { form, restyle, apply } = setup({ secret: "none" });
    form.draft.clockUseAppColors = false;
    form.onChange({ clockUseAppColors: false });
    expect(apply).toHaveBeenCalledWith({ clockUseAppColors: false });
    expect(restyle).toHaveBeenCalledWith({ primary: 11, secondary: 22 }, form.settings);
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(startTemplateCard).not.toHaveBeenCalled();
  });

  it("follows the colours of the app, which saves nothing", () => {
    const { form, restyle } = setup({ secret: "none" });
    const tell = vi.mocked(onAppStyleChange).mock.calls[0]![0];
    form.draft.clockUseAppColors = true;
    tell(APP, true);
    expect(form.showAppColors).toHaveBeenCalledWith(APP);
    expect(restyle).toHaveBeenCalledWith(APP, form.settings);
    form.draft.clockUseAppColors = false;
    tell(APP, false);
    expect(restyle).toHaveBeenCalledTimes(1);
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("is only saved for a card without colours", () => {
    const { form } = setup();
    expect(onAppStyleChange).not.toHaveBeenCalled();
    form.onChange({ piholeUrl: "pi.hole" });
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });
});

// Change the content as a control of the form does.
const change = async ({ form }: ReturnType<typeof setup>, piholeUrl: string): Promise<void> => {
  form.draft.piholeUrl = piholeUrl;
  form.onChange({ piholeUrl });
  await settle();
};

describe("the content a card is made of", () => {
  beforeEach(() => {
    Object.assign(state, { screenMode: "pihole", activeView: "pihole" });
    vi.mocked(isViewOpen).mockReturnValue(true);
  });

  it("is saved, and the card on the display starts again with it", async () => {
    const t = setup({ url: "a", secret: "none" });
    await change(t, "b");
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
    expect(t.bridge.stop).not.toHaveBeenCalled();
    // The new start has the colours and settings already.
    expect(t.restyle).not.toHaveBeenCalled();
    expect(t.apply).not.toHaveBeenCalled();
  });

  it("takes the card off the display when nothing is left, and says so", async () => {
    const t = setup({ url: "a", secret: "none" });
    await change(t, "");
    expect(t.bridge.stop).toHaveBeenCalledTimes(1);
    expect(state.activeView).toBeNull();
    expect(setCardConnected).toHaveBeenCalledWith(false);
    expect(startTemplateCard).not.toHaveBeenCalled();
    expect(t.form.say).toHaveBeenLastCalledWith(expect.stringMatching(/\S/));
  });

  it("is only saved while the card is not on the display", async () => {
    vi.mocked(isViewOpen).mockReturnValue(false);
    const t = setup({ url: "a", secret: "none" });
    await change(t, "");
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(t.bridge.stop).not.toHaveBeenCalled();
    expect(startTemplateCard).not.toHaveBeenCalled();
    expect(t.form.say.mock.calls).toEqual([[""]]);
  });

  it.each(["submit", "autoLoad"] as const)("is asked for when it is missing (%s)", async (way) => {
    const { form, actions, submit } = setup({ secret: "none" });
    await (way === "submit" ? submit() : actions.autoLoad());
    expect(form.say).toHaveBeenLastCalledWith(expect.stringMatching(/\S/));
    expect(startTemplateCard).not.toHaveBeenCalled();
    // The line goes away with the first entry, also before the card is on the display.
    vi.mocked(isViewOpen).mockReturnValue(false);
    form.onChange({ piholeUrl: "a" });
    expect(form.say).toHaveBeenLastCalledWith("");
  });

  it.each(["submit", "autoLoad"] as const)("starts the card with the first pick (%s)", async (way) => {
    vi.mocked(isViewOpen).mockReturnValue(false);
    const t = setup({ secret: "none" });
    await (way === "submit" ? t.submit() : t.actions.autoLoad());
    await change(t, "");
    expect(startTemplateCard).not.toHaveBeenCalled();
    await change(t, "a");
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
    expect(t.bridge.stop).not.toHaveBeenCalled();
    // Asked for once, not for every later change.
    await change(t, "b");
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it("does not start a card the user turned away from", async () => {
    vi.mocked(isViewOpen).mockReturnValue(false);
    const t = setup({ secret: "none" });
    await t.submit();
    state.screenMode = "steam";
    await change(t, "a");
    expect(startTemplateCard).not.toHaveBeenCalled();
  });
});

describe("a question of the form", () => {
  it("goes to the source", async () => {
    vi.mocked(askSource).mockResolvedValue("a feed");
    const { form } = setup();
    expect(await form.onAsk("rss:check", ["https://a.example"])).toEqual({ ok: true, value: "a feed" });
    expect(askSource).toHaveBeenCalledWith("rss:check", ["https://a.example"]);
  });

  it("is answered with the reason when it fails, and the log does not name what was asked", async () => {
    vi.mocked(askSource).mockRejectedValue(new Error("no answer"));
    const { form } = setup();
    expect(await form.onAsk("rss:check", ["https://a.example/token"])).toEqual({
      ok: false,
      text: "no answer",
    });
    expect(vi.mocked(logger.warn).mock.calls.flat().join()).toContain("rss:check");
    expect(vi.mocked(logger.warn).mock.calls.flat().join()).not.toContain("token");
  });
});

describe("a source without a secret and the log", () => {
  it("does not try to read one when the form is sent", async () => {
    const { submit } = setup({ secret: "none", url: "pi.hole" });
    await submit();
    expect(logger.warn).not.toHaveBeenCalled();
  });
});

describe("autoLoad without the required secret", () => {
  it("does not wait for a first pick", async () => {
    const { form, actions } = setup({ url: "pi.hole", picks: true });
    state.screenMode = "pihole";
    await actions.autoLoad();
    form.onChange({ piholeUrl: "new.hole" });
    await settle();
    expect(startTemplateCard).not.toHaveBeenCalled();
  });
});
