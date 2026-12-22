/**
 * Access rules of the image gallery: which folder the user confirmed, which
 * files below it may be read. Electron-free; the IPC wiring is in
 * galleryIpc.ts.
 *
 * Trust model: the renderer never decides which folder is readable. Only a
 * folder the user picked in the native dialog becomes the sandbox root, and it
 * is persisted here so a restored setting cannot widen the sandbox either.
 */

import * as path from "node:path";
import {
  assertGalleryImage,
  assertPathWithinRoot,
  errorCode,
  isSamePath,
  isUncPath,
  parseTrustedGalleryState,
} from "./security";

/** Image extensions the gallery accepts. */
export const GALLERY_IMAGE_EXTS: ReadonlySet<string> = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".gif",
  ".bmp",
  ".webp",
]);

/**
 * Read the first `size` bytes of an opened image.
 * @param handle the opened file
 * @param size the size checked before (the most that is read)
 * @returns the bytes read (fewer when the file shrank meanwhile)
 * @throws Error wrapping the read error
 */
async function readAll(handle: GalleryFileHandle, size: number): Promise<Buffer> {
  try {
    const buffer = Buffer.alloc(size);
    const { bytesRead } = await handle.read(buffer, 0, size, 0);
    return buffer.subarray(0, bytesRead);
  } catch (error) {
    throw new Error(`Image could not be read: ${error}`, { cause: error });
  }
}

/**
 * MIME type of an accepted image extension (all are `image/<extension>` except `.jpg`).
 * @param extension a lower-case extension from GALLERY_IMAGE_EXTS, with the dot
 * @returns the MIME type
 */
function mimeType(extension: string): string {
  return `image/${extension === ".jpg" ? "jpeg" : extension.slice(1)}`;
}

/** The file-system calls the gallery needs (`node:fs/promises` satisfies it). */
export interface GalleryFileSystem {
  readdir(folder: string): Promise<string[]>;
  realpath(target: string): Promise<string>;
  stat(target: string): Promise<{ isFile(): boolean; isDirectory(): boolean; size: number }>;
  readFile(target: string): Promise<Buffer>;
  readFile(target: string, encoding: "utf8"): Promise<string>;
  writeFile(target: string, data: string, encoding: "utf8"): Promise<void>;
  open(target: string, flags: "r"): Promise<GalleryFileHandle>;
}

/** An opened image file: its size is checked and read through the same handle. */
export interface GalleryFileHandle {
  stat(): Promise<{ isFile(): boolean; size: number }>;
  read(buffer: Buffer, offset: number, length: number, position: number): Promise<{ bytesRead: number }>;
  close(): Promise<void>;
}

/** Dependencies of the gallery access rules. */
export interface GalleryAccessOptions {
  readonly fs: GalleryFileSystem;
  /** File that stores the user-confirmed folder. */
  readonly stateFile: string;
  /** Log sink for the best-effort persistence. */
  readonly log: { warn(message: string): void };
}

/** A scanned folder: its path and the image files in natural order. */
export interface ScannedFolder {
  readonly folder: string;
  readonly files: string[];
}

/** Holds the gallery sandbox root and the user-confirmed folder. */
export class GalleryAccess {
  private root = "";
  private trusted: string | null = null;
  private readonly options: GalleryAccessOptions;

  /** @param options the file system, state file and log sink */
  constructor(options: GalleryAccessOptions) {
    this.options = options;
  }

  /**
   * Scan a folder for image files (natural sort) and make its real path the
   * sandbox root, so symlinks or junctions inside it cannot escape.
   * @param folder the folder to scan
   * @returns the folder path and the sorted list of image file paths
   */
  async scan(folder: string): Promise<ScannedFolder> {
    const names = await this.options.fs.readdir(folder);
    const files = names
      .filter((name) => GALLERY_IMAGE_EXTS.has(path.extname(name).toLowerCase()))
      .toSorted((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }))
      .map((name) => path.join(folder, name));
    this.root = await this.options.fs.realpath(path.resolve(folder));
    return { folder, files };
  }

  /**
   * The user picked this folder in the native dialog: scan it and remember it
   * as the trusted folder.
   * @param folder the folder from the dialog
   * @returns the scanned folder
   * @throws Error when the folder cannot be read
   */
  async adoptPickedFolder(folder: string): Promise<ScannedFolder> {
    try {
      const scanned = await this.scan(folder);
      await this.saveTrusted(folder);
      return scanned;
    } catch (error) {
      throw new Error(`Folder could not be read: ${error}`, { cause: error });
    }
  }

  /**
   * Restore the previously picked folder (no dialog). Only the user-confirmed
   * folder is accepted; any other path from the renderer is refused.
   * @param value the folder the renderer asks for
   * @returns the scanned folder
   * @throws Error when the folder is a network path, not approved, or unavailable
   */
  async useSavedFolder(value: string): Promise<ScannedFolder> {
    if (isUncPath(value)) throw new Error("Network paths are not opened automatically.");
    // No trust on first use: a folder the user never confirmed in the dialog (no saved one yet,
    // e.g. a fresh install) is never adopted from a value the renderer sends.
    const trusted = await this.loadTrusted();
    if (trusted === null || !isSamePath(value, trusted)) {
      throw new Error("Folder not approved — please choose it again via “Choose folder…”.");
    }
    try {
      const stat = await this.options.fs.stat(value);
      if (!stat.isDirectory()) throw new Error("Not a folder.");
      return await this.scan(value);
    } catch (error) {
      throw new Error(`Saved folder unavailable: ${error}`, { cause: error });
    }
  }

  /**
   * Read one image of the confirmed folder as a data URL.
   * @param value the image path the renderer asks for
   * @returns the image as `data:<mime>;base64,...`
   * @throws Error when no folder is selected, the file lies outside it, is no image or is too large
   */
  async readImage(value: string): Promise<string> {
    const { fs } = this.options;
    if (!this.root) throw new Error("No folder selected.");
    const resolved = path.resolve(value);
    // A UNC target must be refused BEFORE it touches the disk: realpath() on
    // \\host\share would open an SMB connection (NTLM credential leak). It is
    // only fine when it lies lexically inside the (UNC) folder the user picked.
    if (isUncPath(resolved)) assertPathWithinRoot(resolved, this.root);
    // Resolve symlinks/junctions on both sides so a link inside the chosen
    // folder that points outside cannot escape the sandbox. The root was
    // realpath'ed in scan().
    const realTarget = await fs.realpath(resolved);
    assertPathWithinRoot(realTarget, this.root);
    // Only image files of bounded size: the whole file is base64-encoded in
    // memory and sent over IPC.
    // The size is checked and the bytes are read through one handle, and never more than the checked size:
    // a file that grows in between cannot slip past the limit.
    const handle = await fs.open(realTarget, "r");
    try {
      const stat = await handle.stat();
      assertGalleryImage(realTarget, { isFile: stat.isFile(), size: stat.size }, GALLERY_IMAGE_EXTS);
      const data = await readAll(handle, stat.size);
      const mime = mimeType(path.extname(realTarget).toLowerCase());
      return `data:${mime};base64,${data.toString("base64")}`;
    } finally {
      await handle.close();
    }
  }

  /** @returns the user-confirmed folder (cached after the first read), or null when none was confirmed yet */
  private async loadTrusted(): Promise<string | null> {
    if (this.trusted !== null) return this.trusted;
    try {
      this.trusted = parseTrustedGalleryState(
        JSON.parse(await this.options.fs.readFile(this.options.stateFile, "utf8")),
      );
    } catch {
      this.trusted = null;
    }
    return this.trusted;
  }

  /**
   * Persist the user-confirmed folder (best effort).
   * @param folder the folder the user picked
   */
  private async saveTrusted(folder: string): Promise<void> {
    this.trusted = folder;
    try {
      await this.options.fs.writeFile(this.options.stateFile, JSON.stringify({ folder }), "utf8");
    } catch (error) {
      this.options.log.warn(`Gallery folder could not be saved (${errorCode(error)}).`);
    }
  }
}
