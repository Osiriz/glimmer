/**
 * Image gallery mode: iterate images from a user-selected folder and draw them
 * onto the scene canvas (cover/contain scaling) for the smart screen display.
 */

import { canvas, gallery, galleryFolderLabel, galleryStatus, logger } from "./elements";
import { fitImage } from "../shared/content/galleryLogic";
import { frameSize, prepareWebsiteScene } from "./scene";
import { state } from "./state";

/** Show the selected gallery folder in the UI (label text, tooltip, stored path) and clear any
 *  earlier folder error.
 *  @param folder the absolute folder path */
export function showGalleryFolder(folder: string): void {
  galleryFolderLabel.textContent = folder;
  galleryFolderLabel.title = folder;
  galleryFolderLabel.dataset.path = folder;
  galleryStatus.textContent = "";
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
      logger.error(`Image could not be loaded: ${error}`);
    }
    return null;
  }
}

/** Advance the gallery: swap to the preloaded next image (or load it now) and
 *  start preloading the one after, so the screen never shows a black gap. */
export async function advanceGallery(): Promise<void> {
  if (state.galleryFiles.length === 0) return;
  const nextIndex = (state.galleryIndex + 1) % state.galleryFiles.length;
  state.galleryIndex = nextIndex;
  if (state.galleryNextImage && state.galleryNextIndex === nextIndex) {
    state.galleryImage = state.galleryNextImage;
  } else {
    state.galleryImage = await loadGalleryImage(nextIndex);
  }
  state.galleryNextImage = null;
  state.galleryNextIndex = -1;
  // Preload the following image in the background.
  const afterNext = (nextIndex + 1) % state.galleryFiles.length;
  void loadGalleryImage(afterNext).then((img) => {
    if (img) {
      state.galleryNextImage = img;
      state.galleryNextIndex = afterNext;
    }
  });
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
  state.galleryImage = await loadGalleryImage(0);
  state.galleryNextImage = null;
  state.galleryNextIndex = -1;
  if (state.galleryFiles.length > 1) {
    void loadGalleryImage(1).then((img) => {
      if (img) {
        state.galleryNextImage = img;
        state.galleryNextIndex = 1;
      }
    });
  }
}
