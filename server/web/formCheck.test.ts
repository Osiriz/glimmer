import { describe, expect, it, vi } from "vitest";
import { saveSecret } from "../../src/sourcekit/form/check";
import type { Api } from "./api";
import { sendForm } from "./formCheck";

describe("sendForm", () => {
  const saved = { ok: true, value: { changed: [], shown: "pihole", startError: null } } as const;
  const failed = { ok: false, problem: { kind: "network" } } as const;
  const form = {
    ok: true,
    patch: { piholeUrl: "http://new.example" },
    secrets: saveSecret("pihole:saveSecret", "typed"),
  } as const;

  /**
   * Calls that succeed and write down their order.
   * @returns the calls and the order
   */
  function setup() {
    const order: unknown[] = [];
    const api = {
      saveSettings: vi.fn<Api["saveSettings"]>(async (patch) => {
        order.push(patch);
        return saved;
      }),
      call: vi.fn<Api["call"]>(async (channel) => {
        order.push(channel);
        return { ok: true, value: null };
      }),
    };
    return { api, order };
  }

  it("saves the address before the secret, and shows the source last", async () => {
    const { api, order } = setup();
    expect(await sendForm(api, form, "pihole")).toEqual(saved);
    expect(order).toEqual([form.patch, "pihole:saveSecret", { ...form.patch, screenMode: "pihole" }]);
    expect(api.call).toHaveBeenCalledWith("pihole:saveSecret", ["typed"], form.patch);
  });

  it("saves once without a secret", async () => {
    const { api, order } = setup();
    await sendForm(api, { ...form, secrets: [] }, "pihole");
    expect(order).toEqual([{ ...form.patch, screenMode: "pihole" }]);
  });

  it("does not send the secret when the address could not be saved", async () => {
    const { api } = setup();
    api.saveSettings.mockResolvedValueOnce(failed);
    expect(await sendForm(api, form, "pihole")).toEqual(failed);
    expect(api.call).not.toHaveBeenCalled();
  });

  it("does not show the source when the secret could not be stored", async () => {
    const { api } = setup();
    api.call.mockResolvedValueOnce(failed);
    expect(await sendForm(api, form, "pihole")).toEqual(failed);
    expect(api.saveSettings).toHaveBeenCalledTimes(1);
  });

  it("answers with the problem when the source could not be shown after the secret was stored", async () => {
    const { api } = setup();
    api.saveSettings.mockResolvedValueOnce(saved).mockResolvedValueOnce(failed);
    expect(await sendForm(api, form, "pihole")).toEqual(failed);
    expect(api.call).toHaveBeenCalledTimes(1);
  });
});
