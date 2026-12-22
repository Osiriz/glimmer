import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../../src/shared/settings";
import type { AppSettings } from "../../../src/shared/settings";
import { secretsToClear } from "./secretBinding";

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
