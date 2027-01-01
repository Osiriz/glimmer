import { describe, expect, it } from "vitest";
import { isLinkLocalHostname, isLoopbackHostname } from "./hostAddress";

// The host as a URL spells it.
const hostOf = (address: string): string => new URL(address).hostname;

describe("isLoopbackHostname", () => {
  it.each([
    "http://localhost/",
    "http://LOCALHOST./",
    "http://localhost../",
    "http://app.localhost/",
    "http://127.0.0.1/",
    "http://127.9.8.7/",
    "http://2130706433/",
    "http://0.0.0.0/",
    "http://[::1]/",
    "http://[::]/",
    "http://[::ffff:127.0.0.1]/",
  ])("knows %s", (address) => {
    expect(isLoopbackHostname(hostOf(address))).toBe(true);
    expect(isLinkLocalHostname(hostOf(address))).toBe(false);
  });
});

describe("isLinkLocalHostname", () => {
  it.each([
    "http://169.254.169.254/",
    "http://[fe80::1]/",
    "http://[febf::1]/",
    "http://[fd00:ec2::254]/",
    "http://[::ffff:169.254.1.1]/",
  ])("knows %s", (address) => {
    expect(isLinkLocalHostname(hostOf(address))).toBe(true);
    expect(isLoopbackHostname(hostOf(address))).toBe(false);
  });
});

describe("other hosts", () => {
  it.each([
    "http://192.168.1.10/",
    "http://169.253.0.1/",
    "http://192.254.0.1/",
    "http://127.0.0.1.example.org/",
    "http://169.254.1.1.example.org/",
    "http://[2001:db8::fe80:1]/",
    "http://[1::ffff:7f00:1]/",
    "http://10.169.254.1/",
    "http://[fec0::1]/",
    "http://[fd00::1]/",
    "http://localhost.example.org/",
    "http://nas/",
  ])("lets %s through", (address) => {
    expect(isLoopbackHostname(hostOf(address))).toBe(false);
    expect(isLinkLocalHostname(hostOf(address))).toBe(false);
  });
});

describe("IPv4 addresses inside IPv6 addresses", () => {
  it("reads all four numbers of a mapped address", () => {
    expect(isLinkLocalHostname("[::ffff:a9fe:a9fe]")).toBe(true);
  });

  it("reads only a whole address", () => {
    expect(isLoopbackHostname("[::ffff:0:7f00:1]")).toBe(false);
    expect(isLoopbackHostname("host-127.0.0.1")).toBe(false);
  });
});
