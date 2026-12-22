import { describe, expect, it, vi } from "vitest";
import type { WebsiteCaptureResult } from "../../../src/shared/ipc";
import { CaptureFeed } from "./captureFeed";

const changed = (value: number): WebsiteCaptureResult => ({
  changed: true,
  width: 1,
  height: 1,
  data: new Uint8Array([value, value, value, 255]),
});

describe("CaptureFeed", () => {
  it("hands on a changed picture, and nothing for an unchanged one or none", async () => {
    const results: (WebsiteCaptureResult | null)[] = [changed(1), { changed: false }, null];
    const submit = vi.fn();
    const log = { debug: vi.fn() };
    const feed = new CaptureFeed({ capture: async () => results.shift()!, submit, log });
    for (let i = 0; i < 3; i++) {
      feed.request();
      await feed.idle();
    }
    expect(submit).toHaveBeenCalledTimes(1);
    // "No picture" and "unchanged" are normal answers, not failures.
    expect(log.debug).not.toHaveBeenCalled();
    expect(submit.mock.calls[0]![0]).toMatchObject({ width: 1, height: 1 });
  });

  it("folds requests during a capture into one more capture", async () => {
    let release!: () => void;
    let calls = 0;
    const capture = vi.fn(async () => {
      calls++;
      if (calls === 1) await new Promise<void>((resolve) => (release = resolve));
      return changed(calls);
    });
    const submit = vi.fn();
    const feed = new CaptureFeed({ capture, submit, log: { debug: vi.fn() } });
    feed.request();
    feed.request();
    feed.request();
    release();
    await feed.idle();
    expect(capture).toHaveBeenCalledTimes(2);
    expect(submit).toHaveBeenCalledTimes(2);
  });

  it("logs a failed capture and keeps working", async () => {
    const log = { debug: vi.fn() };
    const capture = vi
      .fn<() => Promise<WebsiteCaptureResult | null>>()
      .mockRejectedValueOnce(new Error("Target closed"))
      .mockRejectedValueOnce("odd")
      .mockResolvedValue(changed(2));
    const submit = vi.fn();
    const feed = new CaptureFeed({ capture, submit, log });
    for (let i = 0; i < 3; i++) {
      feed.request();
      await feed.idle();
    }
    expect(log.debug).toHaveBeenCalledTimes(2);
    expect(log.debug).toHaveBeenNthCalledWith(1, "Capture failed (Target closed).");
    expect(log.debug).toHaveBeenNthCalledWith(2, "Capture failed (odd).");
    expect(submit).toHaveBeenCalledTimes(1);
  });
});
