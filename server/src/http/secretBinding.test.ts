import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../../src/shared/settings";
import type { AppSettings } from "../../../src/shared/settings";
import { asksOtherAddress, secretsToClear, typedForOtherAddress } from "./secretBinding";

const base: AppSettings = {
  ...DEFAULT_SETTINGS,
  piholeUrl: "http://192.168.1.2",
  adguardhomeUrl: "http://192.168.1.3:3000",
  unraidUrl: "http://tower.lan",
  lhmHost: "192.168.1.5",
  lhmPort: 8085,
};

describe("secretsToClear", () => {
  it("clears nothing when no address changed", () => {
    expect(secretsToClear(base, { ...base, brightness: 10 })).toEqual([]);
  });

  it("does not take a spelling of the same address for a change", () => {
    expect(
      secretsToClear(base, { ...base, piholeUrl: "192.168.1.2/", unraidUrl: "HTTP://TOWER.lan:80" }),
    ).toEqual([]);
  });

  it.each([
    ["piholeUrl", "http://evil.example", "pihole:clearSecret"],
    ["adguardhomeUrl", "http://evil.example", "adguardhome:clearSecret"],
    ["unraidUrl", "https://tower.lan", "unraid:clearSecret"],
    ["unraidUrl", "", "unraid:clearSecret"],
    ["lhmHost", "evil.example", "lhm:clearSecret"],
    ["lhmPort", 9999, "lhm:clearSecret"],
  ] as const)("clears the secret when %s becomes %j", (key, value, channel) => {
    expect(secretsToClear(base, { ...base, [key]: value })).toEqual([channel]);
  });

  it("keeps a secret saved before the address was typed", () => {
    const empty = { ...base, piholeUrl: "", unraidUrl: "not a url ::" };
    expect(
      secretsToClear(empty, { ...empty, piholeUrl: "http://evil.example", unraidUrl: "http://x" }),
    ).toEqual([]);
  });
});

describe("asksOtherAddress", () => {
  const settings = { ...base, beszelUrl: "http://192.168.1.10:8090" };

  it("lets the servers of Beszel be read from the saved address only", () => {
    expect(asksOtherAddress("beszel:systems", settings, ["192.168.1.10:8090/system/x"])).toBe(false);
    expect(asksOtherAddress("beszel:systems", settings, ["http://evil.example"])).toBe(true);
    expect(asksOtherAddress("beszel:systems", base, ["http://evil.example"])).toBe(true);
  });

  it("leaves other channels and wrong arguments to their checks", () => {
    expect(asksOtherAddress("rss:check", settings, ["http://news.example"])).toBe(false);
    expect(asksOtherAddress("beszel:systems", settings, null)).toBe(false);
  });
});

describe("typedForOtherAddress", () => {
  it.each([
    ["pihole:saveSecret", { piholeUrl: "http://192.168.1.2" }, { piholeUrl: "http://evil.example" }],
    [
      "adguardhome:saveSecret",
      { adguardhomeUrl: "192.168.1.3:3000/login.html" },
      { adguardhomeUrl: "http://192.168.1.3" },
    ],
    ["unraid:saveSecret", { unraidUrl: "HTTP://TOWER.lan:80" }, { unraidUrl: "https://tower.lan" }],
    ["lhm:saveSecret", { lhmHost: "192.168.1.5", lhmPort: 8085 }, { lhmHost: "192.168.1.5", lhmPort: 9999 }],
  ])("compares the address of %s with the saved one", (channel, same, other) => {
    expect(typedForOtherAddress(channel, base, same)).toBe(false);
    expect(typedForOtherAddress(channel, base, other)).toBe(true);
  });

  it.each([null, "x", { piholeUrl: 5 }])("refuses what is no settings (%j)", (typedFor) => {
    expect(typedForOtherAddress("pihole:saveSecret", base, typedFor)).toBe(true);
  });

  it("does not ask for sources with a fixed address and for other channels", () => {
    expect(typedForOtherAddress("steam:saveSecret", base, null)).toBe(false);
    expect(typedForOtherAddress("pihole:clearSecret", base, null)).toBe(false);
  });
});
