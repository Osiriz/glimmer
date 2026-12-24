import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A 2D context that records its calls (a function declaration: the mock factory below runs hoisted).
 * @returns the fake context
 */
function makeContext() {
  return { fillRect: vi.fn(), drawImage: vi.fn(), fillStyle: "", imageSmoothingQuality: "low" };
}

vi.mock("./elements", () => {
  return {
    gallery: { readImage: vi.fn() },
    galleryFolderLabel: { textContent: "", title: "", dataset: {} as Record<string, string> },
    galleryStatus: { textContent: "" },
    logger: { debug: vi.fn(), info: vi.fn(), notice: vi.fn(), warn: vi.fn(), error: vi.fn() },
  };
});
vi.mock("./scene", async () => ({
  frameSize: (await import("./sceneCore")).frameSize,
  drawPreview: vi.fn(),
  prepareWebsiteScene: vi.fn(),
}));

import { Orientation, TURING_3_5_SIZE } from "../shared/display/panelDriver";
import { gallery, galleryFolderLabel, galleryStatus, logger } from "./elements";
import {
  advanceGallery,
  drawGalleryImage,
  loadGalleryImage,
  prepareGallery,
  refitGallery,
  resetGalleryPlayback,
  showGalleryError,
  showGalleryFolder,
} from "./gallery";
import { drawPreview, prepareWebsiteScene } from "./scene";
import { state, type GalleryPicture } from "./state";

/** What the fake decoder and the fake canvases do. */
const decoding = { fail: false, noContext: false, width: 100, height: 50 };

/** A decoded image that remembers the bytes it came from. */
interface FakeBitmap {
  readonly file: string;
  readonly type: string;
  readonly width: number;
  readonly height: number;
  readonly close: ReturnType<typeof vi.fn>;
}

/** The images that were decoded. */
const bitmaps: FakeBitmap[] = [];

/** A canvas with a recording 2D context. */
class FakeCanvas {
  width = 0;
  height = 0;
  readonly context = makeContext();
  readonly getContext = vi.fn(() => (decoding.noContext ? null : this.context));
}

/**
 * Stands in for the global createImageBitmap().
 * @param blob the bytes of the file (here: its name)
 * @returns the fake image
 */
async function createBitmap(blob: Blob): Promise<FakeBitmap> {
  const file = await blob.text();
  if (decoding.fail) throw new Error("bad image");
  const { width, height } = decoding;
  const bitmap = { file, type: blob.type, width, height, close: vi.fn() };
  bitmaps.push(bitmap);
  return bitmap;
}

/**
 * The answer of the main process for a file: its name in place of the bytes.
 * @param file the file name
 * @returns the data URL
 */
function dataUrl(file: string): string {
  return `data:image/png;base64,${btoa(file)}`;
}

/**
 * Read back which file a picture was made from.
 * @param picture a picture of the gallery
 * @returns the file name, undefined without a picture
 */
function fileOf(picture: GalleryPicture | null): string | undefined {
  const canvas = picture?.canvas as unknown as FakeCanvas | undefined;
  return (canvas?.context.drawImage.mock.calls[0]?.[0] as FakeBitmap | undefined)?.file;
}

/**
 * Hold back the next read.
 * @returns a function that lets it finish with the given file
 */
function holdRead(): (file: string) => void {
  let release!: (data: string) => void;
  readImage.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
  return (file) => release(dataUrl(file));
}

const readImage = vi.mocked(gallery.readImage);
/** The canvases the gallery created. */
const canvases: FakeCanvas[] = [];
const documentStub = {
  createElement: (): FakeCanvas => {
    const canvas = new FakeCanvas();
    canvases.push(canvas);
    return canvas;
  },
};
const scene = makeContext();

/**
 * Let the fire-and-forget preloads finish.
 */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

// Let the given files fail to load.
function failFor(...broken: string[]): void {
  readImage.mockImplementation((path: string) =>
    broken.includes(path) ? Promise.reject(new Error("gone")) : Promise.resolve(dataUrl(path)),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("createImageBitmap", createBitmap);
  vi.stubGlobal("document", documentStub);
  Object.assign(decoding, { fail: false, noContext: false, width: 100, height: 50 });
  canvases.length = 0;
  bitmaps.length = 0;
  resetGalleryPlayback();
  readImage.mockImplementation((path: string) => Promise.resolve(dataUrl(path)));
  Object.assign(state, {
    galleryFiles: ["a.png", "b.png", "c.png"],
    galleryIndex: -1,
    galleryImage: null,
    galleryNextImage: null,
    galleryNextIndex: -1,
    galleryLoadFailedLogged: false,
    galleryCover: false,
    currentOrientation: Orientation.PORTRAIT,
    displaySize: TURING_3_5_SIZE,
    screenMode: "gallery",
    websiteFrameDirty: false,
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
    expect(fileOf(image)).toBe("b.png");
    expect(bitmaps[0]?.type).toBe("image/png");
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
    expect(fileOf(state.galleryImage)).toBe("a.png");
    expect(state.galleryNextIndex).toBe(1);
    expect(fileOf(state.galleryNextImage)).toBe("b.png");
  });

  it("does not preload for a single image", async () => {
    state.galleryFiles = ["a.png"];
    await prepareGallery();
    await settle();
    expect(readImage).toHaveBeenCalledTimes(1);
    expect(state.galleryNextImage).toBeNull();
  });

  it("preloads the other one of two images", async () => {
    state.galleryFiles = ["a.png", "b.png"];
    await prepareGallery();
    await settle();
    expect(fileOf(state.galleryNextImage)).toBe("b.png");
  });

  it("skips a preload that failed", async () => {
    readImage.mockImplementation((path: string) =>
      path === "b.png" ? Promise.reject(new Error("gone")) : Promise.resolve(dataUrl(path)),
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

  it("does not keep the preloaded image once it is shown", async () => {
    await prepareGallery();
    await settle();
    failFor("c.png");
    await advanceGallery();
    await settle();
    expect(fileOf(state.galleryImage)).toBe("b.png");
    expect(state.galleryNextImage).toBeNull();
    expect(state.galleryNextIndex).toBe(-1);
  });

  it("loads the image itself when nothing was preloaded, and wraps around", async () => {
    state.galleryIndex = 2;
    await advanceGallery();
    await settle();
    expect(state.galleryIndex).toBe(0);
    expect(fileOf(state.galleryImage)).toBe("a.png");
  });

  it("skips the preload of the following image when it cannot be loaded", async () => {
    readImage.mockImplementation((path: string) =>
      path === "c.png" ? Promise.reject(new Error("gone")) : Promise.resolve(dataUrl(path)),
    );
    state.galleryIndex = 0;
    await advanceGallery();
    await settle();
    expect(state.galleryNextImage).toBeNull();
    expect(state.galleryNextIndex).toBe(-1);
  });

  it("ignores a preload that belongs to another position", async () => {
    state.galleryIndex = 0;
    state.galleryNextImage = { canvas: { width: 320, height: 480 }, cover: false } as never;
    state.galleryNextIndex = 2;
    await advanceGallery();
    expect(fileOf(state.galleryImage)).toBe("b.png");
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
    expect(fileOf(state.galleryImage)).toBe("c.png");
    expect(state.galleryNextIndex).toBe(0);
  });

  it("starts with the first file that can be read", async () => {
    failFor("a.png");
    await prepareGallery();
    await settle();
    expect(state.galleryIndex).toBe(1);
    expect(fileOf(state.galleryImage)).toBe("b.png");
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
    expect(fileOf(state.galleryImage)).toBe("good.png");
  });

  it("does not start a second switch while one is still reading", async () => {
    let release!: (data: string) => void;
    readImage.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    const first = advanceGallery();
    await advanceGallery();
    expect(readImage).toHaveBeenCalledTimes(1);
    release(dataUrl("a.png"));
    await first;
    await settle();
    await advanceGallery();
    expect(state.galleryIndex).toBe(1);
  });

  it("drops a preload of the folder that was shown before", async () => {
    let release!: (data: string) => void;
    readImage.mockImplementation((path: string) =>
      path === "b.png" ? new Promise((resolve) => (release = resolve)) : Promise.resolve(dataUrl(path)),
    );
    await prepareGallery();
    state.galleryFiles = ["new.png", "newer.png", "newest.png"];
    resetGalleryPlayback();
    await prepareGallery();
    await settle();
    release(dataUrl("b.png"));
    await settle();
    await advanceGallery();
    expect(fileOf(state.galleryImage)).toBe("newer.png");
  });

  it.each([
    ["prepareGallery", prepareGallery],
    ["advanceGallery", advanceGallery],
  ])("%s leaves a folder alone that was picked meanwhile", async (_name, run) => {
    let release!: (data: string) => void;
    readImage.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    const pending = run();
    state.galleryFiles = ["new.png", "newer.png"];
    resetGalleryPlayback();
    release(dataUrl("old"));
    await pending;
    await settle();
    expect(state.galleryImage).toBeNull();
    expect(readImage).toHaveBeenCalledTimes(1);
  });
});

describe("scaling an image for the display", () => {
  it("draws it once, contained and centred on black, and releases the full size", async () => {
    const picture = await loadGalleryImage(0);
    const canvas = canvases[0];
    expect(picture).toEqual({ canvas, cover: false });
    expect([canvas?.width, canvas?.height]).toEqual([320, 480]);
    expect(canvas?.getContext).toHaveBeenCalledWith("2d", { willReadFrequently: true });
    expect(canvas?.context.fillStyle).toBe("#000000");
    expect(canvas?.context.fillRect).toHaveBeenCalledWith(0, 0, 320, 480);
    // 100x50 into 320x480 (contain): width fills the frame.
    expect(canvas?.context.drawImage.mock.calls).toEqual([[bitmaps[0], 0, 160, 320, 160]]);
    expect(canvas?.context.imageSmoothingQuality).toBe("high");
    expect(bitmaps[0]?.close).toHaveBeenCalledTimes(1);
  });

  it("fills the frame in cover mode", async () => {
    state.galleryCover = true;
    const picture = await loadGalleryImage(0);
    expect(picture?.cover).toBe(true);
    expect(canvases[0]?.context.drawImage).toHaveBeenCalledWith(bitmaps[0], -320, 0, 960, 480);
  });

  it("leaves the picture black for an image without a size", async () => {
    decoding.width = 0;
    expect(await loadGalleryImage(0)).not.toBeNull();
    expect(canvases[0]?.context.drawImage).not.toHaveBeenCalled();
  });

  it("releases the full size when scaling fails", async () => {
    decoding.noContext = true;
    expect(await loadGalleryImage(0)).toBeNull();
    expect(bitmaps[0]?.close).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledTimes(1);
  });
});

describe("drawGalleryImage", () => {
  it("brings the loaded image into the scene and the preview and marks the frame", async () => {
    await prepareGallery();
    expect(scene.drawImage.mock.calls).toEqual([[state.galleryImage?.canvas, 0, 0]]);
    expect(drawPreview).toHaveBeenCalledTimes(1);
    expect(state.websiteFrameDirty).toBe(true);
  });

  it("does nothing while the image stays the same", async () => {
    await prepareGallery();
    state.websiteFrameDirty = false;
    vi.mocked(scene.drawImage).mockClear();
    vi.mocked(drawPreview).mockClear();
    drawGalleryImage();
    expect(scene.drawImage).not.toHaveBeenCalled();
    expect(drawPreview).not.toHaveBeenCalled();
    expect(state.websiteFrameDirty).toBe(false);
  });

  it("draws the next image", async () => {
    await prepareGallery();
    await settle();
    state.websiteFrameDirty = false;
    await advanceGallery();
    drawGalleryImage();
    expect(scene.drawImage).toHaveBeenLastCalledWith(state.galleryImage?.canvas, 0, 0);
    expect(scene.drawImage).toHaveBeenCalledTimes(2);
    expect(state.websiteFrameDirty).toBe(true);
  });

  it("draws again into a scene that was made anew", async () => {
    await prepareGallery();
    const other = makeContext();
    state.sceneCtx = other as never;
    drawGalleryImage();
    expect(other.drawImage).toHaveBeenCalledWith(state.galleryImage?.canvas, 0, 0);
  });

  it("paints only black for an empty folder, and marks it", async () => {
    state.galleryFiles = [];
    await prepareGallery();
    expect(scene.fillRect.mock.calls).toEqual([[0, 0, 320, 480]]);
    expect(scene.fillStyle).toBe("#000000");
    expect(scene.drawImage).not.toHaveBeenCalled();
    expect(state.websiteFrameDirty).toBe(true);
  });

  it("neither draws nor marks anything before the first image is loaded", async () => {
    state.websiteFrameDirty = true;
    const release = holdRead();
    const pending = prepareGallery();
    drawGalleryImage();
    expect(scene.fillRect).not.toHaveBeenCalled();
    expect(state.websiteFrameDirty).toBe(false);
    release("a.png");
    await pending;
    expect(state.websiteFrameDirty).toBe(true);
  });

  it.each([{ screenMode: "clock" }, { sceneCtx: null }])("draws nothing with %o", (change) => {
    Object.assign(state, change);
    drawGalleryImage();
    expect(scene.fillRect).not.toHaveBeenCalled();
    expect(state.websiteFrameDirty).toBe(false);
  });
});

describe("another frame size or fit mode", () => {
  it("loads the shown image again for another orientation, not the first one", async () => {
    await prepareGallery();
    await settle();
    await advanceGallery();
    await settle();
    scene.drawImage.mockClear();
    state.currentOrientation = Orientation.LANDSCAPE;
    // The picture for the old size is not drawn into the new scene.
    const pending = prepareGallery();
    drawGalleryImage();
    expect(scene.drawImage).not.toHaveBeenCalled();
    await pending;
    expect(state.galleryIndex).toBe(1);
    expect(fileOf(state.galleryImage)).toBe("b.png");
    expect(state.galleryImage?.canvas).toMatchObject({ width: 480, height: 320 });
    expect(scene.drawImage).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["width", { displaySize: { width: 480, height: 480 } }],
    ["height", { displaySize: { width: 320, height: 800 } }],
    ["fit mode", { galleryCover: true }],
  ])("never shows a preloaded image of another %s", async (_name, change) => {
    await prepareGallery();
    await settle();
    const stale = state.galleryNextImage;
    Object.assign(state, change);
    await advanceGallery();
    expect(state.galleryIndex).toBe(1);
    expect(state.galleryImage).not.toBe(stale);
    expect(fileOf(state.galleryImage)).toBe("b.png");
  });

  it("keeps the shown image until the one with the new fit mode is ready", async () => {
    await prepareGallery();
    await settle();
    const old = state.galleryImage;
    state.websiteFrameDirty = false;
    state.galleryCover = true;
    const release = holdRead();
    const pending = refitGallery();
    expect(state.galleryNextImage).toBeNull();
    drawGalleryImage();
    expect(state.galleryImage).toBe(old);
    expect(state.websiteFrameDirty).toBe(false);
    release("a.png");
    await pending;
    expect(state.galleryImage?.cover).toBe(true);
    expect(state.galleryIndex).toBe(0);
    expect(state.websiteFrameDirty).toBe(true);
    await settle();
    expect(state.galleryNextImage?.cover).toBe(true);
  });

  it("loads the shown image again and not the first one, and keeps it when that fails", async () => {
    await prepareGallery();
    await settle();
    await advanceGallery();
    await settle();
    state.galleryCover = true;
    await refitGallery();
    expect(state.galleryIndex).toBe(1);
    const shown = state.galleryImage;
    expect(fileOf(shown)).toBe("b.png");
    failFor("a.png", "b.png", "c.png");
    await refitGallery();
    expect(state.galleryImage).toBe(shown);
  });

  it("ends with the last setting after quick toggles, whatever load finishes last", async () => {
    await prepareGallery();
    await settle();
    const releaseFirst = holdRead();
    const releaseSecond = holdRead();
    state.galleryCover = true;
    const first = refitGallery();
    state.galleryCover = false;
    const second = refitGallery();
    releaseSecond("a.png");
    await second;
    const shown = state.galleryImage;
    expect(shown?.cover).toBe(false);
    releaseFirst("late.png");
    await first;
    await settle();
    expect(state.galleryImage).toBe(shown);
  });

  it("finishes a switch to the next image that the new fit mode interrupted", async () => {
    await prepareGallery();
    const release = holdRead();
    const pending = advanceGallery();
    state.galleryCover = true;
    await refitGallery();
    expect(state.galleryIndex).toBe(1);
    expect(fileOf(state.galleryImage)).toBe("b.png");
    release("late.png");
    await pending;
    expect(fileOf(state.galleryImage)).toBe("b.png");
  });

  it("lets the caller of a replaced load wait for the newer one", async () => {
    const releaseFirst = holdRead();
    const releaseSecond = holdRead();
    let done = false;
    const first = prepareGallery().then(() => (done = true));
    const second = refitGallery();
    releaseFirst("a.png");
    await settle();
    expect(done).toBe(false);
    releaseSecond("a.png");
    await Promise.all([first, second]);
    expect(state.galleryImage).not.toBeNull();
  });

  it("starts with the first image when the fit mode changes before any was shown", async () => {
    await refitGallery();
    expect(state.galleryIndex).toBe(0);
  });

  it("has nothing to load again without files", async () => {
    state.galleryFiles = [];
    await refitGallery();
    expect(readImage).not.toHaveBeenCalled();
    expect(state.galleryIndex).toBe(-1);
  });
});

describe("leaving the gallery", () => {
  it("does not keep the image of a load that finishes afterwards", async () => {
    const release = holdRead();
    const pending = prepareGallery();
    state.screenMode = "clock";
    resetGalleryPlayback();
    release("a.png");
    await pending;
    await settle();
    expect(state.galleryImage).toBeNull();
    expect(readImage).toHaveBeenCalledTimes(1);
    expect(scene.drawImage).not.toHaveBeenCalled();
  });

  it("does not keep a preload that finishes afterwards, and starts over when it comes back", async () => {
    await prepareGallery();
    resetGalleryPlayback();
    await settle();
    expect(state.galleryNextImage).toBeNull();
    await prepareGallery();
    expect(state.galleryIndex).toBe(0);
    expect(scene.drawImage).toHaveBeenCalledTimes(2);
  });
});

describe("messages", () => {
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
    expect(logger.error).toHaveBeenCalledTimes(2);
  });

  it("takes the message back when a preloaded image can be shown", async () => {
    showGalleryFolder("C:\\pics");
    for (let i = 0; i < state.galleryFiles.length; i++) readImage.mockRejectedValueOnce(new Error("gone"));
    await prepareGallery();
    await settle();
    expect(galleryStatus.textContent).not.toBe("");
    expect(state.galleryNextImage).not.toBeNull();
    await advanceGallery();
    expect(galleryStatus.textContent).toBe("");
  });
});
