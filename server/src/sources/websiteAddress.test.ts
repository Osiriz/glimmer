import { describe, expect, it } from "vitest";
import {
  checkWebsiteAddress,
  isAllowedWebsiteRequest,
  isBlockedPageAddress,
  isBlockedWebsiteHost,
} from "./websiteAddress";

describe("isBlockedWebsiteHost", () => {
  it.each([
    "localhost",
    "LOCALHOST",
    "dashboard.localhost",
    "localhost.",
    "dashboard.localhost.",
    "127.0.0.1",
    "127.8.9.10",
    "0.0.0.0",
    "169.254.169.254",
    "[::1]",
    "::1",
    "[::]",
    "[::ffff:7f00:1]",
    "[::ffff:a9fe:a9fe]",
    "[fe80::1]",
    "[febf::1]",
    "[fd00:ec2::254]",
  ])("refuses %s, the server itself or a link-local address", (host) => {
    expect(isBlockedWebsiteHost(host)).toBe(true);
  });

  it.each([
    "example.com",
    "localhost.example.com",
    "192.168.1.20",
    "10.0.0.5",
    "172.16.0.1",
    "169.253.1.1",
    "128.0.0.1",
    "[2001:db8::1]",
    "[fec0::1]",
    "[fd00:ec2::255]",
    "[::ffff:c0a8:114]",
    "1.2.3",
    // Only the whole host counts: a name or address that merely contains a refused spelling is another host.
    "127.0.0.1.example.com",
    "example.127.0.0.1",
    "10.254.0.1",
    "192.254.1.1",
    "[2001:db8:fe80::1]",
    "[2001::ffff:7f00:1]",
    "[::ffff:7f00:1:2]",
    // Brackets are taken off the two ends of an IPv6 host only, not out of the middle of anything.
    "1[27.0.0.1",
    "127.0.0.]1",
  ])("allows %s", (host) => {
    expect(isBlockedWebsiteHost(host)).toBe(false);
  });
});

describe("checkWebsiteAddress", () => {
  it("returns the normalized address of an allowed page", () => {
    expect(checkWebsiteAddress(" https://example.com ")).toBe("https://example.com/");
    expect(checkWebsiteAddress("http://192.168.1.20:3000/status")).toBe("http://192.168.1.20:3000/status");
  });

  it("says why the server itself is refused", () => {
    expect(() => checkWebsiteAddress("http://127.0.0.1:8080/")).toThrow(/\S/);
  });

  it("refuses the server itself, however the address is spelled", () => {
    for (const address of [
      "http://127.0.0.1:8080/",
      "http://localhost/",
      "http://[::1]:8080/",
      // A URL turns these spellings into 127.0.0.1.
      "http://2130706433/",
      "http://0x7f.1/",
      "http://127.1/",
    ]) {
      expect(() => checkWebsiteAddress(address)).toThrow();
    }
  });

  it("refuses what is no http or https address, and credentials", () => {
    for (const address of [
      "",
      "example.com",
      "file:///etc/passwd",
      "ftp://example.com/",
      "https://u:p@example.com/",
    ]) {
      expect(() => checkWebsiteAddress(address)).toThrow();
    }
  });
});

describe("isAllowedWebsiteRequest", () => {
  it("allows http and https requests to other hosts", () => {
    expect(isAllowedWebsiteRequest("https://example.com/a.js")).toBe(true);
    expect(isAllowedWebsiteRequest("http://192.168.1.20/")).toBe(true);
  });

  it("refuses the server itself, other schemes and what is no address", () => {
    expect(isAllowedWebsiteRequest("http://127.0.0.1:8080/api/diagnostics")).toBe(false);
    expect(isAllowedWebsiteRequest("file:///data/secret.key")).toBe(false);
    expect(isAllowedWebsiteRequest("ftp://example.com/")).toBe(false);
    expect(isAllowedWebsiteRequest("not an address")).toBe(false);
  });
});

describe("isBlockedPageAddress", () => {
  it.each([
    "http://127.0.0.1:8080/",
    "https://localhost/",
    "ws://127.0.0.1:8080/socket",
    "wss://[::1]/",
    "http://169.254.169.254/latest/meta-data",
  ])("refuses %s, a network address of the server itself or a link-local one", (url) => {
    expect(isBlockedPageAddress(url)).toBe(true);
  });

  it.each([
    "https://example.com/",
    "ws://192.168.1.20/socket",
    "about:blank",
    "about:srcdoc",
    "data:text/html,hi",
    "file:///data/secret.key",
    "not an address",
  ])("does not refuse %s (another host, or no network address)", (url) => {
    expect(isBlockedPageAddress(url)).toBe(false);
  });
});
