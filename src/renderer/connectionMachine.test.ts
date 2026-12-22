import { beforeEach, describe, expect, it } from "vitest";
import { connection, ConnectionMachine } from "./connectionMachine";

let machine: ConnectionMachine;

beforeEach(() => {
  machine = new ConnectionMachine();
});

// Brings the machine into a phase through real transitions.
const enter = {
  idle: () => undefined,
  connecting: () => machine.beginConnect(),
  connected: () => machine.established(machine.beginConnect()!, "port"),
  closing: () => machine.beginDisconnect(),
};
const phases = Object.keys(enter) as (keyof typeof enter)[];

describe("the phases", () => {
  it("starts idle, with no connection wanted", () => {
    expect(connection.phase).toEqual({ kind: "idle" });
    expect(connection.wanted).toBe(false);
    expect(connection.reconnectAttempts).toBe(0);
    expect(connection.shouldReconnect).toBe(false);
  });

  it("goes through a connection and back", () => {
    const attempt = machine.beginConnect()!;
    expect(machine.phase).toEqual({ kind: "connecting", attempt });
    machine.established(attempt, "COM3");
    expect(machine.phase).toEqual({ kind: "connected", attempt, portDesc: "COM3" });
    machine.beginDisconnect();
    expect(machine.phase).toEqual({ kind: "closing" });
    machine.ended();
    expect(machine.phase).toEqual({ kind: "idle" });
  });

  it.each(phases)("says what is going on while %s", (kind) => {
    enter[kind]();
    expect(machine.phase.kind).toBe(kind);
    expect(machine.isConnecting).toBe(kind === "connecting");
    expect(machine.isClosing).toBe(kind === "closing");
  });

  it.each(phases)("starts a connect only from idle, not while %s", (kind) => {
    enter[kind]();
    const before = machine.phase;
    const attempt = machine.beginConnect();
    if (kind === "idle") expect(attempt).not.toBeNull();
    else {
      expect(attempt).toBeNull();
      expect(machine.phase).toBe(before);
    }
  });

  it.each(phases)("handles a loss only while connected, not while %s", (kind) => {
    enter[kind]();
    const before = machine.phase;
    expect(machine.beginLoss()).toBe(kind === "connected");
    if (kind === "connected") expect(machine.isClosing).toBe(true);
    else expect(machine.phase).toBe(before);
  });

  it("handles a loss that is reported twice once", () => {
    enter.connected();
    expect(machine.beginLoss()).toBe(true);
    expect(machine.beginLoss()).toBe(false);
  });
});

describe("the owner of the connection", () => {
  it("is the attempt while it connects and while it is connected", () => {
    const attempt = machine.beginConnect()!;
    expect(machine.owns(attempt)).toBe(true);
    machine.established(attempt, "port");
    expect(machine.owns(attempt)).toBe(true);
  });

  it("is no longer the attempt after a disconnect, also when the next one has begun", () => {
    const first = machine.beginConnect()!;
    machine.beginDisconnect();
    expect(machine.owns(first)).toBe(false);
    machine.ended();
    expect(machine.owns(first)).toBe(false);
    const second = machine.beginConnect()!;
    expect(machine.owns(first)).toBe(false);
    expect(machine.owns(second)).toBe(true);
  });

  it("refuses the success of an attempt that was ended", () => {
    const attempt = machine.beginConnect()!;
    machine.beginDisconnect();
    expect(() => machine.established(attempt, "port")).toThrow();
    expect(machine.isClosing).toBe(true);
  });
});

describe("the wish for a connection", () => {
  it("survives a failed attempt and a loss", () => {
    machine.beginConnect();
    machine.ended();
    expect(machine.shouldReconnect).toBe(true);
    enter.connected();
    machine.beginLoss();
    machine.ended();
    expect(machine.shouldReconnect).toBe(true);
  });

  it.each(["connecting", "connected", "closing"] as const)("reconnects nothing while %s", (kind) => {
    machine.beginConnect();
    machine.ended();
    enter[kind]();
    expect(machine.wanted).toBe(true);
    expect(machine.shouldReconnect).toBe(false);
  });

  it("ends with a disconnect of the user, which keeps the backoff", () => {
    machine.beginConnect();
    machine.ended();
    machine.retryScheduled();
    machine.stopWanting();
    expect(machine.wanted).toBe(false);
    expect(machine.shouldReconnect).toBe(false);
    expect(machine.reconnectAttempts).toBe(1);
  });

  it("ends with a dismissed chooser, which also forgets the retries", () => {
    machine.beginConnect();
    machine.ended();
    machine.retryScheduled();
    machine.dismissed();
    expect(machine.wanted).toBe(false);
    expect(machine.reconnectAttempts).toBe(0);
  });
});

describe("a computer that sleeps", () => {
  it("wants its connection back only once it is awake", () => {
    enter.connected();
    machine.fellAsleep();
    machine.beginDisconnect();
    machine.ended();
    expect(machine.wanted).toBe(true);
    expect(machine.shouldReconnect).toBe(false);
    machine.wokeUp();
    expect(machine.shouldReconnect).toBe(true);
  });

  it("keeps the automatic start for later", () => {
    machine.fellAsleep();
    expect(machine.claimAutoStart()).toBe(false);
    machine.wokeUp();
    expect(machine.claimAutoStart()).toBe(true);
  });

  it("lets the user connect at once, which ends the pause", () => {
    machine.fellAsleep();
    expect(machine.beginConnect()).not.toBeNull();
    machine.ended();
    expect(machine.shouldReconnect).toBe(true);
  });
});

describe("the retries and the RESET", () => {
  it("counts the retries until a connect succeeds", () => {
    machine.retryScheduled();
    machine.retryScheduled();
    expect(machine.reconnectAttempts).toBe(2);
    enter.connected();
    expect(machine.reconnectAttempts).toBe(0);
  });

  it("asks for a RESET on a retry only, and once until the next success", () => {
    expect(machine.beginConnect()!.resetFirst).toBe(false);
    machine.ended();
    machine.retryScheduled();
    expect(machine.beginConnect()!.resetFirst).toBe(true);
    machine.resetSent();
    machine.ended();
    const attempt = machine.beginConnect()!;
    expect(attempt.resetFirst).toBe(false);
    machine.established(attempt, "port");
    machine.beginLoss();
    machine.ended();
    machine.retryScheduled();
    expect(machine.beginConnect()!.resetFirst).toBe(true);
  });

  it("may send a RESET again after the user disconnected", () => {
    machine.retryScheduled();
    machine.resetSent();
    machine.stopWanting();
    expect(machine.beginConnect()!.resetFirst).toBe(true);
  });
});

describe("the automatic start", () => {
  it("is allowed once", () => {
    expect(machine.claimAutoStart()).toBe(true);
    expect(machine.claimAutoStart()).toBe(false);
  });

  it.each(["connecting", "connected", "closing"] as const)("is not allowed while %s", (kind) => {
    enter[kind]();
    expect(machine.claimAutoStart()).toBe(false);
  });

  it("stays allowed after a failed attempt of the user, but not after a success", () => {
    machine.beginConnect();
    expect(machine.claimAutoStart()).toBe(false);
    machine.ended();
    expect(machine.claimAutoStart()).toBe(true);
    machine = new ConnectionMachine();
    enter.connected();
    machine.ended();
    expect(machine.claimAutoStart()).toBe(false);
  });
});
