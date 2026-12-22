import { describe, expect, it } from "vitest";
import { checkPihole } from "./check";

const PASSWORD = "a password";

describe("the form of Pihole", () => {
  it("sends the setting and stores what was typed as the password", () => {
    expect(checkPihole({ url: " http://pi.hole ", password: PASSWORD }, false)).toEqual({
      ok: true,
      patch: { piholeUrl: "http://pi.hole" },
      secrets: [{ channel: "pihole:saveSecret", args: [PASSWORD] }],
    });
  });

  it("keeps a stored password when the field stays empty", () => {
    expect(checkPihole({ url: " http://pi.hole ", password: "" }, true)).toMatchObject({
      ok: true,
      secrets: [],
    });
  });

  it.each(["", "ftp://x"])("refuses %j", (url) => {
    expect(checkPihole({ url, password: PASSWORD }, false)).toEqual({
      ok: false,
      errors: { piholeUrl: "pihole.urlInvalid" },
    });
  });

  it("names every wrong field", () => {
    expect(checkPihole({ url: "ftp://x", password: "" }, false)).toEqual({
      ok: false,
      errors: { piholeUrl: "pihole.urlInvalid", secret: "pihole.passwordMissing" },
    });
    expect(checkPihole({ url: " http://pi.hole ", password: "a\nb" }, false)).toEqual({
      ok: false,
      errors: { secret: "pihole.passwordInvalid" },
    });
  });
});
