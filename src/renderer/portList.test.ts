import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { select } = vi.hoisted(() => ({
  select: { value: "", options: [] as unknown[], replaceChildren: vi.fn() },
}));

vi.mock("./elements", () => ({
  portSelect: select,
  logger: { debug: vi.fn(), info: vi.fn(), notice: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { buildPortOptions } from "../shared/display/connectionLogic";
import { describePort } from "../shared/display/deviceMatcher";
import { TURING_IDS } from "../shared/display/panelModels";
import { connection, ConnectionMachine } from "./connectionMachine";
import { outage } from "./connectionOutage";
import { logger } from "./elements";
import { PortList } from "./portList";
import { simulatedPorts } from "./simulatedPort";
import { HandshakeGate } from "../shared/display/handshakeGate";
import { TROFEO_KEY } from "../shared/display/usb/trofeo";
import { FakeTextPanel } from "../testContracts/fakeTextPanel";
import { FakeTrofeo } from "../testContracts/fakeTrofeo";
import { HidPort } from "./displayPorts";
import { handshakeGate } from "./handshakeGate";
import { state } from "./state";

const connect = vi.fn();
let list: PortList;

// A granted Turing port with its own USB serial number (the stable identity of a port).
function port(serialNumber: string): SerialPort {
  return { getInfo: () => ({ ...TURING_IDS, serialNumber }) } as unknown as SerialPort;
}

const [A, B, C] = [port("A"), port("B"), port("C")] as const;
const FOREIGN = { getInfo: () => ({ usbVendorId: 0x1234, usbProductId: 1 }) } as unknown as SerialPort;

const getPorts = vi.fn<() => Promise<SerialPort[]>>();
const requestPort = vi.fn<() => Promise<SerialPort>>();

// The user picks an entry of a list that shows these ports.
async function pickFrom(ports: SerialPort[], value: string): Promise<void> {
  getPorts.mockResolvedValue(ports);
  await list.refresh();
  select.value = value;
  select.replaceChildren.mockClear();
}

// The values of the entries that were put into the dropdown last.
function values(): (string | undefined)[] {
  return (select.replaceChildren.mock.lastCall as { value?: string }[]).map(({ value }) => value);
}

// A connection is wanted, but the last attempt ended without one.
function wantConnection(): void {
  connection.beginConnect();
  connection.ended();
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  vi.stubGlobal("navigator", { serial: { getPorts, requestPort } });
  vi.stubGlobal("document", { createElement: () => ({}) });
  Object.assign(connection, new ConnectionMachine());
  outage.clear();
  Object.assign(state, {
    lcd: null,
    settingsApplied: false,
    simulatedDisplaysEnabled: false,
    displayModel: "auto",
  });
  Object.assign(select, { value: "", options: [] });
  getPorts.mockResolvedValue([]);
  list = new PortList(connect);
});

afterEach(() => {
  list.stopPolling();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the entries", () => {
  it("are the supported displays, the first one picked", async () => {
    getPorts.mockResolvedValue([FOREIGN, A, B]);
    await list.refresh();
    expect(values()).toEqual(["0", "1"]);
    expect(select.value).toBe("0");
  });

  it("stay untouched when nothing changed", async () => {
    getPorts.mockResolvedValue([A]);
    select.options = buildPortOptions([A]).map((o) => ({ value: o.value, textContent: o.text }));
    await list.refresh();
    expect(select.replaceChildren).not.toHaveBeenCalled();
  });

  it("are only the hint without a display, with nothing picked", async () => {
    await list.refresh();
    expect(values()).toEqual([""]);
    expect(select.value).toBe("");
  });

  it.each([
    ["1", [B, A], "0"],
    ["0", [B, A], "1"],
    // Nothing was picked: the first one, whatever the old list was.
    ["", [C, B, A], "0"],
    // The picked display is gone.
    ["1", [C, A], "0"],
  ] as const)("keep the pick %j when the list changes", async (picked, next, expected) => {
    await pickFrom([A, B], picked);
    getPorts.mockResolvedValue([...next]);
    await list.refresh();
    expect(select.value).toBe(expected);
  });
});

describe("the simulated displays of a development build", () => {
  beforeEach(() => {
    state.simulatedDisplaysEnabled = true;
  });

  it("are listed after the connected ones, numbered on", async () => {
    getPorts.mockResolvedValue([A]);
    await list.refresh();
    expect(values()).toEqual([A, ...simulatedPorts()].map((_port, i) => String(i)));
    expect(select.value).toBe("0");
  });

  it("leave the hint picked without a connected one, so Connect still opens the chooser", async () => {
    await list.refresh();
    expect(values()).toEqual(["", ...simulatedPorts().map((_port, i) => String(i))]);
    expect(select.value).toBe("");
  });

  it("stay picked while the list is rebuilt", async () => {
    await pickFrom([], "0");
    // A real dropdown falls back to its first entry (the hint) when its options are replaced.
    select.replaceChildren.mockImplementation(() => {
      select.value = "";
    });
    await list.refresh();
    expect(select.replaceChildren).toHaveBeenCalledTimes(1);
    expect(select.value).toBe("0");
  });

  it("never connect by themselves, a connected display still does", async () => {
    state.settingsApplied = true;
    wantConnection();
    await list.refresh();
    expect(connect).not.toHaveBeenCalled();
    getPorts.mockResolvedValue([A]);
    await list.refresh();
    expect(connect).toHaveBeenCalledTimes(1);
  });
});

describe("a refresh", () => {
  it("is skipped while connected and while another one runs", async () => {
    state.lcd = {} as never;
    await list.refresh();
    expect(getPorts).not.toHaveBeenCalled();
    state.lcd = null;
    await Promise.all([list.refresh(), list.refresh()]);
    expect(getPorts).toHaveBeenCalledTimes(1);
  });

  it("does nothing without the Web Serial API, and says so once", async () => {
    vi.stubGlobal("navigator", {});
    await list.refresh();
    await list.refresh();
    expect(select.replaceChildren).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it("logs a failing query and stays usable", async () => {
    getPorts.mockRejectedValueOnce(new Error("boom"));
    await list.refresh();
    expect(logger.error).toHaveBeenCalledTimes(1);
    getPorts.mockResolvedValue([A]);
    await list.refresh();
    expect(select.value).toBe("0");
  });
});

describe("the automatic connect", () => {
  it("waits for the restored settings, then connects once and ends the polling", async () => {
    getPorts.mockResolvedValue([A]);
    list.startPolling();
    await vi.advanceTimersByTimeAsync(0);
    expect(connect).not.toHaveBeenCalled();
    state.settingsApplied = true;
    await list.refresh();
    expect(connect).toHaveBeenCalledTimes(1);
    expect(list.isPolling).toBe(false);
    await list.refresh();
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it("names the display that is picked", async () => {
    await pickFrom([A, B], "1");
    state.settingsApplied = true;
    await list.refresh();
    expect(vi.mocked(logger.info).mock.calls[0]?.[0]).toContain(describePort(B));
  });

  it("connects again when the display is back after a retry gave up", async () => {
    getPorts.mockResolvedValue([A]);
    connection.claimAutoStart();
    wantConnection();
    await list.refresh();
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it("does not connect when a session appeared during the query", async () => {
    let answer: (ports: SerialPort[]) => void = vi.fn();
    getPorts.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    state.settingsApplied = true;
    const refresh = list.refresh();
    state.lcd = {} as never;
    connection.established(connection.beginConnect()!, "test port");
    answer([A]);
    await refresh;
    expect(connect).not.toHaveBeenCalled();
  });
});

describe("the polling", () => {
  it("asks every 3 s and stops once a session exists", async () => {
    list.startPolling();
    await vi.advanceTimersByTimeAsync(0);
    expect(getPorts).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3000);
    expect(getPorts).toHaveBeenCalledTimes(2);
    state.lcd = {} as never;
    await vi.advanceTimersByTimeAsync(3000);
    expect(list.isPolling).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    expect(getPorts).toHaveBeenCalledTimes(2);
  });

  it("runs only once, and not while connected", () => {
    list.startPolling();
    list.startPolling();
    expect(vi.getTimerCount()).toBe(1);
    list.stopPolling();
    expect(vi.getTimerCount()).toBe(0);
    state.lcd = {} as never;
    list.startPolling();
    expect(list.isPolling).toBe(false);
  });
});

describe("choosing the display to connect", () => {
  it("takes the picked one", async () => {
    getPorts.mockResolvedValue([FOREIGN, A, B]);
    select.value = "1";
    expect(await list.choose(true)).toBe(B);
    expect(requestPort).not.toHaveBeenCalled();
  });

  it.each(["", "5", "abc", "0.5"])(
    "opens the chooser for the selection %j only after a click",
    async (value) => {
      getPorts.mockResolvedValue([A]);
      requestPort.mockResolvedValue(C);
      select.value = value;
      expect(await list.choose(false)).toBeNull();
      expect(requestPort).not.toHaveBeenCalled();
      expect(await list.choose(true)).toBe(C);
    },
  );
});

/**
 * Connect some serial displays and one HID device beside them.
 * @param device the HID device
 * @param serial the serial displays
 */
function withHid(device: object, serial: SerialPort[] = [A]): void {
  getPorts.mockResolvedValue(serial);
  vi.stubGlobal("navigator", {
    serial: { getPorts, requestPort },
    hid: { getDevices: async () => [device] },
  });
}

describe("an automatic choice with HID displays", () => {
  beforeEach(() => {
    Object.assign(handshakeGate, new HandshakeGate());
  });

  it("names the display it takes instead of a blocked Trofeo Vision, in a list that is up to date", async () => {
    withHid(new FakeTrofeo().hid());
    handshakeGate.failed(TROFEO_KEY);
    select.value = "1";
    expect(await list.choose(false)).toBe(A);
    expect(values()).toEqual(["0", "1"]);
    expect(select.value).toBe("0");
  });

  it("finds nothing and leaves the list alone when the blocked one is the only display", async () => {
    withHid(new FakeTrofeo().hid(), []);
    handshakeGate.failed(TROFEO_KEY);
    select.value = "0";
    expect(await list.choose(false)).toBeNull();
    expect(select.value).toBe("0");
    expect(select.replaceChildren).not.toHaveBeenCalled();
  });

  it("does not hold back another HID display while a different one was in use", async () => {
    withHid(new FakeTextPanel("thermaltake").hid());
    handshakeGate.connected("other");
    handshakeGate.failed(TROFEO_KEY);
    select.value = "1";
    expect(await list.choose(false)).toBeInstanceOf(HidPort);
  });

  it("takes nothing while nothing is picked", async () => {
    getPorts.mockResolvedValue([A, B]);
    select.value = "";
    expect(await list.choose(false)).toBeNull();
  });
});
