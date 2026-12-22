/** The form of the gallery. Thin DOM code: the rules are in `check.ts`. */

import { type FormKit, note, type SourceForm } from "../../ui/formKit";
import { checkGallery } from "./check";

/** How long a picture may stay: ten to 120 seconds in steps of ten, like in the exe. */
const SECONDS = Array.from({ length: 12 }, (_, index) => (index + 1) * 10);

/**
 * Build the form.
 * @param kit what it is built with
 * @returns the fields and their check
 */
export function galleryForm(kit: FormKit): SourceForm {
  const folder = kit.text("galleryFolder", "gallery.folder", {
    value: kit.draft.galleryFolder,
    maxLength: 4096,
    info: { label: "gallery.folderInfoLabel", texts: ["gallery.folderInfo1"] },
  });
  return {
    nodes: [
      folder.root,
      note("web.galleryRoots"),
      kit.choice(
        "galleryDurationSec",
        "gallery.interval",
        SECONDS.map((value) => ({ value, text: `${value} s` })),
      ),
      kit.flag("galleryCover", "gallery.cover"),
    ],
    check: () => checkGallery(kit.draft, folder.input.value),
  };
}
