import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../../shared/settings";
import { LHM_ADDRESS_MAX_LENGTH, LHM_HOST_MAX_LENGTH } from "../model";
import { checkLhm, type LhmTyped, parsePort } from "./check";

/**
 * Check a form.
 * @param typed the fields that differ from a form with a usable host
 * @returns the outcome
 */
const check = (typed: Partial<LhmTyped>) =>
  checkLhm(DEFAULT_SETTINGS, { host: "localhost", port: "", user: "", password: "", ...typed });

describe("parsePort", () => {
  it("reads a port, an empty field as the default, and refuses the rest", () => {
    expect(parsePort("8086")).toBe(8086);
    expect(parsePort(" ")).toBe(8085);
    expect(parsePort("0")).toBeNull();
    expect(parsePort("65536")).toBeNull();
    expect(parsePort("80a")).toBeNull();
    // Number() would read these as ports.
    expect(parsePort("0x50")).toBeNull();
    expect(parsePort("1e3")).toBeNull();
    expect(parsePort("12345")).toBe(12345);
    expect(parsePort("123456")).toBeNull();
  });
});

describe("the form of LibreHardwareMonitor", () => {
  it("sends its own settings and nothing else", () => {
    const { lhmTheme, lhmUseAppColors, lhmHue, lhmHue2, lhmLayout, lhmHistory } = DEFAULT_SETTINGS;
    expect(check({ host: " 192.168.1.20 ", port: "8086" })).toEqual({
      ok: true,
      patch: {
        lhmHost: "192.168.1.20",
        lhmPort: 8086,
        lhmConfigured: true,
        lhmTheme,
        lhmUseAppColors,
        lhmHue,
        lhmHue2,
        lhmLayout,
        lhmHistory,
      },
      secrets: [],
    });
  });

  it.each(["", "a b", "tower.local:8080", "h".repeat(300)])("refuses the host %j", (host) => {
    expect(check({ host })).toEqual({ ok: false, errors: { lhmHost: "lhm.hostInvalid" } });
  });

  it("allows the longest address and no longer one", () => {
    const longest = `https://${"a".repeat(LHM_HOST_MAX_LENGTH)}/`;
    expect(longest).toHaveLength(LHM_ADDRESS_MAX_LENGTH);
    expect(check({ host: longest }).ok).toBe(true);
    expect(check({ host: `${longest}/` }).ok).toBe(false);
  });

  it("refuses a wrong port", () => {
    expect(check({ port: "x" })).toEqual({ ok: false, errors: { port: "lhm.portInvalid" } });
  });

  it("stores the login only when both parts are given", () => {
    expect(check({ user: "me", password: "pw" })).toMatchObject({
      ok: true,
      secrets: [{ channel: "lhm:saveSecret", args: ["me", "pw"] }],
    });
    // A space pasted along is no part of the name; in a password it may be one.
    expect(check({ user: " me ", password: " pw " })).toMatchObject({
      secrets: [{ channel: "lhm:saveSecret", args: ["me", " pw "] }],
    });
    expect(check({ user: "me" })).toEqual({ ok: false, errors: { secret: "lhm.passwordMissing" } });
    expect(check({ password: "pw" })).toEqual({ ok: false, errors: { user: "lhm.userInvalid" } });
    expect(check({ user: "a:b", password: "pw" })).toEqual({
      ok: false,
      errors: { user: "lhm.userInvalid" },
    });
  });

  it("keeps a stored login when both fields are empty, and checks a new password", () => {
    expect(check({})).toMatchObject({ ok: true, secrets: [] });
    expect(check({ user: "me", password: "a\nb" })).toEqual({
      ok: false,
      errors: { secret: "lhm.passwordMissing" },
    });
  });
});
