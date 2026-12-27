import { beforeEach, describe, expect, it, vi } from "vitest";

const { controls, galleryBridge } = vi.hoisted(() => {
  /** Minimal stand-in for a DOM control that can fire events. */
  class FakeControl extends EventTarget {
    value = "";
    checked = false;
  }
  return {
    controls: {
      btnGalleryPick: new FakeControl(),
      galleryDurationSelect: new FakeControl(),
      galleryCoverCheckbox: new FakeControl(),
    },
    galleryBridge: { pickFolder: vi.fn() },
  };
});

vi.mock("../elements", () => ({
  ...controls,
  gallery: galleryBridge,
  logger: { debug: vi.fn(), info: vi.fn(), notice: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../gallery", () => ({
  refitGallery: vi.fn(() => Promise.resolve()),
  prepareGallery: vi.fn(() => Promise.resolve()),
  resetGalleryPlayback: vi.fn(),
  showGalleryError: vi.fn(),
  showGalleryFolder: vi.fn(),
}));
vi.mock("../scene", () => ({ renderDiff: vi.fn(), resetPixelDiff: vi.fn() }));
vi.mock("../settings", () => ({ saveSettings: vi.fn(), showRefreshRate: vi.fn() }));

import { logger } from "../elements";
import {
  prepareGallery,
  refitGallery,
  resetGalleryPlayback,
  showGalleryError,
  showGalleryFolder,
} from "../gallery";
import { renderDiff, resetPixelDiff } from "../scene";
import { saveSettings, showRefreshRate } from "../settings";
import { galleryState } from "../galleryState";
import { state } from "../state";
import { wireGalleryControls } from "./gallery";

/** Let the async click handler finish. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** Click "Choose folder…". */
async function pick(): Promise<void> {
  controls.btnGalleryPick.dispatchEvent(new Event("click"));
  await settle();
}

// The controls keep their listeners, so wire once.
wireGalleryControls();

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(state, { screenMode: "test", lcd: null, galleryFiles: [], galleryCover: false });
});

describe("choosing a folder", () => {
  it("adopts the folder, restarts playback and saves", async () => {
    galleryBridge.pickFolder.mockResolvedValue({ folder: "C:\\pics", files: ["C:\\pics\\a.png"] });
    await pick();
    expect(galleryState.files).toEqual(["C:\\pics\\a.png"]);
    expect(resetGalleryPlayback).toHaveBeenCalledTimes(1);
    expect(showGalleryFolder).toHaveBeenCalledWith("C:\\pics", ["C:\\pics\\a.png"]);
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(prepareGallery).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith(expect.stringMatching(/\S/));
    // The path holds the Windows user name: it never goes into the log.
    expect(String(vi.mocked(logger.info).mock.calls[0]?.[0])).not.toContain("pics");
  });

  it("shows the first image right away when the gallery is the active mode", async () => {
    galleryBridge.pickFolder.mockResolvedValue({ folder: "C:\\pics", files: [] });
    state.screenMode = "gallery";
    await pick();
    expect(prepareGallery).toHaveBeenCalledTimes(1);
    expect(resetPixelDiff).toHaveBeenCalledTimes(1);
    expect(renderDiff).not.toHaveBeenCalled();
  });

  it("sends the new image when a display is connected", async () => {
    galleryBridge.pickFolder.mockResolvedValue({ folder: "C:\\pics", files: [] });
    Object.assign(state, { screenMode: "gallery", lcd: {} });
    await pick();
    expect(renderDiff).toHaveBeenCalledTimes(1);
  });

  it("does nothing when the dialog was cancelled", async () => {
    galleryBridge.pickFolder.mockResolvedValue(null);
    await pick();
    expect(saveSettings).not.toHaveBeenCalled();
    expect(showGalleryError).not.toHaveBeenCalled();
  });

  it("tells the user when the folder cannot be read", async () => {
    galleryBridge.pickFolder.mockRejectedValue(new Error("EACCES"));
    await pick();
    expect(showGalleryError).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(expect.stringMatching(/\S/));
  });

  it("treats a malformed reply as an unreadable folder", async () => {
    galleryBridge.pickFolder.mockResolvedValue({ nonsense: true });
    await pick();
    expect(showGalleryError).toHaveBeenCalledTimes(1);
    expect(galleryState.files).toEqual([]);
  });
});

describe("the switch interval", () => {
  it("applies the chosen seconds and saves", () => {
    controls.galleryDurationSelect.value = "45";
    controls.galleryDurationSelect.dispatchEvent(new Event("change"));
    expect(galleryState.durationMs).toBe(45_000);
    expect(showRefreshRate).toHaveBeenCalledTimes(1);
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith(expect.stringMatching(/\S/));
  });
});

/**
 * Toggle the "fill the screen" checkbox.
 * @param checked the new state
 */
function toggle(checked: boolean): void {
  controls.galleryCoverCheckbox.checked = checked;
  controls.galleryCoverCheckbox.dispatchEvent(new Event("change"));
}

/**
 * Toggle the checkbox and read what was logged.
 * @param checked the new state
 * @returns the message of the last info line
 */
function logged(checked: boolean): string {
  vi.mocked(logger.info).mockClear();
  toggle(checked);
  return String(vi.mocked(logger.info).mock.calls.at(-1)?.[0]);
}

describe("the fit mode", () => {
  it("loads the shown image again and saves", () => {
    state.screenMode = "gallery";
    toggle(true);
    expect(galleryState.cover).toBe(true);
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(refitGallery).toHaveBeenCalledTimes(1);
  });

  it("logs both fit modes with different messages", () => {
    const cover = logged(true);
    const contain = logged(false);
    expect(cover).toMatch(/\S/);
    expect(contain).toMatch(/\S/);
    expect(cover).not.toBe(contain);
  });

  it("loads nothing while another mode is shown", () => {
    toggle(true);
    expect(galleryState.cover).toBe(true);
    expect(refitGallery).not.toHaveBeenCalled();
  });
});

describe("a folder that cannot be read", () => {
  it("tells the user with a message", async () => {
    galleryBridge.pickFolder.mockResolvedValue({ nonsense: true });
    await pick();
    expect(showGalleryError).toHaveBeenCalledTimes(1);
    expect(vi.mocked(showGalleryError).mock.calls[0]?.[0]).not.toBe("");
  });
});
