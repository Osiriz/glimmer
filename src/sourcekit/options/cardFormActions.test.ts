import { beforeEach, describe, expect, it, vi } from "vitest";
import * as z from "zod";

vi.mock("../../renderer/appThemeForm", () => ({ onAppStyleChange: vi.fn() }));
vi.mock("../../renderer/elements", () => ({ logger: { warn: vi.fn() } }));
vi.mock("../../renderer/activeView", () => ({ isViewOpen: vi.fn() }));
vi.mock("../../renderer/state", () => ({ state: { screenMode: "pihole" } }));
vi.mock("../../renderer/settings", () => ({ saveSettings: vi.fn() }));
vi.mock("../../renderer/trayModes", () => ({ setSecretStored: vi.fn() }));
vi.mock("./cardBridge", () => ({ storeSecret: vi.fn() }));
vi.mock("./templateCard", () => ({
  removeStoredSecret: vi.fn(() => Promise.resolve()),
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
import type { FormCheck } from "../form/check";
import { storeSecret } from "./cardBridge";
import type { CardForm } from "./cardForm";
import { cardFormActions } from "./cardFormActions";
import { removeStoredSecret, startTemplateCard, wireCardSignals } from "./templateCard";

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
}

const APP = { primary: 150, secondary: 60 };
const OWN = { clockHuePrimary: 11, clockHueSecondary: 22 };

// The actions with a fake form that holds its settings, and a bridge that remembers whether a secret is stored.
function setup(options: Options = {}) {
  const draft: AppSettings = { ...DEFAULT_SETTINGS, ...OWN, piholeUrl: options.url ?? "" };
  const form = {
    loadButton: { disabled: false },
    onSubmit: (): void => undefined,
    onChange: (): void => undefined,
    onRemoveSecret: () => Promise.resolve(),
    draft,
    settings: draft,
    appColors: APP,
    read: () => draft,
    keep: vi.fn((patch: Partial<AppSettings>) => void Object.assign(draft, patch)),
    check: vi.fn((): FormCheck => options.result ?? { ok: true, patch: {}, secrets: [] }),
    setStored: vi.fn(),
    clearSecret: vi.fn(),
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
    form: form as unknown as CardForm<"piholeUrl" | "clockUseAppColors">,
    bridge,
    start: vi.fn(({ piholeUrl }: { piholeUrl: string }) => (piholeUrl === "" ? null : open)),
  } as const;
  const restyle = vi.fn();
  const actions = cardFormActions(
    options.secret === "none"
      ? {
          ...spec,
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
  return { form, bridge, open, start: spec.start, restyle, actions, submit };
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
    expect(form.clearSecret).toHaveBeenCalledTimes(1);
    expect(bridge.status).toHaveBeenCalledTimes(2);
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
    // The line of the last try is cleared.
    expect(form.say.mock.calls).toEqual([[""]]);
  });

  it("starts with the secret that is already stored", async () => {
    const { form, bridge, submit } = setup({ stored: true, result: { ok: true, patch, secrets: [] } });
    await submit();
    expect(storeSecret).not.toHaveBeenCalled();
    expect(form.clearSecret).not.toHaveBeenCalled();
    expect(bridge.status).toHaveBeenCalledTimes(1);
    expect(startTemplateCard).toHaveBeenCalledTimes(1);
  });

  it("shows why the secret could not be stored, keeps what was typed and does not start", async () => {
    vi.mocked(storeSecret).mockRejectedValue(new Error("encryption unavailable"));
    const { form, submit } = setup({ stored: true, result: { ok: true, patch, secrets: [SECRET] } });
    await submit();
    expect(form.say).toHaveBeenLastCalledWith("encryption unavailable", true);
    expect(form.clearSecret).not.toHaveBeenCalled();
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
    const { form, restyle } = setup({ secret: "none" });
    form.draft.clockUseAppColors = false;
    form.onChange();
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
    form.onChange();
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });
});
