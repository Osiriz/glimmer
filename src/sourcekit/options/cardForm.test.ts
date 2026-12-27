import { beforeEach, describe, expect, it, vi } from "vitest";

const { frame, sent } = vi.hoisted(() => ({
  frame: { root: { id: "form" }, loadButton: { disabled: false }, say: vi.fn() },
  sent: { submit: (): void => undefined },
}));

vi.mock("../form/formFrame", () => ({
  formFrame: vi.fn((_nodes: unknown, _buttons: unknown, onSubmit: () => void) => {
    sent.submit = onSubmit;
    return frame;
  }),
}));

vi.mock("../form/formParts", async (original) => {
  const { FormParts: Real } = await original<{ FormParts: typeof FormParts }>();
  // The real class, with its constructor watched.
  return { FormParts: vi.fn(Real) };
});

import { DEFAULT_SETTINGS } from "../../shared/settings";
import type { FormCheck } from "../form/check";
import { FormParts } from "../form/formParts";
import { CardForm } from "./cardForm";

const SAVED = { ...DEFAULT_SETTINGS, piholeUrl: "pi.hole" };
const APP = { primary: 150, secondary: 60 };

// A form with a fake block of the page, and what its fields were built with.
function setup() {
  const section = { hidden: true, replaceChildren: vi.fn() };
  const built: { parts?: FormParts } = {};
  const check = vi.fn((): FormCheck => ({ ok: true, patch: {}, secrets: [] }));
  const form = new CardForm({
    section: section as unknown as HTMLElement,
    settings: { piholeUrl: null },
    build: (parts) => {
      built.parts = parts;
      return { nodes: [], check };
    },
  });
  return { form, section, built, check };
}

beforeEach(() => vi.clearAllMocks());

describe("the settings of the form", () => {
  it("are those that were shown, without the settings of other sources", () => {
    const { form, section, built } = setup();
    expect(form.read()).toEqual({});
    form.show(SAVED, APP);
    expect(form.read()).toEqual({ piholeUrl: "pi.hole" });
    expect(built.parts!.draft).toEqual(SAVED);
    expect(built.parts!.draft).not.toBe(SAVED);
    expect(form.draft).toBe(built.parts!.draft);
    expect(form.settings).toEqual({ piholeUrl: "pi.hole" });
    expect(section.replaceChildren).toHaveBeenCalledWith(frame.root);
  });

  it("change only when checked ones are kept", () => {
    const { form } = setup();
    form.show(SAVED, APP);
    form.keep({ piholeUrl: "https://pi.hole" });
    expect(form.read()).toEqual({ piholeUrl: "https://pi.hole" });
  });
});

describe("the form on the screen", () => {
  it("cannot be used before the settings were shown", () => {
    expect(() => setup().form.say("hello")).toThrow();
  });

  it("shows the errors of the check, or none", () => {
    const { form, built, check } = setup();
    form.show(SAVED, APP);
    const showErrors = vi.spyOn(built.parts!, "showErrors");
    expect(form.check().ok).toBe(true);
    expect(showErrors).toHaveBeenLastCalledWith({});
    const errors = { piholeUrl: "pihole.urlInvalid" } as const;
    check.mockReturnValue({ ok: false, errors });
    expect(form.check()).toEqual({ ok: false, errors });
    expect(showErrors).toHaveBeenLastCalledWith(errors);
  });

  it("tells the fields when a secret was stored or deleted", () => {
    const { form, built } = setup();
    form.show(SAVED, APP);
    const drawn = vi.spyOn(built.parts!, "secretChanged");
    expect(built.parts!.hasSecret).toBe(false);
    form.setStored(true);
    expect(built.parts!.hasSecret).toBe(true);
    expect(drawn).toHaveBeenCalledTimes(1);
    // Every start asks again: what is known already draws nothing.
    form.setStored(true);
    expect(drawn).toHaveBeenCalledTimes(1);
  });

  it("forgets the typed secret", () => {
    const { form, built } = setup();
    form.show(SAVED, APP);
    const cleared = vi.spyOn(built.parts!, "secretStored");
    form.secretStored();
    expect(cleared).toHaveBeenCalledTimes(1);
  });

  it("shows a line and hands out the button that loads it", () => {
    const { form } = setup();
    form.show(SAVED, APP);
    form.say("hello");
    expect(frame.say).toHaveBeenLastCalledWith("hello", false);
    form.say("no", true);
    expect(frame.say).toHaveBeenLastCalledWith("no", true);
    expect(form.loadButton).toBe(frame.loadButton);
  });

  it("does nothing on its own when it is sent, and what was set afterwards", () => {
    const { form } = setup();
    form.show(SAVED, APP);
    sent.submit();
    form.onSubmit = vi.fn();
    sent.submit();
    expect(form.onSubmit).toHaveBeenCalledTimes(1);
  });
});

describe("what the window does for the fields", () => {
  it("keeps secrets on this PC, and shows the outcome of a removal below the buttons only", async () => {
    const { form } = setup();
    form.show(SAVED, APP);
    const host = vi.mocked(FormParts).mock.calls[0]![0];
    expect(host.onThisPc).toBe(true);
    await expect(host.removeSecret()).resolves.toBeNull();
    form.onRemoveSecret = vi.fn(() => Promise.resolve());
    await expect(host.removeSecret()).resolves.toBeNull();
    expect(form.onRemoveSecret).toHaveBeenCalledTimes(1);
  });
});

describe("a question of a field", () => {
  it("is passed on, and has no answer before somebody listens", async () => {
    const { form } = setup();
    form.show(SAVED, APP);
    const host = vi.mocked(FormParts).mock.calls[0]![0];
    expect(await host.ask("rss:check", ["a"])).toMatchObject({ ok: false });
    form.onAsk = vi.fn(() => Promise.resolve({ ok: true as const, value: 1 }));
    expect(await host.ask("rss:check", ["a"])).toEqual({ ok: true, value: 1 });
    expect(form.onAsk).toHaveBeenCalledWith("rss:check", ["a"]);
  });
});

describe("settings changed with a control", () => {
  it("are told at once, and saved from then on", () => {
    const { form, built } = setup();
    form.show(SAVED, APP);
    built.parts!.set("piholeUrl", "a.hole");
    form.onChange = vi.fn();
    built.parts!.set("piholeUrl", "b.hole");
    expect(form.onChange).toHaveBeenCalledExactlyOnceWith({ piholeUrl: "b.hole" });
    expect(form.read()).toEqual({ piholeUrl: "b.hole" });
  });
});

describe("the colours of the app", () => {
  it("are those of the last change, also before the form is there", () => {
    const { form, built } = setup();
    form.showAppColors({ primary: 1, secondary: 2 });
    expect(form.appColors).toEqual({ primary: 1, secondary: 2 });
    form.show(SAVED, APP);
    const host = vi.mocked(FormParts).mock.calls[0]![0];
    expect(host.appColors()).toEqual(APP);
    const drawn = vi.spyOn(built.parts!, "appColorsChanged");
    form.showAppColors({ primary: 3, secondary: 4 });
    expect(host.appColors()).toEqual({ primary: 3, secondary: 4 });
    expect(drawn).toHaveBeenCalledTimes(1);
  });
});
