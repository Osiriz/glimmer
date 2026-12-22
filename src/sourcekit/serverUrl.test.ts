import { describe, expect, it } from "vitest";
import { SERVER_URL_MAX_LENGTH, isLoopbackHost, normalizeServerUrl } from "./serverUrl";

describe("normalizeServerUrl", () => {
  it.each([
    ["http://tower.local", "http://tower.local"],
    ["https://tower.local", "https://tower.local"],
    ["tower.local", "http://tower.local"],
    ["  Tower.Local  ", "http://tower.local"],
    ["192.168.1.10:8080", "http://192.168.1.10:8080"],
    ["http://192.168.1.10:80", "http://192.168.1.10"],
    ["https://tower.local:443/", "https://tower.local"],
    ["http://[::1]:3000", "http://[::1]:3000"],
    ["[fd00::1]", "http://[fd00::1]"],
    ["HTTP://TOWER", "http://tower"],
  ])("accepts %s", (input, origin) => {
    expect(normalizeServerUrl(input)).toBe(origin);
  });

  it("drops path, query and fragment so the key can only go to the typed host", () => {
    expect(normalizeServerUrl("http://tower/graphql?x=1#frag")).toBe("http://tower");
    expect(normalizeServerUrl("tower/some/where")).toBe("http://tower");
  });

  it.each([
    "",
    "   ",
    "ftp://tower",
    "http:/192.168.1.5",
    "https:/tower.local",
    "javascript:alert(1)",
    "file:///etc/passwd",
    "ws://tower",
    "http://user@tower",
    "http://user:pass@tower",
    "http://:pass@tower",
    "http://",
    "http://exa mple.com",
    "http://tower:99999",
    "http://[::1",
    "://tower",
    "\u0000",
  ])("rejects %j", (input) => {
    expect(normalizeServerUrl(input)).toBeNull();
  });

  it("rejects an input that is too long and accepts one at the limit", () => {
    const prefix = "http://";
    const atLimit = prefix + "a".repeat(SERVER_URL_MAX_LENGTH - prefix.length);
    expect(normalizeServerUrl(atLimit)).not.toBeNull();
    expect(normalizeServerUrl(atLimit + "a")).toBeNull();
  });
});

describe("normalizeServerUrl: the scheme checks only look at the start of the text", () => {
  it("does not mistake a later single-slash colon for a typo'd scheme", () => {
    expect(normalizeServerUrl("tower/a:/b")).toBe("http://tower");
  });

  it("does not mistake a later scheme separator for a scheme of the whole text", () => {
    expect(normalizeServerUrl("tower/a://b")).toBe("http://tower");
    expect(normalizeServerUrl("tower:8080/redirect?to=https://other")).toBe("http://tower:8080");
  });
});

describe("isLoopbackHost", () => {
  it("knows this PC", () => {
    for (const host of ["localhost", " LOCALHOST ", "127.0.0.1", "127.1.2.3", "::1", "[::1]"]) {
      expect(isLoopbackHost(host)).toBe(true);
    }
    for (const host of ["192.168.1.20", "pc.local", "127.0.0", "localhost.evil.com"]) {
      expect(isLoopbackHost(host)).toBe(false);
    }
  });

  it("knows the whole 127.x.x.x range and nothing around it", () => {
    for (const host of ["127.10.0.0", "127.0.10.0", "127.0.0.10", "127.100.100.100"]) {
      expect(isLoopbackHost(host), host).toBe(true);
    }
    for (const host of ["1127.0.0.1", "127.0.0.1.evil.com", "128.0.0.1"]) {
      expect(isLoopbackHost(host), host).toBe(false);
    }
  });
});
