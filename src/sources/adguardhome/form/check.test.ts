import { describe, expect, it } from "vitest";
import { type AdguardhomeTyped, checkAdguardhome } from "./check";

/**
 * Check a form.
 * @param typed the fields that differ from a form with a usable address
 * @returns the outcome
 */
const check = (typed: Partial<AdguardhomeTyped>) =>
  checkAdguardhome({ url: "192.168.1.2", user: "", password: "", ...typed });

describe("the form of AdGuard Home", () => {
  it("sends the address alone when no login is typed (it is optional, a stored one is kept)", () => {
    expect(check({ url: " http://192.168.1.2:3000 " })).toEqual({
      ok: true,
      patch: { adguardhomeUrl: "http://192.168.1.2:3000" },
      secrets: [],
    });
  });

  it("stores a typed login, the password as typed", () => {
    expect(check({ user: " admin ", password: " p:w " })).toMatchObject({
      ok: true,
      secrets: [{ channel: "adguardhome:saveSecret", args: ["admin", " p:w "] }],
    });
  });

  it.each(["", "ftp://x"])("refuses the address %j", (url) => {
    expect(check({ url })).toEqual({ ok: false, errors: { adguardhomeUrl: "adguardhome.urlInvalid" } });
  });

  it("names every wrong field", () => {
    expect(check({ url: "ftp://x", user: "a:b", password: "a\nb" })).toEqual({
      ok: false,
      errors: {
        adguardhomeUrl: "adguardhome.urlInvalid",
        user: "adguardhome.userInvalid",
        secret: "adguardhome.passwordInvalid",
      },
    });
    expect(check({ user: "admin" })).toEqual({
      ok: false,
      errors: { secret: "adguardhome.passwordInvalid" },
    });
    expect(check({ password: "pw" })).toEqual({ ok: false, errors: { user: "adguardhome.userInvalid" } });
  });
});
