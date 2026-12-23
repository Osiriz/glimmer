import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { previewTime } = vi.hoisted(() => ({ previewTime: { textContent: "" } }));

vi.mock("./elements", () => ({
  previewTime,
  logger: { debug: vi.fn(), info: vi.fn(), notice: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("./gallery", () => ({
  advanceGallery: vi.fn(() => Promise.resolve()),
  drawGalleryImage: vi.fn(),
  prepareGallery: vi.fn(() => Promise.resolve()),
}));
vi.mock("./darkModeForm", () => ({ updateDarkPreview: vi.fn() }));
vi.mock("./scene", () => ({ drawClock: vi.fn(), ensureScene: vi.fn(), renderDiff: vi.fn() }));
vi.mock("./website", () => ({ captureWebsiteFrame: vi.fn(() => Promise.resolve()) }));

import { DARK_MODE_DEFAULT } from "../shared/display/darkMode";
import { connection, ConnectionMachine } from "./connectionMachine";
import { updateDarkPreview } from "./darkModeForm";
import { logger } from "./elements";
import { advanceGallery, drawGalleryImage, prepareGallery } from "./gallery";
import { startAnimation } from "./loop";
import { drawClock, ensureScene, renderDiff } from "./scene";
import { state } from "./state";
import { captureWebsiteFrame } from "./website";

/** Put the shared state into "a session is live, nothing else going on". */
function resetState(): void {
  Object.assign(connection, new ConnectionMachine());
  Object.assign(state, {
    screenMode: "test",
    websiteLoaded: false,
    websiteFrameDirty: false,
    darkMode: DARK_MODE_DEFAULT,
    darkShown: false,
    galleryFiles: [],
    galleryIndex: -1,
    galleryDurationMs: 30000,
    galleryLastSwitchAt: 0,
    lcd: null,
    pixelDiff: null,
    animEnabled: false,
    animLoopRunning: false,
  });
}

/** A live session: the loop may diff and send. */
function liveSession(): void {
  Object.assign(state, { lcd: {}, pixelDiff: {} });
}

/**
 * Start the loop, let it run for some ticks, then stop it.
 * @param ticks how many one-second ticks to let pass
 * @returns the promise of the loop, settled after it stopped
 */
async function runFor(ticks: number): Promise<void> {
  const loop = startAnimation();
  await vi.advanceTimersByTimeAsync(ticks * 1000);
  state.animEnabled = false;
  await vi.advanceTimersByTimeAsync(1000);
  await loop;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 0, 1, 12, 34, 56));
  vi.clearAllMocks();
  previewTime.textContent = "";
  resetState();
});

afterEach(() => {
  resetState();
  vi.useRealTimers();
});

describe("startAnimation", () => {
  it("does nothing when the loop already runs", async () => {
    state.animLoopRunning = true;
    await startAnimation();
    expect(state.animEnabled).toBe(false);
    expect(ensureScene).not.toHaveBeenCalled();
  });

  it("draws the test scene once at the start and then every second", async () => {
    await runFor(2);
    expect(ensureScene).toHaveBeenCalledTimes(1);
    expect(drawClock).toHaveBeenCalledTimes(3);
    expect(state.animLoopRunning).toBe(false);
  });

  it("stops without another tick when switched off during the wait", async () => {
    const loop = startAnimation();
    await vi.advanceTimersByTimeAsync(500);
    state.animEnabled = false;
    await vi.advanceTimersByTimeAsync(1000);
    await loop;
    expect(drawClock).toHaveBeenCalledTimes(1);
  });

  it("lets the preview follow the dark mode on every tick", async () => {
    await runFor(2);
    expect(updateDarkPreview).toHaveBeenCalledTimes(2);
  });

  it("shows the time of day in the preview and rewrites it only when it changed", async () => {
    await runFor(1);
    expect(previewTime.textContent).toMatch(/^\d\d:\d\d$/);
    previewTime.textContent = "12:34";
    await runFor(1);
    expect(previewTime.textContent).toBe("12:34");
  });

  it("captures a loaded website at the start and on every tick", async () => {
    Object.assign(state, { screenMode: "website", websiteLoaded: true });
    await runFor(2);
    expect(captureWebsiteFrame).toHaveBeenCalledTimes(3);
    expect(ensureScene).not.toHaveBeenCalled();
  });

  it("leaves a website that is not loaded yet alone", async () => {
    Object.assign(state, { screenMode: "website", websiteLoaded: false });
    await runFor(2);
    expect(captureWebsiteFrame).not.toHaveBeenCalled();
    expect(drawClock).not.toHaveBeenCalled();
  });

  it("captures a loaded template view at the start but waits for its painted events afterwards", async () => {
    Object.assign(state, { screenMode: "steam", websiteLoaded: true });
    await runFor(2);
    expect(captureWebsiteFrame).toHaveBeenCalledTimes(1);
    expect(drawClock).not.toHaveBeenCalled();
  });

  it("prepares and draws the gallery", async () => {
    state.screenMode = "gallery";
    await runFor(1);
    expect(prepareGallery).toHaveBeenCalledTimes(1);
    expect(drawGalleryImage).toHaveBeenCalledTimes(2);
  });

  it("advances the gallery when the interval elapsed", async () => {
    Object.assign(state, {
      screenMode: "gallery",
      galleryFiles: ["a", "b"],
      galleryIndex: 0,
      galleryDurationMs: 1000,
      galleryLastSwitchAt: performance.now(),
    });
    const start = performance.now();
    await runFor(1);
    expect(advanceGallery).toHaveBeenCalledTimes(1);
    expect(state.galleryLastSwitchAt).toBe(start + 1000);
  });

  it("keeps switching gallery images after the system clock was set back", async () => {
    // Bug this catches: the interval measured with Date.now(); a clock set back an hour kept
    // the same image up for an hour.
    Object.assign(state, {
      screenMode: "gallery",
      galleryFiles: ["a", "b"],
      galleryIndex: 0,
      galleryDurationMs: 1000,
      galleryLastSwitchAt: performance.now(),
    });
    vi.setSystemTime(Date.now() - 3_600_000);
    await runFor(1);
    expect(advanceGallery).toHaveBeenCalledTimes(1);
  });

  it("keeps the gallery image while the interval has not elapsed", async () => {
    Object.assign(state, {
      screenMode: "gallery",
      galleryFiles: ["a", "b"],
      galleryIndex: 0,
      galleryDurationMs: 60_000,
      galleryLastSwitchAt: performance.now(),
    });
    await runFor(1);
    expect(advanceGallery).not.toHaveBeenCalled();
  });

  it("goes on after a failed start", async () => {
    Object.assign(state, { screenMode: "website", websiteLoaded: true });
    vi.mocked(captureWebsiteFrame).mockRejectedValueOnce(new Error("capture failed"));
    await runFor(2);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(captureWebsiteFrame).toHaveBeenCalledTimes(3);
  });

  it("loses only the frame that failed, and logs the same error once", async () => {
    liveSession();
    for (let i = 0; i < 3; i++) {
      vi.mocked(renderDiff).mockImplementationOnce(() => {
        throw new Error("no memory for the frame");
      });
    }
    await runFor(4);
    expect(renderDiff).toHaveBeenCalledTimes(5);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining("no memory for the frame"));
  });
});

describe("the send tick", () => {
  it("diffs and sends once the session is live", async () => {
    liveSession();
    await runFor(1);
    expect(renderDiff).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["no LCD", { lcd: null }],
    ["no pixel diff", { pixelDiff: null }],
  ])("sends nothing with %s", async (_name, change) => {
    liveSession();
    Object.assign(state, change);
    await runFor(1);
    expect(renderDiff).not.toHaveBeenCalled();
  });

  it.each([
    ["a disconnect", () => connection.beginDisconnect()],
    ["a connect", () => connection.beginConnect()],
  ])("sends nothing while %s is running", async (_name, begin) => {
    liveSession();
    begin();
    await runFor(1);
    expect(renderDiff).not.toHaveBeenCalled();
  });

  it("skips an unchanged native view page", async () => {
    liveSession();
    Object.assign(state, { screenMode: "website", websiteLoaded: true, websiteFrameDirty: false });
    await runFor(1);
    expect(renderDiff).not.toHaveBeenCalled();
  });

  it("sends an unchanged native view page when the dark mode started or ended", async () => {
    liveSession();
    Object.assign(state, { screenMode: "website", websiteLoaded: true, websiteFrameDirty: false });
    // 12:34 local time: the mode is on all day, but the last frame went out in colour.
    state.darkMode = { enabled: true, from: 0, to: 0 };
    state.darkShown = false;
    await runFor(1);
    expect(renderDiff).toHaveBeenCalled();
    vi.clearAllMocks();
    // The last frame was darkened and the mode is off now.
    state.darkMode = DARK_MODE_DEFAULT;
    state.darkShown = true;
    await runFor(1);
    expect(renderDiff).toHaveBeenCalled();
  });

  it("keeps skipping an unchanged native view page while the dark mode stays as it was", async () => {
    liveSession();
    Object.assign(state, { screenMode: "website", websiteLoaded: true, websiteFrameDirty: false });
    state.darkMode = { enabled: true, from: 0, to: 0 };
    state.darkShown = true;
    await runFor(1);
    expect(renderDiff).not.toHaveBeenCalled();
  });

  it("sends a changed native view page once and clears the dirty flag", async () => {
    liveSession();
    Object.assign(state, { screenMode: "website", websiteLoaded: true, websiteFrameDirty: true });
    const loop = startAnimation();
    await vi.advanceTimersByTimeAsync(0);
    expect(renderDiff).toHaveBeenCalledTimes(1);
    expect(state.websiteFrameDirty).toBe(false);
    state.animEnabled = false;
    await vi.advanceTimersByTimeAsync(1000);
    await loop;
  });
});

describe("startAnimation, details", () => {
  it("writes the time of day only when it changed", async () => {
    let shown = "";
    let writes = 0;
    Object.defineProperty(previewTime, "textContent", {
      configurable: true,
      get: () => shown,
      set: (value: string) => {
        writes++;
        shown = value;
      },
    });
    try {
      await runFor(3);
    } finally {
      Object.defineProperty(previewTime, "textContent", {
        value: "",
        writable: true,
        configurable: true,
        enumerable: true,
      });
    }
    expect(shown).toBe("12:34");
    expect(writes).toBe(1);
  });

  it("reports the loop as running while it runs, so a second start is ignored", async () => {
    const loop = startAnimation();
    expect(state.animLoopRunning).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(state.animLoopRunning).toBe(true);
    await startAnimation();
    expect(ensureScene).toHaveBeenCalledTimes(1);
    state.animEnabled = false;
    await vi.advanceTimersByTimeAsync(1000);
    await loop;
  });

  it.each([
    { title: "a website that is not loaded", mode: "website" },
    { title: "a card that is not loaded", mode: "steam" },
  ])("does not prepare the gallery for $title", async ({ mode }) => {
    state.screenMode = mode as never;
    await runFor(1);
    expect(prepareGallery).not.toHaveBeenCalled();
    expect(drawGalleryImage).not.toHaveBeenCalled();
  });
});
