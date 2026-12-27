/** What the form of the gallery may send and when it is valid. */

import type { AppSettings } from "../../../../src/shared/settings";
import { formCheck, type FormCheck, pick } from "../../../../src/sourcekit/form/check";

/**
 * Check the form. Whether the folder can be read is the server's to say.
 * @param draft the settings of the controls
 * @param folder the typed folder
 * @returns what to send, or the text of the wrong field
 */
export function checkGallery(draft: AppSettings, folder: string): FormCheck {
  const galleryFolder = folder.trim();
  const usable = galleryFolder !== "" && !galleryFolder.includes("\0");
  return formCheck(
    { galleryFolder: usable ? null : "gallery.readFailed" },
    { galleryFolder, ...pick(draft, ["galleryDurationSec", "galleryCover"]) },
  );
}
