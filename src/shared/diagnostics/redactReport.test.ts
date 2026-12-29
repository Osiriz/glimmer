import { describe, expect, it } from "vitest";
import { redactReport } from "./redactReport";

describe("redactReport", () => {
  it.each([
    "10.0.0.1",
    "192.168.178.20",
    "fe80::1a2b:3c4d:5e6f",
    "2001:db8:0:0:0:0:2:1",
    "::1",
    "::ffff:10.1.2.3",
    "fe80::1%eth0",
    "aa:bb:cc:dd:ee:ff",
  ])("masks the address %s", (address) => {
    const out = redactReport(`connect to ${address}: refused`);
    expect(out).toContain("<ip>");
    for (const part of address.split(/[.:%]/).filter((piece) => piece.length > 2)) {
      expect(out).not.toContain(part);
    }
  });

  it.each([
    "10.0.26300",
    "45.0.0",
    "Chromium 156.0.7339.133",
    "[2026-12-29T10:00:00.000Z] [WARN] x",
    "at 10:00:00",
    "USB 1a86:5722",
    "a/b 16/9 text/plain 29.12.2026",
    "zod@4.1.0",
    "Error::add",
  ])("keeps %s", (text) => {
    expect(redactReport(text)).toBe(text);
  });

  it("keeps the port behind an address", () => {
    expect(redactReport("to 192.168.178.20:8085")).toBe("to <ip>:8085");
  });

  it("stays fast on very long lines", () => {
    for (const unit of ["x", "a.", "a-", ":", "1.", "a:"]) {
      const text = unit.repeat(100_000 / unit.length);
      const start = performance.now();
      redactReport(text);
      expect(performance.now() - start).toBeLessThan(2000);
    }
  });

  it("masks URLs, e-mail addresses and host names", () => {
    const out = redactReport(
      "GET http://me:pw@box:80/x?k=1 wss://gateway.example me@host.example root@10.0.0.2 ENOTFOUND pihole nas.fritz.box",
    );
    for (const secret of ["pw", "box:", "gateway", "me@", "root", "pihole", "nas"]) {
      expect(out).not.toContain(secret);
    }
  });

  it("masks a serial number and keeps the ones that name a model", () => {
    const serial = redactReport("found A1B2C3 (USB 0x1a86:0x5722).");
    expect(serial).not.toContain("A1B2C3");
    for (const text of [
      "found USB35INCHIPSV2 (USB 0x1a86:0x5722).",
      'found Turing 8.8" (USB 0x1cbe:0x0088).',
      "found BeadaPanel (USB 0x4e58:0x1001).",
      "found USB 0x1a86:0x5722.",
    ]) {
      expect(redactReport(text)).toBe(text);
    }
  });
});
