/**
 * The image gallery on the server: the images of one folder, one after the other, on a
 * card page in headless Chromium (`pages/gallery`). The exe's own access rules (`GalleryAccess`: only image files,
 * bounded size, real paths inside the folder) read the files; on top of them the server reads only folders under
 * the allowed roots (`/data` and `/media` in the image), because the settings of the page can be changed
 * by everybody who knows its PIN and the container's file system is not the user's to browse.
 *
 * The folder is scanned once per start of the source, like the exe does after a pick. A folder or a path outside the
 * roots is refused with an error that names no path.
 */

import * as path from "node:path";
import * as z from "zod";
import { GalleryAccess } from "../../../src/core/gallery";
import type { GalleryFileSystem } from "../../../src/core/gallery";
import { errorCode, isUncPath } from "../../../src/core/security";
import { GALLERY_MAX_TRIES } from "../../../src/shared/content/galleryLogic";
import type { AppSettings } from "../../../src/shared/settings";
import type { CardBrowser } from "../render/chromiumCardHost";
import { createCardView } from "./cardView";
import type { CardViewOptions } from "./cardView";
import type { ManagedSource } from "./sourceManager";

/** The card of the gallery page: one image as a data URL (at most 50 MB as a file, 70 MB as text) and its scaling. */
export const GalleryCardSchema = z.object({
  src: z.string().startsWith("data:image/").max(70_000_000),
  cover: z.boolean(),
});

/** What the gallery needs. */
export interface GallerySourceOptions {
  readonly browser: CardBrowser;
  /** The folder of the built card pages (`dist/templates`). */
  readonly templatesDir: string;
  readonly display: CardViewOptions["display"];
  readonly log: CardViewOptions["log"] & { info(message: string): void };
  readonly fs: GalleryFileSystem;
  /** The folders the gallery may read from (a gallery folder must be one of them or below one). */
  readonly roots: readonly string[];
}

/**
 * Whether a path lies in or below a folder.
 * @param target the path (a real path)
 * @param root the folder (a real path)
 * @returns true when `target` is `root` or inside it
 */
function isWithin(target: string, root: string): boolean {
  const relative = path.relative(root, target);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

/**
 * Whether a folder lies under one of the allowed roots, judged by real paths (a link inside a root that points
 * elsewhere does not count).
 * @param fs the file system
 * @param folder the folder from the settings
 * @param roots the allowed roots
 * @returns true when the folder is allowed
 */
export async function isAllowedGalleryFolder(
  fs: Pick<GalleryFileSystem, "realpath">,
  folder: string,
  roots: readonly string[],
): Promise<boolean> {
  if (!path.isAbsolute(folder) || isUncPath(folder)) return false;
  let real: string;
  try {
    real = await fs.realpath(folder);
  } catch {
    return false;
  }
  for (const root of roots) {
    try {
      if (isWithin(real, await fs.realpath(root))) return true;
    } catch {
      // A root that does not exist in this container allows nothing.
    }
  }
  return false;
}

/**
 * Make the gallery source.
 * @param options the browser, the page, the display, the file system and the allowed roots
 * @returns the source
 */
export function createGallerySource(options: GallerySourceOptions): ManagedSource {
  const { host, feed } = createCardView({
    browser: options.browser,
    indexPath: path.join(options.templatesDir, "gallery", "index.html"),
    cardSchema: GalleryCardSchema,
    display: options.display,
    log: options.log,
  });
  let shown = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  // Bumped by every hide: a read that was running meanwhile ends quietly.
  let generation = 0;
  let loadFailedLogged = false;

  /**
   * Show the next image that can be read, starting at an index.
   * @param access the folder's access rules
   * @param files the images of the folder
   * @param start the index to try first
   * @param tries how many images to try at most
   * @param cover whether the image fills the display
   * @param mine the generation this belongs to
   * @returns the index of the last image that was tried, and whether it is shown: not when none could be read or the
   *   source was hidden meanwhile
   */
  const present = async (
    access: GalleryAccess,
    files: readonly string[],
    start: number,
    tries: number,
    cover: boolean,
    mine: number,
  ): Promise<{ readonly index: number; readonly shown: boolean }> => {
    let index = start;
    for (let step = 0; step < tries; step++) {
      index = (start + step) % files.length;
      try {
        const src = await access.readImage(files[index] as string);
        if (mine !== generation) return { index, shown: false };
        host.sendCard({ src, cover });
        return { index, shown: true };
      } catch (error) {
        if (!loadFailedLogged) {
          loadFailedLogged = true;
          options.log.warn(`An image of the gallery could not be read (${errorCode(error)}); it is skipped.`);
        }
      }
    }
    return { index, shown: false };
  };

  /**
   * Arm the timer of the next image.
   * @param access the folder's access rules
   * @param files the images of the folder
   * @param last the index of the last image that was tried
   * @param settings the settings (the time per image and the scaling)
   * @param mine the generation this belongs to
   */
  const schedule = (
    access: GalleryAccess,
    files: readonly string[],
    last: number,
    settings: AppSettings,
    mine: number,
  ): void => {
    timer = setTimeout(() => {
      void (async () => {
        const tries = Math.min(files.length, GALLERY_MAX_TRIES);
        const next = await present(access, files, last + 1, tries, settings.galleryCover, mine);
        if (mine !== generation) return;
        schedule(access, files, next.index, settings, mine);
      })();
    }, settings.galleryDurationSec * 1000);
  };

  const hide = async (): Promise<void> => {
    if (!shown) return;
    shown = false;
    generation++;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    host.close();
    await feed.idle();
  };

  return {
    show: async (settings) => {
      const folder = settings.galleryFolder.trim();
      if (folder === "") throw new Error("No gallery folder is chosen.");
      if (!(await isAllowedGalleryFolder(options.fs, folder, options.roots))) {
        throw new Error("The gallery folder is not under an allowed folder.");
      }
      const access = new GalleryAccess({ fs: options.fs, stateFile: "", log: options.log });
      let files: string[];
      try {
        files = (await access.scan(folder)).files;
      } catch (error) {
        // The system's message names the path.
        throw new Error("The gallery folder could not be read.", { cause: error });
      }
      if (files.length === 0) throw new Error("The gallery folder has no images.");
      shown = true;
      const mine = ++generation;
      loadFailedLogged = false;
      try {
        await host.open();
        // The manager runs a hide only after a show has ended, so the source is still the same here.
        // All of them: a gallery that finds nothing does not start.
        const first = await present(access, files, 0, files.length, settings.galleryCover, mine);
        if (mine !== generation) return;
        if (!first.shown) throw new Error("No image of the gallery folder could be read.");
        schedule(access, files, first.index, settings, mine);
      } catch (error) {
        await hide();
        throw error;
      }
      options.log.info("Gallery started.");
    },
    hide,
    shutdown: hide,
    usableModes: async (settings) => (settings.galleryFolder.trim() === "" ? [] : ["gallery"]),
  };
}
