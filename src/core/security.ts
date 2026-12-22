/**
 * Pure validation and authorization helpers that the app and the Docker variant share: website addresses, picture
 * paths, the page an IPC message comes from, and texts for the log.
 *
 * The IPC handlers are the only trust boundary between the (isolated) pages and privileged operations, so every
 * handler validates its payload and authorizes its sender through these helpers.
 */

import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { redactPaths as maskPaths } from "../shared/diagnostics/redactPaths";

/** The parts of an IPC sender frame (Electron WebFrameMain) the frame check
 *  needs; a structural type keeps this module Electron-free for tests. */
export interface SenderFrameLike {
  readonly url: string;
  readonly parent: unknown;
}

/** True when the IPC message comes from the top-level frame of the app's own
 *  renderer page. Checking the webContents alone is not enough: if that
 *  webContents navigates elsewhere (e.g. a file dropped onto the window), the
 *  foreign page inherits the preload bridges and the same webContents.
 *  @param frame the IPC event's senderFrame (null when already destroyed)
 *  @param expectedFile absolute path of the renderer's index.html
 *  @param platform the OS platform (Windows paths compare case-insensitively)
 *  @returns true when the frame is the main frame showing expectedFile */
export function isTrustedRendererFrame(
  frame: SenderFrameLike | null,
  expectedFile: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (!frame || frame.parent !== null) return false;
  let filePath: string;
  try {
    const url = new URL(frame.url);
    if (url.protocol !== "file:") return false;
    filePath = fileURLToPath(url);
  } catch {
    return false;
  }
  const actual = path.resolve(filePath);
  const expected = path.resolve(expectedFile);
  return platform === "win32" ? actual.toLowerCase() === expected.toLowerCase() : actual === expected;
}

/** True when the embedded website may navigate (or be redirected) to `url`:
 *  only http/https, never file:, custom schemes or malformed URLs.
 *  @param url the navigation/redirect target
 *  @returns true when the navigation may proceed */
export function isAllowedWebsiteNavigation(url: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

/** Validate a user-supplied website URL (http/https only, no credentials,
 *  bounded length).
 *  @param value the raw IPC payload
 *  @returns the normalized URL string
 *  @throws Error with a user-facing message when the URL is invalid */
export function validateWebsiteUrl(value: unknown): string {
  if (typeof value !== "string" || value.length > 2048) {
    throw new Error("Please enter a valid website URL.");
  }
  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch {
    throw new Error("Please enter a complete URL such as https://example.com.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Only websites using http:// or https:// are supported.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Credentials must not be part of the URL.");
  }
  return parsed.href;
}

/** Ensure a resolved filesystem path stays inside a sandbox root. Both sides
 *  must already be realpath-resolved so symlinks/junctions cannot escape.
 *  @param target the realpath-resolved target path to check
 *  @param root the realpath-resolved sandbox root directory
 *  @throws Error when the target is outside the root */
export function assertPathWithinRoot(target: string, root: string): void {
  const rootPrefix = root.endsWith("/") || root.endsWith("\\") ? root : `${root}${path.sep}`;
  if (!target.startsWith(rootPrefix)) {
    throw new Error("Access outside the selected folder denied.");
  }
}

/** Upper bound for one gallery image read (the file is base64-encoded into
 *  memory and sent over IPC). */
export const MAX_GALLERY_IMAGE_BYTES = 50 * 1024 * 1024;

/** True for Windows UNC / device paths (`\\server\share`, `//server/share`,
 *  `\\?\...`). Opening those from a renderer-supplied value would trigger SMB
 *  access to arbitrary hosts (NTLM credential leak).
 *  @param value the path to inspect
 *  @returns true when the path starts with two (back)slashes */
export function isUncPath(value: string): boolean {
  return /^[\\/]{2}/.test(value);
}

/** Compare two filesystem paths after resolving them; Windows compares
 *  case-insensitively.
 *  @param a the first path
 *  @param b the second path
 *  @param platform the OS platform
 *  @returns true when both denote the same location */
export function isSamePath(a: string, b: string, platform: NodeJS.Platform = process.platform): boolean {
  const ra = path.resolve(a);
  const rb = path.resolve(b);
  return platform === "win32" ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}

/** Read the persisted, user-confirmed gallery folder from its JSON payload.
 *  @param raw the parsed JSON (unvalidated)
 *  @returns the folder path, or null when the payload is missing or invalid */
export function parseTrustedGalleryState(raw: unknown): string | null {
  if (typeof raw !== "object" || raw === null) return null;
  const folder = (raw as { folder?: unknown }).folder;
  if (typeof folder !== "string" || folder.length === 0 || folder.length > 4096) return null;
  return folder;
}

/** Ensure a gallery read targets a regular image file of bounded size.
 *  @param filePath the realpath-resolved file path
 *  @param stat the file's type and size
 *  @param stat.isFile whether the path is a regular file
 *  @param stat.size the file size in bytes
 *  @param allowedExts lower-case extensions (with dot) that may be read
 *  @throws Error when the file is not an allowed image or too large */
export function assertGalleryImage(
  filePath: string,
  stat: { isFile: boolean; size: number },
  allowedExts: ReadonlySet<string>,
): void {
  if (!allowedExts.has(path.extname(filePath).toLowerCase())) {
    throw new Error("Only image files can be read.");
  }
  if (!stat.isFile) throw new Error("Not a regular image file.");
  if (stat.size > MAX_GALLERY_IMAGE_BYTES) {
    throw new Error(`Image too large (max. ${MAX_GALLERY_IMAGE_BYTES / 1024 / 1024} MB).`);
  }
}

/** Reduce a URL to its scheme for logging. The full URL may carry tokens (an
 *  OAuth redirect) or a local user name (a dropped `file://` path).
 *  @param url the raw URL text
 *  @returns the scheme including the colon (`https:`), or `invalid` when unparsable */
export function urlScheme(url: string): string {
  try {
    return new URL(url).protocol;
  } catch {
    return "invalid";
  }
}

/** Reduce an error to a log-safe code. Filesystem errors embed the full path
 *  (and with it the user name) in their message, so only the code is kept.
 *  @param error the caught value
 *  @returns the `code` property when it is a string, else `unknown` */
export function errorCode(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    const { code } = error;
    if (typeof code === "string" && /^[A-Z0-9_]{1,40}$/.test(code)) return code;
  }
  return "unknown";
}

/**
 * Mask filesystem paths in a text for the log. The home folder goes first: a user name with a space would otherwise
 * end the path at the space and leave the rest of the name in the text.
 * @param message the raw text
 * @param home the home folder of the user
 * @returns the text without the home folder and with paths masked
 */
export function redactPaths(message: string, home = os.homedir()): string {
  // A root folder ("/", "C:\\") names nobody, and replacing it would tear every path apart.
  if (path.dirname(home) === home || home === "") return maskPaths(message);
  const forward = home.replaceAll("\\", "/");
  const spellings = [home, forward, encodeURI(forward)];
  return maskPaths(spellings.reduce((text, spelling) => text.replaceAll(spelling, "<home>"), message));
}
