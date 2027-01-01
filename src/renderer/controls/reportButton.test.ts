import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  /** Minimal stand-in for a DOM control: an EventTarget with plain properties. */
  class FakeControl extends EventTarget {
    value = "";
    textContent = "";
    hidden = true;
    dataset: Record<string, string> = {};
    showPopover = vi.fn();
  }
  return {
    FakeControl,
    reportBtn: new FakeControl(),
    reportStatus: new FakeControl(),
    reportPanel: new FakeControl(),
    reportPaste: new FakeControl(),
    reportIssueBtn: new FakeControl(),
    openIssue: vi.fn((_context: unknown) => Promise.resolve()),
    screenModeSelect: new FakeControl(),
    copyReport: vi.fn((_context: unknown) => Promise.resolve()),
    bridge: { present: true },
    logger: { warn: vi.fn(), debug: vi.fn() },
    seenDevices: vi.fn(),
  };
});

vi.mock("../elements", () => ({
  get appInfo() {
    return h.bridge.present ? { copyReport: h.copyReport, openIssue: h.openIssue } : undefined;
  },
  logger: h.logger,
  reportBtn: h.reportBtn,
  reportStatus: h.reportStatus,
  reportPanel: h.reportPanel,
  reportPaste: h.reportPaste,
  reportIssueBtn: h.reportIssueBtn,
  screenModeSelect: h.screenModeSelect,
}));

vi.mock("../displayPorts", () => ({ seenDevices: h.seenDevices }));

import { t } from "../../shared/i18n/translate";
import { connectionFacts } from "../connectionFacts";
import { wireReportButton } from "./reportButton";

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
  h.reportStatus.textContent = "";
  h.reportStatus.dataset = {};
  h.reportPaste.hidden = false;
  h.openIssue.mockImplementation(() => Promise.resolve());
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
    expect(h.reportPanel.showPopover).toHaveBeenCalledTimes(1);
    expect(h.reportPaste.hidden).toBe(false);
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

  it("logs a warning and shows a failure when the copy fails", async () => {
    h.copyReport.mockImplementation(() => Promise.reject(new Error("no clipboard")));
    await click();
    expect(h.reportStatus.dataset["state"]).toBe("failed");
    expect(h.reportPanel.showPopover).toHaveBeenCalledTimes(1);
    expect(h.reportPaste.hidden).toBe(true);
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
    expect(h.reportPanel.showPopover).not.toHaveBeenCalled();
  });
});

describe("report button, issue button", () => {
  it("opens the issue form from what the report was made of, also after a failed copy", async () => {
    h.copyReport.mockImplementation(() => Promise.reject(new Error("no clipboard")));
    await click();
    h.reportIssueBtn.dispatchEvent(new Event("click"));
    await vi.advanceTimersByTimeAsync(0);
    expect(h.openIssue).toHaveBeenCalledWith(h.copyReport.mock.calls[0]?.[0]);
  });

  it("logs a warning when the page cannot be opened", async () => {
    await click();
    h.openIssue.mockImplementation(() => Promise.reject(new Error("no browser")));
    h.reportIssueBtn.dispatchEvent(new Event("click"));
    await vi.advanceTimersByTimeAsync(0);
    expect(h.logger.warn).toHaveBeenCalledTimes(1);
  });

  it("does nothing without the bridge", async () => {
    await click();
    h.bridge.present = false;
    h.reportIssueBtn.dispatchEvent(new Event("click"));
    expect(h.openIssue).not.toHaveBeenCalled();
  });
});

describe("report button, outcome texts", () => {
  it("tells success and failure apart, each with a text", async () => {
    await click();
    // Only a report that is in the clipboard can be pasted.
    expect(h.reportPaste.hidden).toBe(false);
    const copied = h.reportStatus.textContent;
    expect(copied).toBe(t("report.copied"));
    h.copyReport.mockImplementation(() => Promise.reject(new Error("no clipboard")));
    await click();
    expect(h.reportPaste.hidden).toBe(true);
    const failed = h.reportStatus.textContent;
    expect(copied).not.toBe("");
    expect(failed).not.toBe("");
    expect(failed).not.toBe(copied);
  });
});
