import { describe, expect, it } from "vitest";
import { checkSteam } from "./check";

const KEY = "0123456789abcdef0123456789abcdef";

describe("the form of Steam", () => {
  it("sends the setting and stores what was typed as the key", () => {
    expect(checkSteam({ id: " 76561198000000000 ", key: KEY }, false)).toEqual({
      ok: true,
      patch: { steamId: "76561198000000000" },
      secrets: [{ channel: "steam:saveSecret", args: [KEY] }],
    });
  });

  it("ignores spaces around a pasted key", () => {
    expect(checkSteam({ id: "76561198000000000", key: ` ${KEY}\n` }, false)).toMatchObject({
      secrets: [{ channel: "steam:saveSecret", args: [KEY] }],
    });
    expect(checkSteam({ id: "76561198000000000", key: "  " }, true)).toMatchObject({ ok: true, secrets: [] });
  });

  it("keeps a stored key when the field stays empty", () => {
    expect(checkSteam({ id: " 76561198000000000 ", key: "" }, true)).toMatchObject({ ok: true, secrets: [] });
  });

  it.each(["", "  ", "123"])("refuses %j", (id) => {
    expect(checkSteam({ id, key: KEY }, false)).toEqual({
      ok: false,
      errors: { steamId: "steam.idInvalid" },
    });
  });

  it("names every wrong field", () => {
    expect(checkSteam({ id: "123", key: "" }, false)).toEqual({
      ok: false,
      errors: { steamId: "steam.idInvalid", secret: "steam.keyMissing" },
    });
    expect(checkSteam({ id: " 76561198000000000 ", key: "nope" }, false)).toEqual({
      ok: false,
      errors: { secret: "steam.keyInvalid" },
    });
  });
});
