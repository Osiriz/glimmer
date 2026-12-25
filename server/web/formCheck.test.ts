import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../../src/shared/settings";
import type { Api } from "./api";
import { checkLogin, checkSecret, formCheck, pick, saveLogin, saveSecret, sendForm } from "./formCheck";

describe("formCheck", () => {
  it("answers with the patch and the secrets when no field is wrong", () => {
    const secrets = saveSecret("steam:saveSecret", "key");
    expect(formCheck({ steamId: null }, { steamId: "1" }, secrets)).toEqual({
      ok: true,
      patch: { steamId: "1" },
      secrets: [{ channel: "steam:saveSecret", args: ["key"] }],
    });
    expect(formCheck({}, {})).toEqual({ ok: true, patch: {}, secrets: [] });
  });

  it("answers with the wrong fields alone, and sends nothing", () => {
    expect(formCheck({ steamId: "steam.idInvalid", secret: null }, { steamId: "x" })).toEqual({
      ok: false,
      errors: { steamId: "steam.idInvalid" },
    });
  });
});

it("picks the named settings and no others", () => {
  expect(pick({ ...DEFAULT_SETTINGS, clockMinimal: true }, ["clockMinimal"])).toEqual({ clockMinimal: true });
});

describe("secrets", () => {
  const rule = { pattern: /^k+$/, invalid: "steam.keyInvalid", missing: "steam.keyMissing" } as const;

  it("asks for a secret only when none is stored", () => {
    expect(checkSecret("", false, rule)).toBe("steam.keyMissing");
    expect(checkSecret("", true, rule)).toBeNull();
  });

  it("checks what is typed, also when one is stored", () => {
    expect(checkSecret("kk", false, rule)).toBeNull();
    expect(checkSecret("no", false, rule)).toBe("steam.keyInvalid");
    expect(checkSecret("no", true, rule)).toBe("steam.keyInvalid");
  });

  it("stores nothing when the field stayed empty", () => {
    expect(saveSecret("steam:saveSecret", "")).toEqual([]);
  });
});

describe("logins", () => {
  const texts = { user: "lhm.userInvalid", secret: "lhm.passwordMissing" } as const;

  it("take both fields or none", () => {
    expect(checkLogin("", "", texts)).toEqual({ user: null, secret: null });
    expect(checkLogin("admin", "p:w", texts)).toEqual({ user: null, secret: null });
    expect(checkLogin("admin", "", texts)).toEqual({ user: null, secret: texts.secret });
    expect(checkLogin("", "pw", texts)).toEqual({ user: texts.user, secret: null });
    expect(checkLogin("a:b", "pw", texts)).toEqual({ user: texts.user, secret: null });
  });

  it("are stored only when both fields are filled in", () => {
    expect(saveLogin("lhm:saveSecret", "u", "p")).toEqual([{ channel: "lhm:saveSecret", args: ["u", "p"] }]);
    expect(saveLogin("lhm:saveSecret", "u", "")).toEqual([]);
    expect(saveLogin("lhm:saveSecret", "", "p")).toEqual([]);
  });
});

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
