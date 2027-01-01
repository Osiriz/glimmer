import { describe, expect, it } from "vitest";
import { DEFAULT_CAPABILITIES } from "../display/panelDriver";
import { ConnectionFacts } from "./connectionFacts";
import { FactsSnapshotSchema, SEEN_DEVICES_MAX, displayName, type SeenDevice } from "./displayFacts";

const display = { ids: { vendor: 0x1a86, product: 0x5722 }, way: "serial", protocol: "revA" } as const;

/** @returns a recorder with a clock that counts up */
function recorder() {
  let time = 1000;
  return new ConnectionFacts(() => time++);
}

describe("ConnectionFacts", () => {
  it("starts empty", () => {
    const facts = recorder();
    expect(facts.snapshot()).toMatchObject({
      display: null,
      connection: { state: "idle", connectedSince: null, losses: 0, reconnects: 0, lastFailure: null },
      pictures: { sent: 0, failed: 0, retried: 0, lastBytes: null, lastMs: null },
      seen: [],
    });
    expect(facts.label()).toBe("no display, step open");
  });

  it("goes through a connect, a loss and a reconnect and keeps the display", () => {
    const facts = recorder();
    facts.found(display);
    expect(facts.label()).toBe("revA, USB 1a86:5722, step open");
    facts.step("init");
    facts.sized({ width: 320, height: 480 }, DEFAULT_CAPABILITIES);
    facts.connected();
    expect(facts.snapshot().connection).toMatchObject({ state: "connected", connectedSince: 1000 });
    facts.step("running");
    facts.lost();
    facts.lost();
    expect(facts.snapshot().connection).toMatchObject({ state: "lost", losses: 1, connectedSince: null });
    expect(facts.snapshot().display).toMatchObject({ width: 320, height: 480 });
    facts.found(display);
    expect(facts.snapshot().display?.width).toBe(320);
    facts.step("greeting");
    facts.failed("notResponding");
    expect(facts.snapshot().connection).toMatchObject({
      state: "failed",
      lastFailure: { code: "notResponding", step: "greeting", at: 1001 },
    });
    facts.connected();
    expect(facts.snapshot().connection).toMatchObject({ losses: 1, reconnects: 1 });
    facts.connected();
    expect(facts.snapshot().connection.reconnects).toBe(1);
  });

  it("forgets the size when another display is found", () => {
    const facts = recorder();
    facts.sized({ width: 1, height: 1 }, DEFAULT_CAPABILITIES);
    expect(facts.snapshot().display).toBeNull();
    facts.found(display);
    facts.sized({ width: 1e9, height: 0 }, DEFAULT_CAPABILITIES);
    expect(facts.snapshot().display).toMatchObject({ width: 10_000, height: 1 });
    for (const other of [
      { ...display, ids: { vendor: 1, product: 0x5722 } },
      { ...display, ids: { vendor: 0x1a86, product: 1 } },
      { ...display, way: "usb" as const },
      { ...display, protocol: "revB" as const },
    ]) {
      facts.found(display);
      facts.sized({ width: 320, height: 480 }, DEFAULT_CAPABILITIES);
      facts.found(other);
      expect(facts.snapshot().display?.width).toBeNull();
    }
  });

  it("labels a display without USB IDs with its way", () => {
    const facts = recorder();
    facts.found({ ids: null, way: "simulated", protocol: "revA" });
    expect(facts.label()).toBe("revA, simulated, step open");
  });

  it("counts transfers and retries", () => {
    const facts = recorder();
    facts.transfer({ kind: "region", bytes: 10, ms: 1.6 });
    facts.transfer({ kind: "failed", bytes: 99, ms: 99 });
    facts.retried();
    expect(facts.snapshot().pictures).toEqual({ sent: 1, failed: 1, retried: 1, lastBytes: 10, lastMs: 2 });
  });

  it("keeps at most the allowed devices, the ignored ones last, and copies them", () => {
    const facts = recorder();
    const ignored: SeenDevice = { ids: null, way: "usb", verdict: "ignored" };
    const used: SeenDevice = { ids: { vendor: 1, product: 2 }, way: "usb", verdict: "used" };
    facts.seen([...Array.from({ length: SEEN_DEVICES_MAX }, () => ignored), used]);
    const { seen } = facts.snapshot();
    expect(seen).toHaveLength(SEEN_DEVICES_MAX);
    expect(seen[0]).toEqual(used);
    seen[0]!.ids!.vendor = 9;
    expect(facts.snapshot().seen[0]?.ids?.vendor).toBe(1);
    expect(FactsSnapshotSchema.safeParse(facts.snapshot()).success).toBe(true);
  });
});

describe("ConnectionFacts, the first picture and a close on purpose", () => {
  const found = { ids: null, way: "serial", protocol: "revA" } as const;

  it("is at the first picture until one has arrived", () => {
    const facts = new ConnectionFacts(() => 1);
    facts.found(found);
    facts.connected();
    expect(facts.label()).toContain("step firstFrame");
    facts.transfer({ kind: "failed", bytes: 0, ms: 1 });
    expect(facts.label()).toContain("step firstFrame");
    facts.transfer({ kind: "full", bytes: 1, ms: 1 });
    expect(facts.label()).toContain("step running");
    facts.step("init");
    facts.transfer({ kind: "full", bytes: 1, ms: 1 });
    expect(facts.label()).toContain("step init");
  });

  it("is idle after a close, and the next connect is no reconnect", () => {
    const facts = new ConnectionFacts(() => 1);
    facts.connected();
    facts.lost();
    facts.closed();
    expect(facts.snapshot().connection).toMatchObject({ state: "idle", connectedSince: null, losses: 1 });
    facts.connected();
    expect(facts.snapshot().connection.reconnects).toBe(0);
  });
});

describe("ConnectionFacts and the display the connection is about", () => {
  it("names its USB IDs after a loss, and none once the connection was closed", () => {
    const facts = recorder();
    expect(facts.currentIds()).toBeNull();
    facts.found(display);
    facts.lost();
    expect(facts.currentIds()).toEqual(display.ids);
    facts.closed();
    expect(facts.currentIds()).toBeNull();
    // The report keeps the display.
    expect(facts.snapshot().display?.ids).toEqual(display.ids);
    facts.found({ ids: null, way: "simulated", protocol: "revA" });
    expect(facts.currentIds()).toBeNull();
  });
});

describe("ConnectionFacts and a display that is not supported", () => {
  const ids = { vendor: 0x1a86, product: 0xfe0c };

  it("takes a seen one while no display was found", () => {
    const facts = recorder();
    facts.seen([{ ids, way: "serial", verdict: "unsupported" }]);
    const snapshot = facts.snapshot();
    expect(snapshot.display).toMatchObject({ ids, way: "serial", protocol: null, width: null });
    expect(FactsSnapshotSchema.safeParse(snapshot).success).toBe(true);
    expect(facts.label()).toBe("unsupported, USB 1a86:fe0c, step open");
    expect(displayName(snapshot.display)).toContain("1a86:fe0c");
  });

  it("keeps a display that was found", () => {
    const facts = recorder();
    facts.found(display);
    facts.seen([{ ids, way: "serial", verdict: "unsupported" }]);
    expect(facts.snapshot().display?.protocol).toBe("revA");
  });
});

describe("ConnectionFacts and seen devices without a display", () => {
  it("does not take a supported one for the display", () => {
    const facts = recorder();
    facts.seen([{ ids: display.ids, way: "serial", verdict: "available" }]);
    expect(facts.snapshot().display).toBeNull();
  });
});
