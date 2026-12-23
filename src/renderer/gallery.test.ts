import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A 2D context that records its calls (a function declaration: the mock factory below runs hoisted).
 * @returns the fake context
 */
function makeContext() {
  return { fillRect: vi.fn(), drawImage: vi.fn(), fillStyle: "" };
}

vi.mock("./elements", () => {
  const context = makeContext();
  return {
    canvas: { getContext: () => context, context },
    gallery: { readImage: vi.fn() },
    galleryFolderLabel: { textContent: "", title: "", dataset: {} as Record<string, string> },
    galleryStatus: { textContent: "" },
    logger: { debug: vi.fn(), info: vi.fn(), notice: vi.fn(), warn: vi.fn(), error: vi.fn() },
  };
});
vi.mock("./scene", async () => ({
  frameSize: (await import("./sceneCore")).frameSize,
  prepareWebsiteScene: vi.fn(),
}));

import { Orientation } from "../shared/display/lcdRevA";
import { canvas, gallery, galleryFolderLabel, galleryStatus, logger } from "./elements";
import {
  advanceGallery,
  drawGalleryImage,
  loadGalleryImage,
  prepareGallery,
  resetGalleryPlayback,
  showGalleryError,
  showGalleryFolder,
} from "./gallery";
import { prepareWebsiteScene } from "./scene";
import { state } from "./state";

/** What the fake `Image` does when decoding. */
const decoding = { fail: false };

/** A decodable image with a size. */
class FakeImage {
  src = "";
  naturalWidth = 100;
  naturalHeight = 50;

  /** @returns a promise that settles like HTMLImageElement.decode() */
  decode(): Promise<void> {
    return decoding.fail ? Promise.reject(new Error("bad image")) : Promise.resolve();
  }
}

const readImage = vi.mocked(gallery.readImage);
const documentStub = { hidden: false };
const scene = makeContext();
const preview = (canvas as unknown as { context: ReturnType<typeof makeContext> }).context;

/**
 * Let the fire-and-forget preloads finish.
 */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

// Let the given files fail to load.
function failFor(...broken: string[]): void {
  readImage.mockImplementation((path: string) =>
    broken.includes(path) ? Promise.reject(new Error("gone")) : Promise.resolve(`data:${path}`),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("Image", FakeImage);
  vi.stubGlobal("document", documentStub);
  documentStub.hidden = false;
  decoding.fail = false;
  readImage.mockImplementation((path: string) => Promise.resolve(`data:${path}`));
  Object.assign(state, {
    galleryFiles: ["a.png", "b.png", "c.png"],
    galleryIndex: -1,
    galleryImage: null,
    galleryNextImage: null,
    galleryNextIndex: -1,
    galleryLoadFailedLogged: false,
    galleryCover: false,
    currentOrientation: Orientation.PORTRAIT,
    sceneCtx: scene,
    sceneCanvas: { fake: "scene" },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the folder label", () => {
  it("shows the folder and clears an earlier error", () => {
    galleryStatus.textContent = "old error";
    showGalleryFolder("C:\\pics");
    expect(galleryFolderLabel.textContent).toBe("C:\\pics");
    expect(galleryFolderLabel.title).toBe("C:\\pics");
    expect(galleryFolderLabel.dataset["path"]).toBe("C:\\pics");
    expect(galleryStatus.textContent).toBe("");
  });

  it("shows an error below it", () => {
    showGalleryError("unavailable");
    expect(galleryStatus.textContent).toBe("unavailable");
  });
});

describe("resetGalleryPlayback", () => {
  it("forgets current and preloaded images", () => {
    Object.assign(state, {
      galleryIndex: 2,
      galleryImage: {},
      galleryNextImage: {},
      galleryNextIndex: 3,
    });
    resetGalleryPlayback();
    expect(state).toMatchObject({
      galleryIndex: -1,
      galleryImage: null,
      galleryNextImage: null,
      galleryNextIndex: -1,
    });
  });
});

describe("loadGalleryImage", () => {
  it("decodes the image of the file", async () => {
    const image = await loadGalleryImage(1);
    expect(readImage).toHaveBeenCalledWith("b.png");
    expect(image).toMatchObject({ src: "data:b.png" });
  });

  it.each([-1, 3])("returns null for index %i outside the list", async (index) => {
    expect(await loadGalleryImage(index)).toBeNull();
    expect(readImage).not.toHaveBeenCalled();
  });

  it("returns null when the main process sends no data", async () => {
    readImage.mockResolvedValue("");
    expect(await loadGalleryImage(0)).toBeNull();
  });

  it("returns null and logs only the first failure", async () => {
    decoding.fail = true;
    expect(await loadGalleryImage(0)).toBeNull();
    expect(await loadGalleryImage(1)).toBeNull();
    expect(logger.error).toHaveBeenCalledTimes(1);
  });
});

describe("prepareGallery", () => {
  it("builds the scene and shows nothing for an empty folder", async () => {
    state.galleryFiles = [];
    await prepareGallery();
    expect(prepareWebsiteScene).toHaveBeenCalledTimes(1);
    expect(state.galleryIndex).toBe(-1);
  });

  it("loads the first image and preloads the second", async () => {
    await prepareGallery();
    await settle();
    expect(state.galleryIndex).toBe(0);
    expect(state.galleryImage).toMatchObject({ src: "data:a.png" });
    expect(state.galleryNextIndex).toBe(1);
    expect(state.galleryNextImage).toMatchObject({ src: "data:b.png" });
  });

  it("does not preload for a single image", async () => {
    state.galleryFiles = ["a.png"];
    await prepareGallery();
    await settle();
    expect(readImage).toHaveBeenCalledTimes(1);
    expect(state.galleryNextImage).toBeNull();
  });

  it("skips a preload that failed", async () => {
    readImage.mockImplementation((path: string) =>
      path === "b.png" ? Promise.reject(new Error("gone")) : Promise.resolve(`data:${path}`),
    );
    await prepareGallery();
    await settle();
    expect(state.galleryNextImage).toBeNull();
    expect(state.galleryNextIndex).toBe(-1);
  });
});

describe("advanceGallery", () => {
  it("does nothing without files", async () => {
    state.galleryFiles = [];
    await advanceGallery();
    expect(state.galleryIndex).toBe(-1);
  });

  it("uses the preloaded image and preloads the one after", async () => {
    await prepareGallery();
    await settle();
    const preloaded = state.galleryNextImage;
    readImage.mockClear();
    await advanceGallery();
    await settle();
    expect(state.galleryIndex).toBe(1);
    expect(state.galleryImage).toBe(preloaded);
    expect(readImage).toHaveBeenCalledTimes(1);
    expect(readImage).toHaveBeenCalledWith("c.png");
    expect(state.galleryNextIndex).toBe(2);
  });

  it("loads the image itself when nothing was preloaded, and wraps around", async () => {
    state.galleryIndex = 2;
    await advanceGallery();
    await settle();
    expect(state.galleryIndex).toBe(0);
    expect(state.galleryImage).toMatchObject({ src: "data:a.png" });
  });

  it("skips the preload of the following image when it cannot be loaded", async () => {
    readImage.mockImplementation((path: string) =>
      path === "c.png" ? Promise.reject(new Error("gone")) : Promise.resolve(`data:${path}`),
    );
    state.galleryIndex = 0;
    await advanceGallery();
    await settle();
    expect(state.galleryNextImage).toBeNull();
    expect(state.galleryNextIndex).toBe(-1);
  });

  it("ignores a preload that belongs to another position", async () => {
    state.galleryIndex = 0;
    state.galleryNextImage = { stale: true } as never;
    state.galleryNextIndex = 2;
    await advanceGallery();
    expect(state.galleryImage).toMatchObject({ src: "data:b.png" });
  });
});

describe("files that cannot be read", () => {
  it("skips a broken file in the middle, and preloads the one after the shown one", async () => {
    failFor("b.png");
    await prepareGallery();
    await settle();
    await advanceGallery();
    await settle();
    expect(state.galleryIndex).toBe(2);
    expect(state.galleryImage).toMatchObject({ src: "data:c.png" });
    expect(state.galleryNextIndex).toBe(0);
  });

  it("starts with the first file that can be read", async () => {
    failFor("a.png");
    await prepareGallery();
    await settle();
    expect(state.galleryIndex).toBe(1);
    expect(state.galleryImage).toMatchObject({ src: "data:b.png" });
    expect(state.galleryNextIndex).toBe(2);
  });

  it("keeps the shown image when no file can be read any more, but not the one of another folder", async () => {
    await prepareGallery();
    await settle();
    state.galleryNextImage = null;
    const shown = state.galleryImage;
    failFor("a.png", "b.png", "c.png");
    await advanceGallery();
    expect(state.galleryImage).toBe(shown);
    expect(state.galleryIndex).toBe(0);
    await prepareGallery();
    expect(state.galleryImage).toBeNull();
  });

  it("tries at most ten files per switch, and goes on behind them", async () => {
    const broken = Array.from({ length: 12 }, (_, i) => `broken${i}.png`);
    failFor(...broken);
    state.galleryFiles = [...broken, "good.png"];
    await prepareGallery();
    expect(readImage).toHaveBeenCalledTimes(10 + 1); // and one preload
    expect(state.galleryImage).toBeNull();
    await settle();
    await advanceGallery();
    expect(state.galleryIndex).toBe(12);
    expect(state.galleryImage).toMatchObject({ src: "data:good.png" });
  });

  it("does not start a second switch while one is still reading", async () => {
    let release!: (data: string) => void;
    readImage.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    const first = advanceGallery();
    await advanceGallery();
    expect(readImage).toHaveBeenCalledTimes(1);
    release("data:a.png");
    await first;
    await settle();
    await advanceGallery();
    expect(state.galleryIndex).toBe(1);
  });

  it("drops a preload of the folder that was shown before", async () => {
    let release!: (data: string) => void;
    readImage.mockImplementation((path: string) =>
      path === "b.png" ? new Promise((resolve) => (release = resolve)) : Promise.resolve(`data:${path}`),
    );
    await prepareGallery();
    state.galleryFiles = ["new.png", "newer.png", "newest.png"];
    resetGalleryPlayback();
    await prepareGallery();
    await settle();
    release("data:b.png");
    await settle();
    await advanceGallery();
    expect(state.galleryImage).toMatchObject({ src: "data:newer.png" });
  });

  it.each([
    ["prepareGallery", prepareGallery],
    ["advanceGallery", advanceGallery],
  ])("%s leaves a folder alone that was picked meanwhile", async (_name, run) => {
    let release!: (data: string) => void;
    readImage.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    const pending = run();
    state.galleryFiles = ["new.png", "newer.png"];
    release("data:old");
    await pending;
    await settle();
    expect(state.galleryImage).toBeNull();
    expect(readImage).toHaveBeenCalledTimes(1);
  });
});

describe("drawGalleryImage", () => {
  it("paints black and then the image, contained, centred", () => {
    state.galleryImage = new FakeImage() as never;
    drawGalleryImage();
    expect(scene.fillRect).toHaveBeenCalledWith(0, 0, 320, 480);
    // 100x50 into 320x480 (contain): width fills the frame.
    expect(scene.drawImage).toHaveBeenCalledWith(state.galleryImage, 0, 160, 320, 160);
    expect(preview.drawImage).toHaveBeenCalledWith(state.sceneCanvas, 0, 0);
  });

  it("fills the frame in cover mode", () => {
    state.galleryImage = new FakeImage() as never;
    state.galleryCover = true;
    drawGalleryImage();
    const [, x, , width, height] = scene.drawImage.mock.calls[0] ?? [];
    expect([width, height]).toEqual([960, 480]);
    expect(x).toBe(-320);
  });

  it("paints only black without an image", () => {
    drawGalleryImage();
    expect(scene.fillRect).toHaveBeenCalledTimes(1);
    expect(scene.drawImage).not.toHaveBeenCalled();
  });

  it("does not draw an image without a size", () => {
    const empty = new FakeImage();
    empty.naturalWidth = 0;
    state.galleryImage = empty as never;
    drawGalleryImage();
    expect(scene.drawImage).not.toHaveBeenCalled();
  });

  it("skips the preview while the page is hidden", () => {
    documentStub.hidden = true;
    drawGalleryImage();
    expect(preview.drawImage).not.toHaveBeenCalled();
  });
});

describe("drawing details", () => {
  it("paints the frame black before the image", () => {
    const fillStyleAtFill: string[] = [];
    scene.fillRect.mockImplementationOnce(() => {
      fillStyleAtFill.push(scene.fillStyle);
    });
    state.galleryImage = new FakeImage() as never;
    drawGalleryImage();
    expect(fillStyleAtFill).toEqual(["#000000"]);
  });

  it("copies the scene to a 2D preview context that is read often", () => {
    const getContext = vi.spyOn(
      canvas as unknown as { getContext: (...args: unknown[]) => unknown },
      "getContext",
    );
    drawGalleryImage();
    expect(getContext).toHaveBeenCalledWith("2d", { willReadFrequently: true });
    getContext.mockRestore();
  });

  it("reports a failing image again after the gallery was prepared anew", async () => {
    decoding.fail = true;
    await loadGalleryImage(0);
    expect(logger.error).toHaveBeenCalledTimes(1);
    await prepareGallery();
    await settle();
    // Once for the image, once for the folder that has no readable one.
    expect(logger.error).toHaveBeenCalledTimes(3);
  });

  it("says that a folder holds no images", () => {
    showGalleryFolder("C:\\pics", []);
    expect(galleryStatus.textContent).not.toBe("");
    showGalleryFolder("C:\\pics", ["a.png"]);
    expect(galleryStatus.textContent).toBe("");
  });

  it("says once that no image can be read, until one can", async () => {
    showGalleryFolder("C:\\pics");
    failFor("a.png", "b.png", "c.png");
    await prepareGallery();
    await advanceGallery();
    await advanceGallery();
    await settle();
    expect(galleryStatus.textContent).not.toBe("");
    // One line for the first image, one for the folder.
    expect(logger.error).toHaveBeenCalledTimes(2);
    failFor();
    await advanceGallery();
    expect(galleryStatus.textContent).toBe("");
  });
});
