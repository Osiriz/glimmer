import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../shared/settings";
import { checkLogin, checkSecret, formCheck, pick, saveLogin, saveSecret } from "./check";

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
