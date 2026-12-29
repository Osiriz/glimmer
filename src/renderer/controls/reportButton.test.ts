import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  /** Minimal stand-in for a DOM control: an EventTarget with plain properties. */
  class FakeControl extends EventTarget {
    value = "";
    textContent = "";
    hidden = true;
    dataset: Record<string, string> = {};
  }
  return {
    FakeControl,
    reportBtn: new FakeControl(),
    reportStatus: new FakeControl(),
    screenModeSelect: new FakeControl(),
    copyReport: vi.fn((_context: unknown) => Promise.resolve()),
    bridge: { present: true },
    logger: { warn: vi.fn(), debug: vi.fn() },
    seenDevices: vi.fn(),
  };
});

vi.mock("../elements", () => ({
  get appInfo() {
    return h.bridge.present ? { copyReport: h.copyReport } : undefined;
  },
  logger: h.logger,
  reportBtn: h.reportBtn,
  reportStatus: h.reportStatus,
  screenModeSelect: h.screenModeSelect,
}));

vi.mock("../displayPorts", () => ({ seenDevices: h.seenDevices }));

import { connectionFacts } from "../connectionFacts";
import { REPORT_STATUS_MS, wireReportButton } from "./reportButton";

/** Click the button and wait until the handler has finished. */
async function click(): Promise<void> {
  h.reportBtn.dispatchEvent(new Event("click"));
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  h.bridge.present = true;
  h.copyReport.mockImplementation(() => Promise.resolve());
  h.screenModeSelect.value = "clock";
  h.reportStatus.hidden = true;
  h.reportStatus.textContent = "";
  h.seenDevices.mockResolvedValue([]);
});

afterEach(() => vi.useRealTimers());

wireReportButton();

describe("report button", () => {
  it("sends the active content and the connection state and shows that it worked", async () => {
    connectionFacts.connected();
    h.seenDevices.mockResolvedValue([{ ids: null, way: "serial", verdict: "used" }]);
    await click();
    expect(h.copyReport).toHaveBeenCalledWith({
      mode: "clock",
      facts: expect.objectContaining({
        connection: expect.objectContaining({ state: "connected" }),
        seen: [{ ids: null, way: "serial", verdict: "used" }],
      }),
    });
    expect(h.reportStatus.dataset["state"]).toBe("copied");
    expect(h.reportStatus.hidden).toBe(false);
    expect(h.reportStatus.textContent).not.toBe("");
  });

  it("reports an unknown content without a mode", async () => {
    h.screenModeSelect.value = "something-else";
    connectionFacts.closed();
    await click();
    expect(h.copyReport).toHaveBeenCalledWith({
      mode: null,
      facts: expect.objectContaining({ connection: expect.objectContaining({ state: "idle" }) }),
    });
  });

  it("hides the note again after a few seconds", async () => {
    await click();
    await vi.advanceTimersByTimeAsync(REPORT_STATUS_MS - 1);
    expect(h.reportStatus.hidden).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.reportStatus.hidden).toBe(true);
    expect(h.reportStatus.textContent).toBe("");
  });

  it("restarts the time on a second click", async () => {
    await click();
    await vi.advanceTimersByTimeAsync(REPORT_STATUS_MS - 1);
    await click();
    await vi.advanceTimersByTimeAsync(REPORT_STATUS_MS - 1);
    expect(h.reportStatus.hidden).toBe(false);
  });

  it("logs a warning and shows a failure when the copy fails", async () => {
    h.copyReport.mockImplementation(() => Promise.reject(new Error("no clipboard")));
    await click();
    expect(h.reportStatus.dataset["state"]).toBe("failed");
    expect(h.reportStatus.hidden).toBe(false);
    expect(h.logger.warn).toHaveBeenCalledTimes(1);
  });

  it("copies the report although the devices cannot be listed", async () => {
    h.seenDevices.mockRejectedValue(new Error("no serial"));
    await click();
    expect(h.copyReport).toHaveBeenCalledTimes(1);
    expect(h.reportStatus.dataset["state"]).toBe("copied");
  });

  it("does nothing without the bridge", async () => {
    h.bridge.present = false;
    await click();
    expect(h.copyReport).not.toHaveBeenCalled();
    expect(h.reportStatus.hidden).toBe(true);
  });
});

describe("report button, outcome texts", () => {
  it("tells success and failure apart, each with a text", async () => {
    await click();
    const copied = h.reportStatus.textContent;
    h.copyReport.mockImplementation(() => Promise.reject(new Error("no clipboard")));
    await click();
    const failed = h.reportStatus.textContent;
    expect(copied).not.toBe("");
    expect(failed).not.toBe("");
    expect(failed).not.toBe(copied);
  });
});
