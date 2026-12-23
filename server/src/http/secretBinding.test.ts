import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../../src/shared/settings";
import type { AppSettings } from "../../../src/shared/settings";
import { SECRET_MODES, SOURCES } from "../../../src/sources/registry";
import { ADDRESS_KEYS, namesBoundAddress, secretsToClear } from "./secretBinding";

const base: AppSettings = {
  ...DEFAULT_SETTINGS,
  piholeUrl: "http://192.168.1.2",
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

describe("namesBoundAddress", () => {
  it("recognizes a change of a bound address, and nothing else", () => {
    expect(namesBoundAddress({ brightness: 10, piholeUrl: "" })).toBe(true);
    for (const patch of [{ brightness: 10 }, {}, null, "piholeUrl"])
      expect(namesBoundAddress(patch)).toBe(false);
  });

  it("knows the address of every source whose secret is bound to one", () => {
    const empty = { ...base, piholeUrl: "", unraidUrl: "", lhmHost: "" };
    for (const mode of SECRET_MODES) {
      const { address } = SOURCES[mode].secret;
      if (address === null) continue;
      expect(address.origin(base), mode).not.toBeNull();
      // Without the settings of the list there is no address left.
      expect(address.origin(empty), mode).toBeNull();
    }
    expect(ADDRESS_KEYS).toContain("lhmPort");
  });
});
