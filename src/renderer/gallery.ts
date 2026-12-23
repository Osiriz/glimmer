/**
 * Image gallery mode: iterate images from a user-selected folder and draw them
 * onto the scene canvas (cover/contain scaling) for the smart screen display.
 */

import { t } from "../shared/i18n/translate";
import { canvas, gallery, galleryFolderLabel, galleryStatus, logger } from "./elements";
import { fitImage } from "../shared/content/galleryLogic";
import { ipcErrorMessage } from "./ipcErrors";
import { frameSize, prepareWebsiteScene } from "./scene";
import { state } from "./state";

/** Whether the last switch found no readable image: said in the window and in the log once, until one can be read. */
let nothingReadable = false;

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

/** Forget the current/preloaded images so playback restarts with a new file list. */
export function resetGalleryPlayback(): void {
  state.galleryIndex = -1;
  state.galleryImage = null;
  state.galleryNextImage = null;
  state.galleryNextIndex = -1;
}

/** Load the gallery image at `index` (data URL via IPC) into a fresh image.
 *  @param index index into the current gallery file list
 *  @returns the decoded image, or null when out of range or the read fails */
export async function loadGalleryImage(index: number): Promise<HTMLImageElement | null> {
  if (index < 0 || index >= state.galleryFiles.length) return null;
  try {
    const dataUrl = await gallery.readImage(state.galleryFiles[index]!);
    if (!dataUrl) return null;
    const img = new Image();
    img.src = dataUrl;
    await img.decode();
    return img;
  } catch (error) {
    if (!state.galleryLoadFailedLogged) {
      state.galleryLoadFailedLogged = true;
      logger.error(`Image could not be loaded: ${ipcErrorMessage(error)}`);
    }
    return null;
  }
}

/** How many files one switch tries: in a folder that is gone, every file fails. The next switch goes on behind them. */
const MAX_TRIES = 10;

/** The file list a switch is running for: reading slow or broken files can take longer than the time per image. */
let advancing: readonly string[] | null = null;

/** Tell the user and the log when images cannot be read any more, and take it back when they can.
 *  @param tried how many files failed, 0 when an image is shown */
function noteReadable(tried: number): void {
  const failed = tried > 0;
  if (failed === nothingReadable) return;
  nothingReadable = failed;
  showGalleryError(failed ? t("gallery.noneReadable") : "");
  if (failed)
    logger.error(
      `Gallery: none of ${tried} images could be read (${state.galleryFiles.length} in the folder).`,
    );
}

/** Show the first readable image from `start` on; the shown one stays when none can be read.
 *  @param start index of the image to try first
 *  @returns "none" when none of the tried files can be read, "replaced" when the list changed meanwhile (the new one has its own start) */
async function showReadableImage(start: number): Promise<"shown" | "none" | "replaced"> {
  const files = state.galleryFiles;
  const tries = Math.min(files.length, MAX_TRIES);
  for (let step = 0; step < tries; step++) {
    const index = (start + step) % files.length;
    const image = await loadGalleryImage(index);
    if (state.galleryFiles !== files) return "replaced";
    if (image) {
      state.galleryIndex = index;
      state.galleryImage = image;
      noteReadable(0);
      return "shown";
    }
  }
  state.galleryIndex = (start + tries - 1) % files.length;
  noteReadable(tries);
  return "none";
}

/** Load the image after the shown one in the background. */
function preloadFollowing(): void {
  const files = state.galleryFiles;
  const following = (state.galleryIndex + 1) % files.length;
  void loadGalleryImage(following).then((img) => {
    // A picture of the folder before must not appear in the new one.
    if (img && state.galleryFiles === files) {
      state.galleryNextImage = img;
      state.galleryNextIndex = following;
    }
  });
}

/** Advance the gallery: swap to the preloaded next image (or load it now, skipping files that cannot be read) and
 *  start preloading the one after, so the screen never shows a black gap. */
export async function advanceGallery(): Promise<void> {
  const files = state.galleryFiles;
  if (files.length === 0 || advancing === files) return;
  const nextIndex = (state.galleryIndex + 1) % files.length;
  if (state.galleryNextImage && state.galleryNextIndex === nextIndex) {
    state.galleryIndex = nextIndex;
    state.galleryImage = state.galleryNextImage;
    noteReadable(0);
  } else {
    advancing = files;
    const outcome = await showReadableImage(nextIndex);
    if (outcome === "replaced") return;
    advancing = null;
  }
  state.galleryNextImage = null;
  state.galleryNextIndex = -1;
  preloadFollowing();
}

/** Draw the current gallery image onto the scene canvas. With `galleryCover`
 *  the image fills the whole display (overflow cropped, like object-fit: cover);
 *  otherwise it is contain-fit (whole image visible, letterbox). */
export function drawGalleryImage(): void {
  const { w, h } = frameSize(state.currentOrientation);
  const sc = state.sceneCtx!;
  sc.fillStyle = "#000000";
  sc.fillRect(0, 0, w, h);

  if (state.galleryImage) {
    const rect = fitImage(
      state.galleryImage.naturalWidth,
      state.galleryImage.naturalHeight,
      w,
      h,
      state.galleryCover,
    );
    if (rect) sc.drawImage(state.galleryImage, rect.x, rect.y, rect.w, rect.h);
  }
  if (!document.hidden)
    canvas.getContext("2d", { willReadFrequently: true })!.drawImage(state.sceneCanvas!, 0, 0);
}

/** (Re)initialize the gallery scene and preload the first images. */
export async function prepareGallery(): Promise<void> {
  prepareWebsiteScene();
  state.galleryLoadFailedLogged = false;
  if (state.galleryFiles.length === 0) return;
  state.galleryIndex = 0;
  state.galleryLastSwitchAt = performance.now();
  const outcome = await showReadableImage(0);
  if (outcome === "replaced") return;
  // The picture of another folder must not stay.
  if (outcome === "none") state.galleryImage = null;
  state.galleryNextImage = null;
  state.galleryNextIndex = -1;
  if (state.galleryFiles.length > 1) preloadFollowing();
}
