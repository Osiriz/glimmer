/** Image-gallery controls: folder picker, switch interval and fit mode. */

import { t } from "../../shared/i18n/translate";
import { GalleryFolderSchema } from "../../shared/ipc";
import { btnGalleryPick, gallery, galleryCoverCheckbox, galleryDurationSelect, logger } from "../elements";
import {
  prepareGallery,
  refitGallery,
  resetGalleryPlayback,
  showGalleryError,
  showGalleryFolder,
} from "../gallery";
import { ipcErrorMessage } from "../ipcErrors";
import { renderDiff, resetPixelDiff } from "../scene";
import { saveSettings, showRefreshRate } from "../settings";
import { galleryState } from "../galleryState";
import { state } from "../state";

/** Wire the gallery controls. */
export function wireGalleryControls(): void {
  btnGalleryPick.addEventListener("click", async () => {
    try {
      const raw = await gallery.pickFolder();
      if (raw === null) return; // cancelled
      const result = GalleryFolderSchema.parse(raw);
      galleryState.files = result.files;
      resetGalleryPlayback();
      showGalleryFolder(result.folder, result.files);
      saveSettings();
      logger.info(`Folder selected (${result.files.length} images).`);
      if (state.screenMode === "gallery") {
        await prepareGallery();
        resetPixelDiff();
        if (state.lcd) renderDiff();
      }
    } catch (error) {
      showGalleryError(t("gallery.readFailed"));
      logger.error(`Folder could not be read: ${ipcErrorMessage(error)}`);
    }
  });

  galleryDurationSelect.addEventListener("change", () => {
    galleryState.durationMs = Number(galleryDurationSelect.value) * 1000;
    showRefreshRate();
    saveSettings();
    logger.info(`Switch interval set to ${galleryDurationSelect.value}s.`);
  });

  galleryCoverCheckbox.addEventListener("change", () => {
    galleryState.cover = galleryCoverCheckbox.checked;
    saveSettings();
    logger.info(
      `Image scaling: ${galleryState.cover ? "cover (fills the screen, overflow is cropped)" : "contain (whole image visible)"}.`,
    );
    // The render loop sends the new picture once it is drawn.
    if (state.screenMode === "gallery") void refitGallery();
  });
}
