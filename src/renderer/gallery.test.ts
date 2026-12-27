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
import { galleryState, type GalleryPicture } from "./galleryState";
import { sceneState } from "./sceneState";
import { state } from "./state";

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
  Object.assign(galleryState, {
    files: ["a.png", "b.png", "c.png"],
    index: -1,
    image: null,
    nextImage: null,
    nextIndex: -1,
    loadFailedLogged: false,
    cover: false,
  });
  Object.assign(state, {
    currentOrientation: Orientation.PORTRAIT,
    displaySize: TURING_3_5_SIZE,
    screenMode: "gallery",
  });
  Object.assign(sceneState, {
    frameDirty: false,
    context: scene,
    canvas: { fake: "scene" },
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
    Object.assign(galleryState, {
      index: 2,
      image: {},
      nextImage: {},
      nextIndex: 3,
    });
    resetGalleryPlayback();
    expect(galleryState).toMatchObject({
      index: -1,
      image: null,
      nextImage: null,
      nextIndex: -1,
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
    galleryState.files = [];
    await prepareGallery();
    expect(prepareWebsiteScene).toHaveBeenCalledTimes(1);
    expect(galleryState.index).toBe(-1);
  });

  it("loads the first image and preloads the second", async () => {
    await prepareGallery();
    await settle();
    expect(galleryState.index).toBe(0);
    expect(fileOf(galleryState.image)).toBe("a.png");
    expect(galleryState.nextIndex).toBe(1);
    expect(fileOf(galleryState.nextImage)).toBe("b.png");
  });

  it("does not preload for a single image", async () => {
    galleryState.files = ["a.png"];
    await prepareGallery();
    await settle();
    expect(readImage).toHaveBeenCalledTimes(1);
    expect(galleryState.nextImage).toBeNull();
  });

  it("preloads the other one of two images", async () => {
    galleryState.files = ["a.png", "b.png"];
    await prepareGallery();
    await settle();
    expect(fileOf(galleryState.nextImage)).toBe("b.png");
  });

  it("skips a preload that failed", async () => {
    readImage.mockImplementation((path: string) =>
      path === "b.png" ? Promise.reject(new Error("gone")) : Promise.resolve(dataUrl(path)),
    );
    await prepareGallery();
    await settle();
    expect(galleryState.nextImage).toBeNull();
    expect(galleryState.nextIndex).toBe(-1);
  });
});

describe("advanceGallery", () => {
  it("does nothing without files", async () => {
    galleryState.files = [];
    await advanceGallery();
    expect(galleryState.index).toBe(-1);
  });

  it("uses the preloaded image and preloads the one after", async () => {
    await prepareGallery();
    await settle();
    const preloaded = galleryState.nextImage;
    readImage.mockClear();
    await advanceGallery();
    await settle();
    expect(galleryState.index).toBe(1);
    expect(galleryState.image).toBe(preloaded);
    expect(readImage).toHaveBeenCalledTimes(1);
    expect(readImage).toHaveBeenCalledWith("c.png");
    expect(galleryState.nextIndex).toBe(2);
  });

  it("does not keep the preloaded image once it is shown", async () => {
    await prepareGallery();
    await settle();
    failFor("c.png");
    await advanceGallery();
    await settle();
    expect(fileOf(galleryState.image)).toBe("b.png");
    expect(galleryState.nextImage).toBeNull();
    expect(galleryState.nextIndex).toBe(-1);
  });

  it("loads the image itself when nothing was preloaded, and wraps around", async () => {
    galleryState.index = 2;
    await advanceGallery();
    await settle();
    expect(galleryState.index).toBe(0);
    expect(fileOf(galleryState.image)).toBe("a.png");
  });

  it("skips the preload of the following image when it cannot be loaded", async () => {
    readImage.mockImplementation((path: string) =>
      path === "c.png" ? Promise.reject(new Error("gone")) : Promise.resolve(dataUrl(path)),
    );
    galleryState.index = 0;
    await advanceGallery();
    await settle();
    expect(galleryState.nextImage).toBeNull();
    expect(galleryState.nextIndex).toBe(-1);
  });

  it("ignores a preload that belongs to another position", async () => {
    galleryState.index = 0;
    galleryState.nextImage = { canvas: { width: 320, height: 480 }, cover: false } as never;
    galleryState.nextIndex = 2;
    await advanceGallery();
    expect(fileOf(galleryState.image)).toBe("b.png");
  });
});

describe("files that cannot be read", () => {
  it("skips a broken file in the middle, and preloads the one after the shown one", async () => {
    failFor("b.png");
    await prepareGallery();
    await settle();
    await advanceGallery();
    await settle();
    expect(galleryState.index).toBe(2);
    expect(fileOf(galleryState.image)).toBe("c.png");
    expect(galleryState.nextIndex).toBe(0);
  });

  it("starts with the first file that can be read", async () => {
    failFor("a.png");
    await prepareGallery();
    await settle();
    expect(galleryState.index).toBe(1);
    expect(fileOf(galleryState.image)).toBe("b.png");
    expect(galleryState.nextIndex).toBe(2);
  });

  it("keeps the shown image when no file can be read any more, but not the one of another folder", async () => {
    await prepareGallery();
    await settle();
    galleryState.nextImage = null;
    const shown = galleryState.image;
    failFor("a.png", "b.png", "c.png");
    await advanceGallery();
    expect(galleryState.image).toBe(shown);
    expect(galleryState.index).toBe(0);
    await prepareGallery();
    expect(galleryState.image).toBeNull();
  });

  it("tries at most ten files per switch, and goes on behind them", async () => {
    const broken = Array.from({ length: 12 }, (_, i) => `broken${i}.png`);
    failFor(...broken);
    galleryState.files = [...broken, "good.png"];
    await prepareGallery();
    expect(readImage).toHaveBeenCalledTimes(10 + 1); // and one preload
    expect(galleryState.image).toBeNull();
    await settle();
    await advanceGallery();
    expect(galleryState.index).toBe(12);
    expect(fileOf(galleryState.image)).toBe("good.png");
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
    expect(galleryState.index).toBe(1);
  });

  it("drops a preload of the folder that was shown before", async () => {
    let release!: (data: string) => void;
    readImage.mockImplementation((path: string) =>
      path === "b.png" ? new Promise((resolve) => (release = resolve)) : Promise.resolve(dataUrl(path)),
    );
    await prepareGallery();
    galleryState.files = ["new.png", "newer.png", "newest.png"];
    resetGalleryPlayback();
    await prepareGallery();
    await settle();
    release(dataUrl("b.png"));
    await settle();
    await advanceGallery();
    expect(fileOf(galleryState.image)).toBe("newer.png");
  });

  it.each([
    ["prepareGallery", prepareGallery],
    ["advanceGallery", advanceGallery],
  ])("%s leaves a folder alone that was picked meanwhile", async (_name, run) => {
    let release!: (data: string) => void;
    readImage.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    const pending = run();
    galleryState.files = ["new.png", "newer.png"];
    resetGalleryPlayback();
    release(dataUrl("old"));
    await pending;
    await settle();
    expect(galleryState.image).toBeNull();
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
    galleryState.cover = true;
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
    expect(scene.drawImage.mock.calls).toEqual([[galleryState.image?.canvas, 0, 0]]);
    expect(drawPreview).toHaveBeenCalledTimes(1);
    expect(sceneState.frameDirty).toBe(true);
  });

  it("does nothing while the image stays the same", async () => {
    await prepareGallery();
    sceneState.frameDirty = false;
    vi.mocked(scene.drawImage).mockClear();
    vi.mocked(drawPreview).mockClear();
    drawGalleryImage();
    expect(scene.drawImage).not.toHaveBeenCalled();
    expect(drawPreview).not.toHaveBeenCalled();
    expect(sceneState.frameDirty).toBe(false);
  });

  it("draws the next image", async () => {
    await prepareGallery();
    await settle();
    sceneState.frameDirty = false;
    await advanceGallery();
    drawGalleryImage();
    expect(scene.drawImage).toHaveBeenLastCalledWith(galleryState.image?.canvas, 0, 0);
    expect(scene.drawImage).toHaveBeenCalledTimes(2);
    expect(sceneState.frameDirty).toBe(true);
  });

  it("draws again into a scene that was made anew", async () => {
    await prepareGallery();
    const other = makeContext();
    sceneState.context = other as never;
    drawGalleryImage();
    expect(other.drawImage).toHaveBeenCalledWith(galleryState.image?.canvas, 0, 0);
  });

  it("paints only black for an empty folder, and marks it", async () => {
    galleryState.files = [];
    await prepareGallery();
    expect(scene.fillRect.mock.calls).toEqual([[0, 0, 320, 480]]);
    expect(scene.fillStyle).toBe("#000000");
    expect(scene.drawImage).not.toHaveBeenCalled();
    expect(sceneState.frameDirty).toBe(true);
  });

  it("neither draws nor marks anything before the first image is loaded", async () => {
    sceneState.frameDirty = true;
    const release = holdRead();
    const pending = prepareGallery();
    drawGalleryImage();
    expect(scene.fillRect).not.toHaveBeenCalled();
    expect(sceneState.frameDirty).toBe(false);
    release("a.png");
    await pending;
    expect(sceneState.frameDirty).toBe(true);
  });

  it.each([
    ["another content mode", state, { screenMode: "clock" }],
    ["no scene", sceneState, { context: null }],
  ])("draws nothing with %s", (_name, part, change) => {
    Object.assign(part, change);
    drawGalleryImage();
    expect(scene.fillRect).not.toHaveBeenCalled();
    expect(sceneState.frameDirty).toBe(false);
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
    expect(galleryState.index).toBe(1);
    expect(fileOf(galleryState.image)).toBe("b.png");
    expect(galleryState.image?.canvas).toMatchObject({ width: 480, height: 320 });
    expect(scene.drawImage).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["width", state, { displaySize: { width: 480, height: 480 } }],
    ["height", state, { displaySize: { width: 320, height: 800 } }],
    ["fit mode", galleryState, { cover: true }],
  ])("never shows a preloaded image of another %s", async (_name, part, change) => {
    await prepareGallery();
    await settle();
    const stale = galleryState.nextImage;
    Object.assign(part, change);
    await advanceGallery();
    expect(galleryState.index).toBe(1);
    expect(galleryState.image).not.toBe(stale);
    expect(fileOf(galleryState.image)).toBe("b.png");
  });

  it("keeps the shown image until the one with the new fit mode is ready", async () => {
    await prepareGallery();
    await settle();
    const old = galleryState.image;
    sceneState.frameDirty = false;
    galleryState.cover = true;
    const release = holdRead();
    const pending = refitGallery();
    expect(galleryState.nextImage).toBeNull();
    drawGalleryImage();
    expect(galleryState.image).toBe(old);
    expect(sceneState.frameDirty).toBe(false);
    release("a.png");
    await pending;
    expect(galleryState.image?.cover).toBe(true);
    expect(galleryState.index).toBe(0);
    expect(sceneState.frameDirty).toBe(true);
    await settle();
    expect(galleryState.nextImage?.cover).toBe(true);
  });

  it("loads the shown image again and not the first one, and keeps it when that fails", async () => {
    await prepareGallery();
    await settle();
    await advanceGallery();
    await settle();
    galleryState.cover = true;
    await refitGallery();
    expect(galleryState.index).toBe(1);
    const shown = galleryState.image;
    expect(fileOf(shown)).toBe("b.png");
    failFor("a.png", "b.png", "c.png");
    await refitGallery();
    expect(galleryState.image).toBe(shown);
  });

  it("ends with the last setting after quick toggles, whatever load finishes last", async () => {
    await prepareGallery();
    await settle();
    const releaseFirst = holdRead();
    const releaseSecond = holdRead();
    galleryState.cover = true;
    const first = refitGallery();
    galleryState.cover = false;
    const second = refitGallery();
    releaseSecond("a.png");
    await second;
    const shown = galleryState.image;
    expect(shown?.cover).toBe(false);
    releaseFirst("late.png");
    await first;
    await settle();
    expect(galleryState.image).toBe(shown);
  });

  it("finishes a switch to the next image that the new fit mode interrupted", async () => {
    await prepareGallery();
    const release = holdRead();
    const pending = advanceGallery();
    galleryState.cover = true;
    await refitGallery();
    expect(galleryState.index).toBe(1);
    expect(fileOf(galleryState.image)).toBe("b.png");
    release("late.png");
    await pending;
    expect(fileOf(galleryState.image)).toBe("b.png");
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
    expect(galleryState.image).not.toBeNull();
  });

  it("starts with the first image when the fit mode changes before any was shown", async () => {
    await refitGallery();
    expect(galleryState.index).toBe(0);
  });

  it("has nothing to load again without files", async () => {
    galleryState.files = [];
    await refitGallery();
    expect(readImage).not.toHaveBeenCalled();
    expect(galleryState.index).toBe(-1);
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
    expect(galleryState.image).toBeNull();
    expect(readImage).toHaveBeenCalledTimes(1);
    expect(scene.drawImage).not.toHaveBeenCalled();
  });

  it("does not keep a preload that finishes afterwards, and starts over when it comes back", async () => {
    await prepareGallery();
    resetGalleryPlayback();
    await settle();
    expect(galleryState.nextImage).toBeNull();
    await prepareGallery();
    expect(galleryState.index).toBe(0);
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
    for (let i = 0; i < galleryState.files.length; i++) readImage.mockRejectedValueOnce(new Error("gone"));
    await prepareGallery();
    await settle();
    expect(galleryStatus.textContent).not.toBe("");
    expect(galleryState.nextImage).not.toBeNull();
    await advanceGallery();
    expect(galleryStatus.textContent).toBe("");
  });
});
