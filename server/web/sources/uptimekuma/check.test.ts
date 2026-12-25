import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../../../src/shared/settings";
import { checkUptimekuma } from "./check";

describe("the form of Uptime Kuma", () => {
  it("sends the typed address and its own settings, and nothing else", () => {
    const look = {
      uptimekumaTheme: "light",
      uptimekumaUseAppColors: false,
      uptimekumaHue: 11,
      uptimekumaHue2: 12,
    } as const;
    const draft = { ...DEFAULT_SETTINGS, ...look, uptimekumaUrl: "http://192.168.1.99/status/old" };
    expect(checkUptimekuma(draft, "  http://192.168.1.10:3001/status/home ")).toEqual({
      ok: true,
      patch: { uptimekumaUrl: "http://192.168.1.10:3001/status/home", ...look },
      secrets: [],
    });
  });

  it.each(["", "ftp://x", "http://u:p@kuma.example/status/home", "http://kuma.example/dashboard"])(
    "refuses the address %j",
    (url) => {
      expect(checkUptimekuma(DEFAULT_SETTINGS, url)).toEqual({
        ok: false,
        errors: { uptimekumaUrl: "uptimekuma.urlInvalid" },
      });
    },
  );
});
