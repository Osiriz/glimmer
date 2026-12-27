import { describe, expect, it } from "vitest";
import { checkUnraid } from "./check";

const KEY = "0123456789abcdef".repeat(4);

describe("the form of Unraid", () => {
  it("sends the setting and stores what was typed as the key", () => {
    expect(checkUnraid({ url: " http://tower.local ", key: KEY }, false)).toEqual({
      ok: true,
      patch: { unraidUrl: "http://tower.local" },
      secrets: [{ channel: "unraid:saveSecret", args: [KEY] }],
    });
  });

  it("ignores spaces around a pasted key", () => {
    expect(checkUnraid({ url: "http://tower.local", key: ` ${KEY}\n` }, false)).toMatchObject({
      secrets: [{ channel: "unraid:saveSecret", args: [KEY] }],
    });
    expect(checkUnraid({ url: "http://tower.local", key: "  " }, true)).toMatchObject({
      ok: true,
      secrets: [],
    });
  });

  it("keeps a stored key when the field stays empty", () => {
    expect(checkUnraid({ url: " http://tower.local ", key: "" }, true)).toMatchObject({
      ok: true,
      secrets: [],
    });
  });

  it.each(["", "ftp://x"])("refuses %j", (url) => {
    expect(checkUnraid({ url, key: KEY }, false)).toEqual({
      ok: false,
      errors: { unraidUrl: "unraid.urlInvalid" },
    });
  });

  it("names every wrong field", () => {
    expect(checkUnraid({ url: "ftp://x", key: "" }, false)).toEqual({
      ok: false,
      errors: { unraidUrl: "unraid.urlInvalid", secret: "unraid.keyMissing" },
    });
    expect(checkUnraid({ url: " http://tower.local ", key: "a\nb" }, false)).toEqual({
      ok: false,
      errors: { secret: "unraid.keyInvalid" },
    });
  });
});
