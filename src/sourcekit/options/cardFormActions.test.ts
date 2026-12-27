import { beforeEach, describe, expect, it, vi } from "vitest";
import * as z from "zod";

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
import { logger } from "../../renderer/elements";
import { saveSettings } from "../../renderer/settings";
import { state } from "../../renderer/state";
import { setSecretStored } from "../../renderer/trayModes";
import type { SourceSettings } from "../../shared/settings";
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

// The actions with a fake form that holds its settings, and a bridge that remembers whether a secret is stored.
function setup(options: { url?: string; stored?: boolean; secret?: "optional"; result?: FormCheck } = {}) {
  let saved: Partial<SourceSettings> = { piholeUrl: options.url ?? "" };
  const form = {
    loadButton: { disabled: false },
    onSubmit: (): void => undefined,
    onRemoveSecret: () => Promise.resolve(),
    read: () => saved,
    keep: vi.fn((patch: Partial<SourceSettings>) => {
      saved = { ...saved, ...patch };
    }),
    check: vi.fn((): FormCheck => options.result ?? { ok: true, patch: {}, secrets: [] }),
    setStored: vi.fn(),
    clearSecret: vi.fn(),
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
  const actions = cardFormActions({
    mode: "pihole",
    label: "Pi-hole",
    form: form as unknown as CardForm<"piholeUrl">,
    bridge,
    status: z.object({ hasKey: z.boolean() }),
    secret: options.secret ?? "required",
    secretRemoved: "pihole.passwordDeleted",
    start: ({ piholeUrl }) => (piholeUrl === "" ? null : open),
  });
  actions.wire();
  // Send the form and wait until everything it started is done.
  const submit = async (): Promise<void> => {
    form.onSubmit();
    await settle();
  };
  return { form, bridge, open, actions, submit };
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
      expect(await actions.refreshStatus()).toBe(stored);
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
    expect(await actions.refreshStatus()).toBe(false);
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
    const { form, bridge, actions } = setup();
    await form.onRemoveSecret();
    const spec = vi.mocked(removeStoredSecret).mock.calls[0]![0];
    expect(spec).toMatchObject({ source: "pihole", refresh: actions.refreshStatus });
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
