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

// A form with a fake block of the page, and what its fields were built with.
function setup() {
  const section = { hidden: true, replaceChildren: vi.fn() };
  const built: { parts?: FormParts; saved?: unknown } = {};
  const check = vi.fn((): FormCheck => ({ ok: true, patch: {}, secrets: [] }));
  const form = new CardForm({
    section: section as unknown as HTMLElement,
    keys: ["piholeUrl"],
    build: (parts, saved) => {
      Object.assign(built, { parts, saved });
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
    form.show(SAVED);
    expect(form.read()).toEqual({ piholeUrl: "pi.hole" });
    expect(built.saved).toEqual({ piholeUrl: "pi.hole" });
    expect(section.replaceChildren).toHaveBeenCalledWith(frame.root);
  });

  it("change only when checked ones are kept", () => {
    const { form } = setup();
    form.show(SAVED);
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
    form.show(SAVED);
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
    form.show(SAVED);
    const drawn = vi.spyOn(built.parts!, "secretChanged");
    expect(built.parts!.hasSecret).toBe(false);
    form.setStored(true);
    expect(built.parts!.hasSecret).toBe(true);
    expect(drawn).toHaveBeenCalledTimes(1);
  });

  it("forgets the typed secret", () => {
    const { form, built } = setup();
    form.show(SAVED);
    const cleared = vi.spyOn(built.parts!, "clearSecret");
    form.clearSecret();
    expect(cleared).toHaveBeenCalledTimes(1);
  });

  it("shows a line and hands out the button that loads it", () => {
    const { form } = setup();
    form.show(SAVED);
    form.say("hello");
    expect(frame.say).toHaveBeenLastCalledWith("hello", false);
    form.say("no", true);
    expect(frame.say).toHaveBeenLastCalledWith("no", true);
    expect(form.loadButton).toBe(frame.loadButton);
  });

  it("does nothing on its own when it is sent, and what was set afterwards", () => {
    const { form } = setup();
    form.show(SAVED);
    sent.submit();
    form.onSubmit = vi.fn();
    sent.submit();
    expect(form.onSubmit).toHaveBeenCalledTimes(1);
  });
});

describe("what the window does for the fields", () => {
  it("keeps secrets on this PC, and shows the outcome of a removal below the buttons only", async () => {
    const { form } = setup();
    form.show(SAVED);
    const host = vi.mocked(FormParts).mock.calls[0]![0];
    expect(host.storesOnThisPc).toBe(true);
    await expect(host.removeSecret()).resolves.toBeNull();
    form.onRemoveSecret = vi.fn(() => Promise.resolve());
    await expect(host.removeSecret()).resolves.toBeNull();
    expect(form.onRemoveSecret).toHaveBeenCalledTimes(1);
  });
});
