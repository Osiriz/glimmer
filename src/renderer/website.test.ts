import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { capture, urlInput } = vi.hoisted(() => ({
  capture: vi.fn(),
  urlInput: {
    value: "",
    setCustomValidity: vi.fn(),
    reportValidity: vi.fn(),
    focus: vi.fn(),
  },
}));

vi.mock("./elements", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), notice: vi.fn(), warn: vi.fn(), error: vi.fn() },
  previewTitle: { textContent: "" },
  previewUrlLabel: { textContent: "" },
  websiteStatus: { textContent: "" },
  websiteCapture: { load: vi.fn(), clear: vi.fn(), setup: vi.fn() },
  websiteLoadBtn: { disabled: false },
  websiteSetupBtn: { disabled: false },
  websiteUrlInput: urlInput,
}));
vi.mock("./scene", async () => ({
  drawPreview: vi.fn(),
  frameSize: (await import("./sceneCore")).frameSize,
  prepareWebsiteScene: vi.fn(),
  resetPixelDiff: vi.fn(),
  sendChangedFrame: vi.fn(),
}));
vi.mock("./settings", () => ({ saveSettings: vi.fn() }));
vi.mock("./viewBridge", () => ({ viewBridgeFor: () => ({ capture }) }));

import {
  logger,
  previewTitle,
  previewUrlLabel,
  websiteCapture,
  websiteLoadBtn,
  websiteSetupBtn,
  websiteStatus,
} from "./elements";
import { drawPreview, prepareWebsiteScene, resetPixelDiff, sendChangedFrame } from "./scene";
import { saveSettings } from "./settings";
import { Orientation } from "../shared/display/panelDriver";
import { WEBSITE_RETRY_BASE_MS } from "../shared/content/websiteRetry";
import { t } from "../shared/i18n/translate";
import { sceneState } from "./sceneState";
import { websiteState } from "./websiteState";
import { state } from "./state";
import {
  CARD_SETTLE_MS,
  CARD_WAIT_MS,
  cancelWebsiteRetry,
  captureWebsiteFrame,
  cardPainted,
  endCardHold,
  holdDeviceFrames,
  holdForCard,
  loadWebsite,
  isWebsiteLoading,
  loadWebsiteUrl,
  parseWebsiteUrl,
  setupWebsite,
  VIEW_SETTLE_MS,
} from "./website";

interface FakeScratch {
  width: number;
  height: number;
  getContext: () => { putImageData: ReturnType<typeof vi.fn> };
  context: { putImageData: ReturnType<typeof vi.fn> };
}

const documentStub = { createElement: vi.fn() };
const imageData: Array<{ data: Uint8ClampedArray; width: number; height: number }> = [];
const sceneContext = { clearRect: vi.fn(), drawImage: vi.fn() };

/** Records the bitmap handed to putImageData. */
class FakeImageData {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;

  /**
   * @param data the RGBA bytes
   * @param width the bitmap width
   * @param height the bitmap height
   */
  constructor(data: Uint8ClampedArray, width: number, height: number) {
    this.data = data;
    this.width = width;
    this.height = height;
    imageData.push({ data, width, height });
  }
}

/**
 * A scratch canvas with a recording context.
 * @returns the fake canvas
 */
function fakeScratch(): FakeScratch {
  const context = { putImageData: vi.fn() };
  return { width: 0, height: 0, getContext: () => context, context };
}

/**
 * A changed capture whose aspect ratio matches the portrait frame (2×3 = 320×480).
 * @param bgra the first pixel's bytes (B, G, R, A)
 * @returns the main process' reply
 */
function frame(bgra: number[] = [1, 2, 3, 255]) {
  const data = new Uint8Array(2 * 3 * 4);
  data.set(bgra);
  return { changed: true, width: 2, height: 3, data };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 0, 1));
  vi.clearAllMocks();
  imageData.length = 0;
  documentStub.createElement.mockImplementation(fakeScratch);
  vi.stubGlobal("document", documentStub);
  vi.stubGlobal("ImageData", FakeImageData);
  capture.mockResolvedValue(frame());
  websiteLoadBtn.disabled = false;
  websiteSetupBtn.disabled = false;
  urlInput.value = "";
  websiteState.setupOpen = false;
  websiteState.scroll = null;
  Object.assign(state, {
    screenMode: "website",
    activeView: "website",
    lcd: null,
  });
  Object.assign(websiteState, {
    url: "",
    captureInProgress: false,
    captureQueued: false,
    captureErrorLogged: false,
    sizeMismatchLogged: false,
    scratchCanvas: null,
  });
  Object.assign(sceneState, {
    frameDirty: false,
    viewFrameDrawn: false,
    holdUntil: 0,
    canvas: { fake: "scene" },
    context: sceneContext,
  });
});

afterEach(() => {
  cancelWebsiteRetry();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// First, before any test loaded a page.
it("has no load running at the start", () => {
  expect(isWebsiteLoading()).toBe(false);
});

describe("captureWebsiteFrame", () => {
  it.each([
    ["not in a view mode", state, { screenMode: "test" }],
    ["the page is not loaded", state, { activeView: null }],
    ["there is no scene canvas", sceneState, { canvas: null }],
    ["there is no scene context", sceneState, { context: null }],
    ["a capture is already running", websiteState, { captureInProgress: true }],
  ])("does nothing when %s", async (_name, part, change) => {
    Object.assign(part, change);
    expect(await captureWebsiteFrame()).toBe(false);
    expect(capture).not.toHaveBeenCalled();
  });

  it("repeats the capture once when one was asked for while another was running", async () => {
    capture.mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve(null), 1000)));
    const first = captureWebsiteFrame();
    // The card reports "painted" twice while the first capture still waits for the view.
    expect(await captureWebsiteFrame()).toBe(false);
    expect(await captureWebsiteFrame()).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    await first;
    expect(capture).toHaveBeenCalledTimes(2);
    expect(sceneState.viewFrameDrawn).toBe(true);
    expect(websiteState.captureQueued).toBe(false);
  });

  it("draws a changed frame into the scene with R and B swapped", async () => {
    capture.mockResolvedValue(frame([10, 20, 30, 255]));
    expect(await captureWebsiteFrame()).toBe(true);
    expect([...(imageData[0]?.data.slice(0, 4) ?? [])]).toEqual([30, 20, 10, 255]);
    expect(sceneContext.clearRect).toHaveBeenCalledWith(0, 0, 320, 480);
    expect(sceneContext.drawImage).toHaveBeenCalledWith(
      websiteState.scratchCanvas,
      0,
      0,
      2,
      3,
      0,
      0,
      320,
      480,
    );
    expect(drawPreview).toHaveBeenCalledTimes(1);
    expect(sceneState).toMatchObject({
      frameDirty: true,
      viewFrameDrawn: true,
    });
    expect(websiteState).toMatchObject({
      captureInProgress: false,
    });
  });

  it("reuses the scratch canvas", async () => {
    await captureWebsiteFrame();
    await captureWebsiteFrame();
    expect(documentStub.createElement).toHaveBeenCalledTimes(1);
  });

  it("changes nothing for an unchanged frame", async () => {
    capture.mockResolvedValue({ changed: false });
    expect(await captureWebsiteFrame()).toBe(false);
    expect(sceneState.frameDirty).toBe(false);
  });

  it("changes nothing when there is no frame yet", async () => {
    capture.mockResolvedValue(null);
    expect(await captureWebsiteFrame()).toBe(false);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("drops a frame of a mode or scene that was left meanwhile", async () => {
    capture.mockImplementation(() => {
      state.screenMode = "openrouter";
      return Promise.resolve(frame());
    });
    expect(await captureWebsiteFrame()).toBe(false);
    capture.mockImplementation(() => {
      state.screenMode = "website";
      sceneState.context = { other: true } as never;
      return Promise.resolve(frame());
    });
    expect(await captureWebsiteFrame()).toBe(false);
    expect(sceneContext.drawImage).not.toHaveBeenCalled();
  });

  it("rejects an invalid reply and logs it only once", async () => {
    capture.mockResolvedValue({ nonsense: true });
    expect(await captureWebsiteFrame()).toBe(false);
    expect(await captureWebsiteFrame()).toBe(false);
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it("rejects a bitmap whose size does not match its bytes, logging once", async () => {
    capture.mockResolvedValue({ changed: true, width: 4, height: 4, data: new Uint8Array(8) });
    expect(await captureWebsiteFrame()).toBe(false);
    expect(await captureWebsiteFrame()).toBe(false);
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it("logs a failing capture once and releases the lock", async () => {
    capture.mockRejectedValue(new Error("no view"));
    expect(await captureWebsiteFrame()).toBe(false);
    expect(await captureWebsiteFrame()).toBe(false);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(websiteState.captureInProgress).toBe(false);
  });

  it("logs again after a successful frame", async () => {
    capture.mockRejectedValueOnce(new Error("first"));
    await captureWebsiteFrame();
    await captureWebsiteFrame();
    capture.mockRejectedValueOnce(new Error("second"));
    await captureWebsiteFrame();
    expect(logger.error).toHaveBeenCalledTimes(2);
  });

  it("warns once when the capture has another aspect ratio than the frame", async () => {
    capture.mockResolvedValue({ changed: true, width: 2, height: 2, data: new Uint8Array(16) });
    await captureWebsiteFrame();
    await captureWebsiteFrame();
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("stays quiet when the aspect ratio matches", async () => {
    await captureWebsiteFrame();
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("resizes the scratch canvas only when the capture size changed", async () => {
    await captureWebsiteFrame();
    const scratch = websiteState.scratchCanvas as unknown as FakeScratch;
    expect([scratch.width, scratch.height]).toEqual([2, 3]);
    capture.mockResolvedValue({ changed: true, width: 4, height: 6, data: new Uint8Array(96) });
    await captureWebsiteFrame();
    expect([scratch.width, scratch.height]).toEqual([4, 6]);
  });
});

describe("holdDeviceFrames", () => {
  it("captures and sends a fresh frame when the settle time is over", async () => {
    holdDeviceFrames();
    await vi.advanceTimersByTimeAsync(VIEW_SETTLE_MS - 1);
    expect(capture).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(capture).toHaveBeenCalledTimes(1);
    expect(sendChangedFrame).toHaveBeenCalledTimes(1);
    expect(logger.debug).not.toHaveBeenCalled();
  });

  it("says in the debug log that the scene is still the black placeholder", async () => {
    capture.mockResolvedValue(null);
    holdDeviceFrames();
    await vi.advanceTimersByTimeAsync(VIEW_SETTLE_MS);
    expect(sceneState.viewFrameDrawn).toBe(false);
    expect(logger.debug).toHaveBeenCalledTimes(1);
  });

  it("extends a running hold when called again", async () => {
    holdDeviceFrames();
    await vi.advanceTimersByTimeAsync(900);
    holdDeviceFrames();
    await vi.advanceTimersByTimeAsync(VIEW_SETTLE_MS - 1);
    expect(capture).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(capture).toHaveBeenCalledTimes(1);
  });

  it("keeps holding when the deadline was moved while the timer ran", async () => {
    holdDeviceFrames(500);
    sceneState.holdUntil += 700;
    await vi.advanceTimersByTimeAsync(500);
    expect(capture).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(700);
    expect(capture).toHaveBeenCalledTimes(1);
  });

  it("ends the hold on time when the system clock is set back meanwhile", async () => {
    // Bug this catches: the hold measured with Date.now(); a clock set back an hour sent no
    // frame to the panel for an hour.
    holdDeviceFrames();
    vi.setSystemTime(Date.now() - 3_600_000);
    await vi.advanceTimersByTimeAsync(VIEW_SETTLE_MS);
    expect(capture).toHaveBeenCalledTimes(1);
  });

  it("never shortens a longer hold", async () => {
    holdDeviceFrames(5000);
    holdDeviceFrames(100);
    await vi.advanceTimersByTimeAsync(4999);
    expect(capture).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(capture).toHaveBeenCalledTimes(1);
  });
});

describe("sending a captured frame", () => {
  it("happens right after the capture, without waiting for the render loop", async () => {
    vi.mocked(sendChangedFrame).mockImplementationOnce(() => {
      expect(sceneState.frameDirty).toBe(true);
      expect(websiteState.captureInProgress).toBe(false);
    });
    await captureWebsiteFrame();
    expect(sendChangedFrame).toHaveBeenCalledTimes(1);
  });

  it("leaves a frame that fails to the render loop", async () => {
    vi.mocked(sendChangedFrame).mockImplementationOnce(() => {
      throw new Error("no memory for the frame");
    });
    await expect(captureWebsiteFrame()).resolves.toBe(true);
    expect(sceneState.frameDirty).toBe(true);
  });
});

describe("holdForCard", () => {
  beforeEach(() => {
    Object.assign(state, { screenMode: "steam", activeView: "steam" });
  });

  afterEach(() => {
    endCardHold();
  });

  it("ends a moment after the first card is painted, with a new capture", async () => {
    // Bug this catches: "painted" came just before the picture, and an empty card went out as a full frame.
    holdForCard();
    await vi.advanceTimersByTimeAsync(VIEW_SETTLE_MS * 2);
    expect(capture).not.toHaveBeenCalled();
    await cardPainted();
    expect(sceneState.holdUntil).toBe(performance.now() + CARD_SETTLE_MS);
    await vi.advanceTimersByTimeAsync(CARD_SETTLE_MS - 1);
    expect(capture).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(capture).toHaveBeenCalledTimes(2);
  });

  it("checks the first picture once more, and only once", async () => {
    // Bug this catches: an unfinished card of a source that polls every 30 minutes stayed on the display.
    holdForCard();
    await cardPainted();
    await vi.advanceTimersByTimeAsync(CARD_SETTLE_MS + VIEW_SETTLE_MS - 1);
    expect(capture).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(capture).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(CARD_WAIT_MS * 2);
    expect(capture).toHaveBeenCalledTimes(3);
  });

  it("does not hold back the cards after the first one", async () => {
    holdForCard();
    await cardPainted();
    await vi.advanceTimersByTimeAsync(CARD_SETTLE_MS);
    const until = sceneState.holdUntil;
    await cardPainted();
    expect(sceneState.holdUntil).toBe(until);
  });

  it("drops the check when another mode takes over", async () => {
    holdForCard();
    await cardPainted();
    await vi.advanceTimersByTimeAsync(CARD_SETTLE_MS);
    capture.mockClear();
    endCardHold();
    await vi.advanceTimersByTimeAsync(CARD_WAIT_MS);
    expect(capture).not.toHaveBeenCalled();
  });

  it("ends without a painted card after the longest wait", async () => {
    holdForCard();
    await vi.advanceTimersByTimeAsync(CARD_WAIT_MS - 1);
    expect(capture).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(capture).toHaveBeenCalledTimes(1);
  });

  it("does not let a capture without a painted card end it", async () => {
    holdForCard();
    const until = sceneState.holdUntil;
    await captureWebsiteFrame();
    expect(sceneState.holdUntil).toBe(until);
  });

  it("leaves the hold of the hardware test alone", async () => {
    holdForCard();
    sceneState.holdUntil = Number.POSITIVE_INFINITY;
    await cardPainted();
    expect(sceneState.holdUntil).toBe(Number.POSITIVE_INFINITY);
  });

  it("neither ends a hold of somebody else nor captures for it", async () => {
    holdForCard();
    const until = performance.now() + 60_000;
    sceneState.holdUntil = until;
    await cardPainted();
    await vi.advanceTimersByTimeAsync(CARD_SETTLE_MS + VIEW_SETTLE_MS);
    expect(capture).toHaveBeenCalledTimes(1);
    endCardHold();
    expect(sceneState.holdUntil).toBe(until);
  });

  it("drops the check of the card before when it waits for the next one", async () => {
    holdForCard();
    await cardPainted();
    holdForCard();
    capture.mockClear();
    await vi.advanceTimersByTimeAsync(CARD_SETTLE_MS + VIEW_SETTLE_MS);
    expect(capture).not.toHaveBeenCalled();
  });

  it("is dropped when another mode takes over", async () => {
    holdForCard();
    endCardHold();
    expect(sceneState.holdUntil).toBe(0);
    await vi.advanceTimersByTimeAsync(CARD_WAIT_MS);
    expect(capture).not.toHaveBeenCalled();
  });

  it("does not count a card painted before the wait began", async () => {
    await cardPainted();
    holdForCard();
    const until = sceneState.holdUntil;
    await captureWebsiteFrame();
    expect(sceneState.holdUntil).toBe(until);
  });
});

describe("parseWebsiteUrl", () => {
  it("accepts http and https and clears an earlier complaint", () => {
    urlInput.value = " https://example.com/page ";
    expect(parseWebsiteUrl()?.href).toBe("https://example.com/page");
    expect(urlInput.setCustomValidity).toHaveBeenCalledTimes(1);
    expect(urlInput.setCustomValidity).toHaveBeenCalledWith("");
  });

  it("refuses other schemes with a message", () => {
    urlInput.value = "ftp://example.com";
    expect(parseWebsiteUrl()).toBeNull();
    expect(urlInput.setCustomValidity).toHaveBeenLastCalledWith(expect.stringMatching(/\S/));
  });

  it("refuses text that is no URL with a message", () => {
    urlInput.value = "example";
    expect(parseWebsiteUrl()).toBeNull();
    expect(urlInput.setCustomValidity).toHaveBeenLastCalledWith(expect.stringMatching(/\S/));
  });
});

describe("loadWebsite", () => {
  it("keeps the focus on an invalid address", async () => {
    urlInput.value = "nope";
    const event = { preventDefault: vi.fn() };
    await loadWebsite(event as unknown as SubmitEvent);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(urlInput.reportValidity).toHaveBeenCalledTimes(1);
    expect(urlInput.focus).toHaveBeenCalledTimes(1);
    expect(websiteCapture.load).not.toHaveBeenCalled();
  });

  it("loads a valid address", async () => {
    urlInput.value = "https://example.com/";
    const loading = loadWebsite({ preventDefault: vi.fn() } as unknown as SubmitEvent);
    await vi.advanceTimersByTimeAsync(2000);
    await loading;
    expect(websiteCapture.load).toHaveBeenCalledWith("https://example.com/", 0, 0);
  });
});

describe("loadWebsiteUrl", () => {
  const url = new URL("https://example.com/page");

  /**
   * Run the whole load, including the fixed wait for the page.
   */
  async function load(): Promise<void> {
    const loading = loadWebsiteUrl(url);
    await vi.advanceTimersByTimeAsync(2000);
    await loading;
  }

  it("shows the page, captures it and remembers the address", async () => {
    state.lcd = {} as never;
    await load();
    expect(state).toMatchObject({ screenMode: "website", activeView: "website" });
    expect(websiteState.url).toBe(url.href);
    expect(prepareWebsiteScene).toHaveBeenCalledTimes(1);
    expect(resetPixelDiff).toHaveBeenCalledTimes(1);
    expect(websiteCapture.load).toHaveBeenCalledWith(url.href, 0, 0);
    // Two captures, each sends what it changed: the one that ends the settle hold, and the one of the load itself.
    expect(sendChangedFrame).toHaveBeenCalledTimes(2);
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(previewUrlLabel.textContent).toBe("example.com");
    expect(logger.info).toHaveBeenCalledTimes(1);
    expect(websiteLoadBtn.disabled).toBe(false);
  });

  it("saves the address when nothing could be captured", async () => {
    capture.mockResolvedValue(null);
    await load();
    expect(sceneState.frameDirty).toBe(false);
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });

  it("disables both buttons while loading: neither a second load nor a setup may run meanwhile", async () => {
    const loading = loadWebsiteUrl(url);
    expect(websiteLoadBtn.disabled).toBe(true);
    expect(websiteSetupBtn.disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(2000);
    await loading;
    expect(websiteLoadBtn.disabled).toBe(false);
    expect(websiteSetupBtn.disabled).toBe(false);
  });

  it("leaves another mode alone when it was selected during the load", async () => {
    vi.mocked(websiteCapture.load).mockImplementationOnce(() => {
      state.screenMode = "openrouter";
      return Promise.resolve("");
    });
    await load();
    expect(state.activeView).toBeNull();
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("stops before saving when another mode was selected during the wait", async () => {
    const loading = loadWebsiteUrl(url);
    await vi.advanceTimersByTimeAsync(100);
    state.screenMode = "openrouter";
    await vi.advanceTimersByTimeAsync(2000);
    await loading;
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("clears the view and reports a page that fails to load", async () => {
    vi.mocked(websiteCapture.load).mockRejectedValueOnce(new Error("offline"));
    await load();
    expect(state.activeView).toBeNull();
    expect(websiteCapture.clear).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(websiteStatus.textContent).not.toBe("");
    expect(websiteLoadBtn.disabled).toBe(false);
  });

  it("does not touch another mode's view when the failure comes after a switch", async () => {
    vi.mocked(websiteCapture.load).mockImplementationOnce(() => {
      state.screenMode = "openrouter";
      return Promise.reject(new Error("aborted"));
    });
    await load();
    expect(websiteCapture.clear).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });
});

/**
 * A scratch canvas that counts how often its size is assigned and records how its context was requested.
 * @returns the fake canvas
 */
function countingScratch() {
  const context = { putImageData: vi.fn() };
  const assigned: string[] = [];
  let width = 0;
  let height = 0;
  return {
    assigned,
    context,
    getContext: vi.fn(() => context),
    get width() {
      return width;
    },
    set width(value: number) {
      assigned.push("width");
      width = value;
    },
    get height() {
      return height;
    },
    set height(value: number) {
      assigned.push("height");
      height = value;
    },
  };
}

describe("captureWebsiteFrame details", () => {
  it("drops a frame when only the scene changed during the capture", async () => {
    capture.mockImplementation(() => {
      sceneState.context = { other: true } as never;
      return Promise.resolve(frame());
    });
    expect(await captureWebsiteFrame()).toBe(false);
    expect(sceneContext.drawImage).not.toHaveBeenCalled();
    expect(sceneState.viewFrameDrawn).toBe(false);
  });

  it("reports an invalid reply as such and not as a crash", async () => {
    capture.mockResolvedValue({ nonsense: true });
    await captureWebsiteFrame();
    expect(logger.error).toHaveBeenCalledTimes(1);
    const message = String(vi.mocked(logger.error).mock.calls[0]?.[0]);
    expect(message).toContain("changed");
    expect(message).not.toMatch(/TypeError|Cannot read/);
  });

  it("treats an unchanged frame as nothing to do without an error", async () => {
    capture.mockResolvedValue({ changed: false });
    await captureWebsiteFrame();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("names the bitmap size in the log of a bitmap that does not fit its bytes", async () => {
    capture.mockResolvedValue({ changed: true, width: 4, height: 4, data: new Uint8Array(8) });
    await captureWebsiteFrame();
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining("4×4"));
  });

  it("names both sizes in the aspect ratio warning", async () => {
    capture.mockResolvedValue({ changed: true, width: 2, height: 2, data: new Uint8Array(16) });
    await captureWebsiteFrame();
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining("2×2"));
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining("320×480"));
  });

  it("includes the reason in the log of a failing capture", async () => {
    capture.mockRejectedValue(new Error("view gone"));
    await captureWebsiteFrame();
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining("view gone"));
  });

  it("explains in the debug log why no frame follows the settle time", async () => {
    capture.mockResolvedValue(null);
    holdDeviceFrames();
    await vi.advanceTimersByTimeAsync(VIEW_SETTLE_MS);
    expect(logger.debug).toHaveBeenCalledWith(expect.stringMatching(/\S/));
  });

  it("reuses the same RGBA buffer while the capture keeps its size", async () => {
    await captureWebsiteFrame();
    await captureWebsiteFrame();
    expect(imageData.length).toBe(2);
    expect(imageData[1]?.data).toBe(imageData[0]?.data);
  });

  it("allocates a new RGBA buffer when the capture size changes", async () => {
    await captureWebsiteFrame();
    capture.mockResolvedValue({ changed: true, width: 4, height: 6, data: new Uint8Array(96) });
    await captureWebsiteFrame();
    expect(imageData[1]?.data).not.toBe(imageData[0]?.data);
    expect(imageData[1]?.data.length).toBe(96);
  });

  it("creates a canvas element for the scratch surface and asks for a 2D context that is not read back", async () => {
    const scratch = countingScratch();
    documentStub.createElement.mockImplementation(() => scratch);
    await captureWebsiteFrame();
    expect(documentStub.createElement).toHaveBeenCalledWith("canvas");
    expect(scratch.getContext).toHaveBeenCalledWith("2d", { willReadFrequently: false });
    expect(scratch.context.putImageData).toHaveBeenCalledTimes(1);
  });

  it("assigns the scratch size only for the sides that changed", async () => {
    const scratch = countingScratch();
    documentStub.createElement.mockImplementation(() => scratch);
    await captureWebsiteFrame();
    expect(scratch.assigned).toEqual(["width", "height"]);
    scratch.assigned.length = 0;
    await captureWebsiteFrame();
    expect(scratch.assigned).toEqual([]);
    capture.mockResolvedValue({ changed: true, width: 2, height: 6, data: new Uint8Array(48) });
    await captureWebsiteFrame();
    expect(scratch.assigned).toEqual(["height"]);
    scratch.assigned.length = 0;
    capture.mockResolvedValue({ changed: true, width: 4, height: 6, data: new Uint8Array(96) });
    await captureWebsiteFrame();
    expect(scratch.assigned).toEqual(["width"]);
  });

  it("fits the capture to the landscape frame", async () => {
    state.currentOrientation = Orientation.LANDSCAPE;
    try {
      capture.mockResolvedValue({ changed: true, width: 3, height: 2, data: new Uint8Array(24) });
      await captureWebsiteFrame();
      expect(sceneContext.clearRect).toHaveBeenCalledWith(0, 0, 480, 320);
      expect(logger.warn).not.toHaveBeenCalled();
    } finally {
      state.currentOrientation = Orientation.PORTRAIT;
    }
  });
});

describe("holdDeviceFrames details", () => {
  it("arms its timer with the remaining hold time", () => {
    const spy = vi.spyOn(globalThis, "setTimeout");
    try {
      holdDeviceFrames();
      expect(spy).toHaveBeenCalledWith(expect.any(Function), VIEW_SETTLE_MS);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("parseWebsiteUrl details", () => {
  it("accepts plain http addresses", () => {
    urlInput.value = "http://example.com/";
    expect(parseWebsiteUrl()?.href).toBe("http://example.com/");
    expect(urlInput.setCustomValidity).toHaveBeenCalledTimes(1);
  });
});

describe("loadWebsiteUrl details", () => {
  const url = new URL("https://example.com/page");

  it("holds the device frames from the start of the load and again once the page is loaded", async () => {
    const start = performance.now();
    vi.mocked(websiteCapture.load).mockImplementationOnce(
      () => new Promise((resolve) => setTimeout(() => resolve(""), 500)),
    );
    const loading = loadWebsiteUrl(url);
    expect(sceneState.holdUntil).toBe(start + VIEW_SETTLE_MS);
    await vi.advanceTimersByTimeAsync(500);
    expect(sceneState.holdUntil).toBe(start + 500 + VIEW_SETTLE_MS);
    await vi.advanceTimersByTimeAsync(2000);
    await loading;
  });

  it("titles the preview and logs only the host of the loaded address", async () => {
    previewTitle.textContent = "";
    const loading = loadWebsiteUrl(url);
    await vi.advanceTimersByTimeAsync(2000);
    await loading;
    expect(previewTitle.textContent).not.toBe("");
    expect(logger.info).toHaveBeenCalledWith(expect.stringContaining(url.host));
    expect(logger.info).not.toHaveBeenCalledWith(expect.stringContaining(url.pathname));
  });

  it("includes the reason in the log of a page that fails to load", async () => {
    vi.mocked(websiteCapture.load).mockRejectedValueOnce(new Error("no network"));
    const loading = loadWebsiteUrl(new URL("https://example.net/"));
    await vi.advanceTimersByTimeAsync(2000);
    await loading;
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining("no network"));
  });
});

describe("a page that cannot be loaded", () => {
  const load = vi.mocked(websiteCapture.load);

  /** Submit the form with an address that fails, and wait for the failure. */
  async function failingLoad(): Promise<void> {
    urlInput.value = "https://example.com/";
    load.mockRejectedValue(new Error("offline"));
    await loadWebsite({ preventDefault: vi.fn() } as unknown as SubmitEvent);
  }

  afterEach(() => {
    load.mockReset();
  });

  it("is tried again with a growing wait, logged once, and once more when it loads", async () => {
    await failingLoad();
    await vi.advanceTimersByTimeAsync(WEBSITE_RETRY_BASE_MS - 1);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(load).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(WEBSITE_RETRY_BASE_MS * 2 - 1);
    expect(load).toHaveBeenCalledTimes(2);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.notice).not.toHaveBeenCalled();
    load.mockResolvedValue("");
    await vi.advanceTimersByTimeAsync(5000);
    expect(load).toHaveBeenCalledTimes(3);
    expect(state.activeView).toBe("website");
    expect(websiteStatus.textContent).toBe("");
    expect(logger.notice).toHaveBeenCalledTimes(1);
    // The tries came after 15 s and 30 s more.
    expect(vi.mocked(logger.notice).mock.calls[0]![0]).toMatch(/\b2\b.*\b45 s/);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("is left alone after a switch to another mode", async () => {
    await failingLoad();
    cancelWebsiteRetry();
    expect(websiteStatus.textContent).toBe("");
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("is logged once when the rotation comes back to it", async () => {
    await failingLoad();
    cancelWebsiteRetry();
    await loadWebsiteUrl(new URL("https://example.com/"));
    expect(load).toHaveBeenCalledTimes(2);
    expect(websiteStatus.textContent).not.toBe("");
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it("waits while the user types another address", async () => {
    await failingLoad();
    urlInput.value = "https://example.o";
    await vi.advanceTimersByTimeAsync(WEBSITE_RETRY_BASE_MS * 3);
    expect(load).toHaveBeenCalledTimes(1);
    urlInput.value = "https://example.com/";
    await vi.advanceTimersByTimeAsync(WEBSITE_RETRY_BASE_MS);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("replaces the waiting try by a new load", async () => {
    await failingLoad();
    load.mockResolvedValue("");
    void loadWebsiteUrl(new URL("https://example.org/"));
    await vi.advanceTimersByTimeAsync(WEBSITE_RETRY_BASE_MS * 2);
    expect(load.mock.calls.map(([address]) => address)).toEqual([
      "https://example.com/",
      "https://example.org/",
    ]);
  });

  it("is not tried again while a new load takes its time, nor in another mode", async () => {
    await failingLoad();
    load.mockImplementation(() => new Promise(() => undefined));
    void loadWebsiteUrl(new URL("https://example.org/"));
    await vi.advanceTimersByTimeAsync(WEBSITE_RETRY_BASE_MS * 2);
    expect(load).toHaveBeenCalledTimes(2);

    await failingLoad();
    state.screenMode = "clock";
    await vi.advanceTimersByTimeAsync(WEBSITE_RETRY_BASE_MS * 2);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("is not reported as loaded when a newer load began before its first picture", async () => {
    load.mockResolvedValueOnce("").mockImplementation(() => new Promise(() => undefined));
    const older = loadWebsiteUrl(new URL("https://example.com/"));
    await vi.advanceTimersByTimeAsync(500);
    void loadWebsiteUrl(new URL("https://example.org/"));
    await vi.advanceTimersByTimeAsync(5000);
    await older;
    expect(logger.info).not.toHaveBeenCalled();
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("does not take an older load for the newer one that is still running", async () => {
    const finish: Array<(value: string) => void> = [];
    load.mockImplementation(() => new Promise((resolve) => finish.push(resolve)));
    const older = loadWebsiteUrl(new URL("https://example.com/"));
    const newer = loadWebsiteUrl(new URL("https://example.org/"));
    finish[0]!("");
    await older;
    expect(state.activeView).toBeNull();
    finish[1]!("");
    await vi.advanceTimersByTimeAsync(5000);
    await newer;
    expect(state.activeView).toBe("website");
  });

  it("is not tried again while its setup window is open", async () => {
    await failingLoad();
    vi.mocked(websiteCapture.setup).mockImplementationOnce(() => new Promise(() => undefined));
    void setupWebsite();
    await vi.advanceTimersByTimeAsync(WEBSITE_RETRY_BASE_MS * 2);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("does not take the page away from a newer load that is still running", async () => {
    const fail: Array<(error: Error) => void> = [];
    load.mockImplementationOnce(() => new Promise((_resolve, reject) => fail.push(reject)));
    const older = loadWebsiteUrl(new URL("https://example.com/"));
    load.mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve(""), 1000)));
    const newer = loadWebsiteUrl(new URL("https://example.com/"));
    fail[0]!(new Error("aborted"));
    await older;
    expect(websiteCapture.clear).not.toHaveBeenCalled();
    expect(websiteLoadBtn.disabled).toBe(true);
    expect(isWebsiteLoading()).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    await newer;
    expect(isWebsiteLoading()).toBe(false);
    expect(state.activeView).toBe("website");
    expect(websiteLoadBtn.disabled).toBe(false);
  });
});

describe("setupWebsite", () => {
  it("does nothing but complain about an invalid address", async () => {
    urlInput.value = "not a url";
    await setupWebsite();
    expect(urlInput.reportValidity).toHaveBeenCalledTimes(1);
    expect(urlInput.focus).toHaveBeenCalledTimes(1);
    expect(websiteCapture.setup).not.toHaveBeenCalled();
  });

  it("opens the setup window with both buttons disabled, then loads the page for the display", async () => {
    urlInput.value = "https://example.com/news";
    const states: boolean[] = [];
    vi.mocked(websiteCapture.setup).mockImplementation(() => {
      states.push(websiteSetupBtn.disabled, websiteLoadBtn.disabled, websiteState.setupOpen);
      return Promise.resolve();
    });
    const pending = setupWebsite();
    await vi.advanceTimersByTimeAsync(2000);
    await pending;
    expect(websiteCapture.setup).toHaveBeenCalledWith("https://example.com/news", 0, 0);
    expect(states).toEqual([true, true, true]);
    expect(websiteState.setupOpen).toBe(false);
    expect(websiteSetupBtn.disabled).toBe(false);
    expect(websiteLoadBtn.disabled).toBe(false);
    expect(websiteCapture.load).toHaveBeenCalledWith("https://example.com/news", 0, 0);
  });

  it("keeps the position the page was left at in the setup window and shows the page there", async () => {
    urlInput.value = "https://example.com/news";
    vi.mocked(websiteCapture.setup).mockResolvedValue({ x: 0, y: 640 });
    const pending = setupWebsite();
    await vi.advanceTimersByTimeAsync(2000);
    await pending;
    expect(websiteState.scroll).toEqual({ url: "https://example.com/news", x: 0, y: 640 });
    expect(websiteCapture.load).toHaveBeenCalledWith("https://example.com/news", 0, 640);
    // Once for the position, once more after the page was loaded.
    expect(saveSettings).toHaveBeenCalledTimes(2);
  });

  it("saves the position at once, also when the page is not loaded afterwards", async () => {
    urlInput.value = "https://example.com/news";
    vi.mocked(websiteCapture.setup).mockImplementation(() => {
      state.screenMode = "clock";
      return Promise.resolve({ x: 0, y: 640 });
    });
    await setupWebsite();
    expect(websiteState.scroll).toEqual({ url: "https://example.com/news", x: 0, y: 640 });
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(websiteCapture.load).not.toHaveBeenCalled();
  });

  it("opens the setup window where the display shows the page", async () => {
    urlInput.value = "https://example.com/news";
    websiteState.scroll = { url: "https://example.com/news", x: 0, y: 200 };
    vi.mocked(websiteCapture.setup).mockResolvedValue(null);
    const pending = setupWebsite();
    await vi.advanceTimersByTimeAsync(2000);
    await pending;
    expect(websiteCapture.setup).toHaveBeenCalledWith("https://example.com/news", 0, 200);
    // Unknown position (closed by the app or no answer): the one there was stays.
    expect(websiteState.scroll).toEqual({ url: "https://example.com/news", x: 0, y: 200 });
    expect(websiteCapture.load).toHaveBeenCalledWith("https://example.com/news", 0, 200);
    // Saved only by the load, not for the unknown position.
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });

  it("starts another address at the top and ignores an answer of the wrong shape", async () => {
    urlInput.value = "https://example.org/";
    websiteState.scroll = { url: "https://example.com/news", x: 0, y: 200 };
    vi.mocked(websiteCapture.setup).mockResolvedValue({ x: -1, y: "far" });
    const pending = setupWebsite();
    await vi.advanceTimersByTimeAsync(2000);
    await pending;
    expect(websiteCapture.setup).toHaveBeenCalledWith("https://example.org/", 0, 0);
    expect(websiteState.scroll).toEqual({ url: "https://example.com/news", x: 0, y: 200 });
    expect(websiteCapture.load).toHaveBeenCalledWith("https://example.org/", 0, 0);
  });

  it("does not load the page when another mode was selected while the window was open", async () => {
    urlInput.value = "https://example.com/";
    vi.mocked(websiteCapture.setup).mockImplementation(() => {
      state.screenMode = "clock";
      return Promise.resolve();
    });
    await setupWebsite();
    expect(websiteCapture.load).not.toHaveBeenCalled();
    expect(websiteSetupBtn.disabled).toBe(false);
  });

  it("logs a failing setup with its reason, enables the buttons again and loads nothing", async () => {
    urlInput.value = "https://example.com/";
    vi.mocked(websiteCapture.setup).mockRejectedValue(new Error("Unauthorized renderer."));
    await setupWebsite();
    expect(websiteState.setupOpen).toBe(false);
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining("Unauthorized renderer."));
    expect(websiteStatus.textContent).toBe(t("website.setupFailed"));
    expect(websiteSetupBtn.disabled).toBe(false);
    expect(websiteLoadBtn.disabled).toBe(false);
    expect(websiteCapture.load).not.toHaveBeenCalled();
  });
});
