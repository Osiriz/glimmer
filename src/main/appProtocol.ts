/**
 * The app's own pages under `glimmer://app/…` instead of `file://` (D115). A page loaded from `file://` may read more than
 * a website could and shares its origin with every other file; this scheme only hands out the pages of the app, and
 * each session only its own: the main window cannot open a card page and a card page cannot open the main window's.
 */

import { protocol, session } from "electron";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { APP_DIR, APP_HOST, APP_SCHEME, TEMPLATE_PARTITION } from "./appInfo";

/** What is handed out, by file extension. */
const CONTENT_TYPES: ReadonlyMap<string, string> = new Map([
  ["html", "text/html; charset=utf-8"],
  ["css", "text/css; charset=utf-8"],
  ["js", "text/javascript; charset=utf-8"],
  // Only in a development build: a packaged one has no source maps.
  ["map", "application/json; charset=utf-8"],
]);

/** A folder, for a card also its own folder below, and a file: no dots or escapes that could lead anywhere else. */
const PAGE_PATH = /^\/([A-Za-z]+)(?:\/[A-Za-z]+)?\/[A-Za-z]+(?:\.js)?\.([a-z]+)$/;

/**
 * Find the file behind an address.
 * @param address the requested address
 * @param folders the folders of the app the session may open
 * @returns its path and content type, or null when there is nothing to hand out
 */
export function findAppFile(
  address: string,
  folders: readonly string[],
): { readonly file: string; readonly type: string } | null {
  const url = URL.parse(address);
  if (url?.protocol !== `${APP_SCHEME}:` || url.host !== APP_HOST) return null;
  const [, folder = "", extension = ""] = PAGE_PATH.exec(url.pathname) ?? [];
  const type = CONTENT_TYPES.get(extension);
  if (type === undefined || !folders.includes(folder)) return null;
  return { file: path.join(APP_DIR, ...url.pathname.split("/")), type };
}

/**
 * Hand out the pages of some folders in one session.
 * @param target the session
 * @param folders the folders of the app it may open
 */
function serve(target: Electron.Session, folders: readonly string[]): void {
  target.protocol.handle(APP_SCHEME, async (request) => {
    const found = findAppFile(request.url, folders);
    if (found === null) return new Response(null, { status: 404 });
    try {
      // Electron's fs also reads from the app archive.
      return new Response(new Uint8Array(await fs.readFile(found.file)), {
        headers: { "content-type": found.type, "x-content-type-options": "nosniff" },
      });
    } catch {
      return new Response(null, { status: 404 });
    }
  });
}

/** Make the scheme a real origin with storage and access to the displays. Must run before the app is ready, and once. */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: APP_SCHEME, privileges: { standard: true, secure: true } },
  ]);
}

/**
 * Hand out the pages, once the app is ready. The session of the embedded website gets none: there the scheme does not
 * exist.
 */
export function serveAppPages(): void {
  serve(session.defaultSession, ["renderer", "setupFrame"]);
  serve(session.fromPartition(TEMPLATE_PARTITION), ["templates"]);
}
