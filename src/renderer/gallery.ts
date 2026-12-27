/**
 * Image gallery mode: iterate images from a user-selected folder and draw them
 * onto the scene canvas (cover/contain scaling) for the smart screen display.
 * A photo is scaled to the size of the display once, when it is loaded; only that small picture is kept.
 */

import { t } from "../shared/i18n/translate";
import { gallery, galleryFolderLabel, galleryStatus, logger } from "./elements";
import { fitImage } from "../shared/content/galleryLogic";
import { ipcErrorMessage } from "./ipcErrors";
import { drawPreview, frameSize, prepareWebsiteScene } from "./scene";
import { galleryState, type GalleryPicture } from "./galleryState";
import { sceneState } from "./sceneState";
import { state } from "./state";

/** Whether the last switch found no readable image: said in the window and in the log once, until one can be read. */
let nothingReadable = false;

/** Counts the loads: a newer load, another folder and leaving the gallery make the result of an older one worthless. */
let generation = 0;

/** The index the running load of the shown image began with, null when none runs. */
let loadingFrom: number | null = null;

/** The newest load of a shown image (it stays here when it is done), null after a reset. */
let newestLoad: Promise<void> | null = null;

/** What the scene holds: null when it has to be drawn (again). */
let drawn: { readonly scene: CanvasRenderingContext2D; readonly picture: GalleryPicture | null } | null =
  null;

/** Show the selected gallery folder in the UI (label text, tooltip, stored path) and clear any
 *  earlier folder error; a folder without images is one.
 *  @param folder the absolute folder path
 *  @param files its images, when it could be read */
export function showGalleryFolder(folder: string, files?: readonly string[]): void {
  galleryFolderLabel.textContent = folder;
  galleryFolderLabel.title = folder;
  galleryFolderLabel.dataset.path = folder;
  galleryStatus.textContent = files?.length === 0 ? t("gallery.empty") : "";
  nothingReadable = false;
}

/** Tell the user in red below the folder path that the folder cannot be used (an empty text clears it).
 *  @param message the user-facing explanation */
export function showGalleryError(message: string): void {
  galleryStatus.textContent = message;
}

/** Forget the current/preloaded images, also those that are still loading: for a new file list, and to release the
 *  memory when the gallery is left. */
export function resetGalleryPlayback(): void {
  generation++;
  loadingFrom = null;
  newestLoad = null;
  drawn = null;
  galleryState.index = -1;
  galleryState.image = null;
  forgetPreloaded();
}

/** Drop the preloaded image. */
function forgetPreloaded(): void {
  galleryState.nextImage = null;
  galleryState.nextIndex = -1;
}

/** Turn a base64 data URL into a blob. By hand, because the page's CSP forbids fetch().
 *  @param dataUrl the data URL of the main process
 *  @returns the bytes with their MIME type */
function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(",");
  const binary = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: dataUrl.slice("data:".length, dataUrl.indexOf(";")) });
}

/** Scale an image into a black canvas of the display's current frame size, with the current fit mode.
 *  @param image the image in full size
 *  @returns the picture for the display */
function scaleToFrame(image: ImageBitmap): GalleryPicture {
  const { w, h } = frameSize(state.currentOrientation);
  const cover = galleryState.cover;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  // Kept in normal memory like the scene, which is read back for the display.
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("No 2D context for the image.");
  context.fillStyle = "#000000";
  context.fillRect(0, 0, w, h);
  // An ImageBitmap is scaled down without averaging at the default quality: fine detail of a large photo would alias.
  context.imageSmoothingQuality = "high";
  const rect = fitImage(image.width, image.height, w, h, cover);
  if (rect) context.drawImage(image, rect.x, rect.y, rect.w, rect.h);
  return { canvas, cover };
}

/** Whether a picture has the current frame size of the display.
 *  @param picture the picture
 *  @returns true when it fills the scene exactly */
function hasFrameSize(picture: GalleryPicture): boolean {
  const { w, h } = frameSize(state.currentOrientation);
  return picture.canvas.width === w && picture.canvas.height === h;
}

/** Load the gallery image at `index` (data URL via IPC) and scale it for the display.
 *  @param index index into the current gallery file list
 *  @returns the scaled picture, or null when out of range or the read fails */
export async function loadGalleryImage(index: number): Promise<GalleryPicture | null> {
  const file = galleryState.files[index];
  if (file === undefined) return null;
  try {
    const dataUrl = await gallery.readImage(file);
    if (!dataUrl) return null;
    const image = await createImageBitmap(dataUrlToBlob(dataUrl));
    try {
      return scaleToFrame(image);
    } finally {
      image.close();
    }
  } catch (error) {
    if (!galleryState.loadFailedLogged) {
      galleryState.loadFailedLogged = true;
      logger.error(`Image could not be loaded: ${ipcErrorMessage(error)}`);
    }
    return null;
  }
}

/** How many files one switch tries: in a folder that is gone, every file fails. The next switch goes on behind them. */
const MAX_TRIES = 10;

/** Tell the user and the log when images cannot be read any more, and take it back when they can.
 *  @param tried how many files failed, 0 when an image is shown */
function noteReadable(tried: number): void {
  const failed = tried > 0;
  if (failed === nothingReadable) return;
  nothingReadable = failed;
  showGalleryError(failed ? t("gallery.noneReadable") : "");
  if (failed)
    logger.error(
      `Gallery: none of ${tried} images could be read (${galleryState.files.length} in the folder).`,
    );
}

/** Show the first readable image from `start` on, draw it and preload the one after it. Does nothing more once a newer
 *  load, another folder or leaving the gallery replaced this one.
 *  @param start index of the image to try first
 *  @param own the generation of this load
 *  @param keepShown whether the shown image stays when none of the tried files can be read */
async function showReadableImage(start: number, own: number, keepShown: boolean): Promise<void> {
  const files = galleryState.files;
  const tries = Math.min(files.length, MAX_TRIES);
  let picture: GalleryPicture | null = null;
  let index = start;
  for (let step = 0; step < tries && !picture; step++) {
    index = (start + step) % files.length;
    picture = await loadGalleryImage(index);
    if (own !== generation) return;
  }
  loadingFrom = null;
  galleryState.index = index;
  if (picture || !keepShown) galleryState.image = picture;
  noteReadable(picture ? 0 : tries);
  drawGalleryImage();
  preloadFollowing();
}

/** Load the shown image, in place of a load that is still running.
 *  @param start index of the image to try first
 *  @param keepShown whether the shown image stays when none of the tried files can be read
 *  @returns a promise that resolves when the image is drawn: by this load, or by a newer one that replaced it */
async function startLoad(start: number, keepShown: boolean): Promise<void> {
  loadingFrom = start;
  forgetPreloaded();
  newestLoad = showReadableImage(start, ++generation, keepShown);
  let awaited: Promise<void> | null = null;
  for (;;) {
    const load: Promise<void> | null = newestLoad;
    if (!load || load === awaited) return;
    awaited = load;
    await load;
  }
}

/** Load the image after the shown one in the background. */
function preloadFollowing(): void {
  const count = galleryState.files.length;
  if (count < 2) return;
  const own = generation;
  const following = (galleryState.index + 1) % count;
  void loadGalleryImage(following).then((picture) => {
    if (!picture || own !== generation) return;
    galleryState.nextImage = picture;
    galleryState.nextIndex = following;
  });
}

/** Advance the gallery: swap to the preloaded next image (or load it now, skipping files that cannot be read) and
 *  start preloading the one after, so the screen never shows a black gap. */
export async function advanceGallery(): Promise<void> {
  // Reading slow or broken files can take longer than the time per image.
  if (galleryState.files.length === 0 || loadingFrom !== null) return;
  const nextIndex = (galleryState.index + 1) % galleryState.files.length;
  const next = galleryState.nextImage;
  // The display can have got another size since the image was preloaded.
  if (
    next &&
    galleryState.nextIndex === nextIndex &&
    hasFrameSize(next) &&
    next.cover === galleryState.cover
  ) {
    galleryState.index = nextIndex;
    galleryState.image = next;
    noteReadable(0);
    forgetPreloaded();
    preloadFollowing();
    return;
  }
  await startLoad(nextIndex, true);
}

/** Bring the current gallery image into the scene and the preview, and mark the frame as changed for the render loop.
 *  Costs nothing when both hold it already. */
export function drawGalleryImage(): void {
  const scene = sceneState.context;
  // A caller can come back from a load after the gallery was left: the scene belongs to another source then.
  if (state.screenMode !== "gallery" || !scene) return;
  const picture = galleryState.image;
  // Until the image for this scene is loaded, the display keeps what it shows.
  if (picture ? !hasFrameSize(picture) : loadingFrom !== null) return;

  if (drawn?.scene === scene && drawn.picture === picture) return;
  if (picture) {
    scene.drawImage(picture.canvas, 0, 0);
  } else {
    const { w, h } = frameSize(state.currentOrientation);
    scene.fillStyle = "#000000";
    scene.fillRect(0, 0, w, h);
  }
  drawn = { scene, picture };
  sceneState.frameDirty = true;
  drawPreview();
}

/** Load the shown image again after the fit mode changed; it stays until the new picture is ready.
 *  @returns a promise that resolves when the new picture is drawn */
export async function refitGallery(): Promise<void> {
  if (galleryState.files.length === 0) return;
  await startLoad(loadingFrom ?? Math.max(galleryState.index, 0), true);
}

/** (Re)initialize the gallery scene, load the image for it and preload the next one. An image that is shown already
 *  (another orientation, a new connection) is loaded again, otherwise the gallery starts with the first one. */
export async function prepareGallery(): Promise<void> {
  prepareWebsiteScene();
  // The scene is only black now: nothing goes to the display before the image is drawn.
  drawn = null;
  sceneState.frameDirty = false;
  galleryState.loadFailedLogged = false;
  if (galleryState.files.length === 0) {
    drawGalleryImage();
    return;
  }
  galleryState.lastSwitchAt = performance.now();
  await startLoad(loadingFrom ?? (galleryState.image ? galleryState.index : 0), false);
}
