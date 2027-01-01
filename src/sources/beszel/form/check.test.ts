import { describe, expect, it } from "vitest";
import { isMessageKey } from "../../../shared/i18n/messages";
import { DEFAULT_SETTINGS } from "../../../shared/settings";
import type { AppSettings } from "../../../shared/settings";
import { BESZEL_LIST_REASONS } from "../model";
import { beszelReasonText, checkBeszel } from "./check";

const draft: AppSettings = {
  ...DEFAULT_SETTINGS,
  beszelUrl: "http://hub.example:8090",
  beszelSystem: "abc123",
  beszelHue: 3,
  beszelHue2: 4,
  beszelTheme: "light",
  beszelLayout: ["systems"],
  beszelHistory: false,
  beszelUseAppColors: false,
};
const URL = " http://hub.example:8090 ";
const LOGIN = { email: " me@example.test ", password: "pass:word" };
const NO_LOGIN = { email: "", password: "" };

describe("the form of Beszel", () => {
  it("sends its settings and stores a typed login", () => {
    expect(checkBeszel(draft, { url: URL, ...LOGIN }, false)).toEqual({
      ok: true,
      patch: {
        beszelUrl: "http://hub.example:8090",
        beszelSystem: "abc123",
        beszelHue: 3,
        beszelHue2: 4,
        beszelTheme: "light",
        beszelLayout: ["systems"],
        beszelHistory: false,
        beszelUseAppColors: false,
      },
      secrets: [{ channel: "beszel:saveSecret", args: ["me@example.test", "pass:word"] }],
    });
  });

  it("keeps a stored login when nothing is typed", () => {
    expect(checkBeszel(draft, { url: URL, ...NO_LOGIN }, true)).toMatchObject({ ok: true, secrets: [] });
  });

  it("forgets the server when the address leads to another hub, and only then", () => {
    const path = { url: "hub.example:8090/system/x", ...LOGIN };
    expect(checkBeszel(draft, path, false)).toMatchObject({ patch: { beszelSystem: "abc123" } });
    const other = { url: "http://other.example:8090", ...LOGIN };
    expect(checkBeszel(draft, other, false)).toMatchObject({ patch: { beszelSystem: "" } });
  });

  it("names every wrong field", () => {
    expect(checkBeszel(draft, { url: "ftp://x", ...NO_LOGIN }, false)).toEqual({
      ok: false,
      errors: { beszelUrl: "beszel.urlInvalid", user: "beszel.loginMissing" },
    });
    expect(checkBeszel(draft, { url: URL, email: "me@example.test", password: "" }, true)).toEqual({
      ok: false,
      errors: { secret: "beszel.passwordInvalid" },
    });
    expect(checkBeszel(draft, { url: URL, email: "me@example.test", password: "" }, false)).toEqual({
      ok: false,
      errors: { secret: "beszel.passwordInvalid" },
    });
    expect(checkBeszel(draft, { url: URL, email: "", password: "pw" }, false)).toEqual({
      ok: false,
      errors: { user: "beszel.emailInvalid" },
    });
  });

  it("has a text for every reason the servers could not be read", () => {
    for (const reason of BESZEL_LIST_REASONS) expect(isMessageKey(beszelReasonText(reason))).toBe(true);
  });
});
