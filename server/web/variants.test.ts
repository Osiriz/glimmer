import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * The parts of the app's window (controls and what it shows) that the configuration page does not have, each with the
 * reason (D99). Glimmer is one app in two variants: a new one belongs on both pages. Add an entry only when it cannot work on a server or
 * makes no sense there, never to build the second half later.
 */
const APP_ONLY: Readonly<Record<string, string>> = {
  "port-select": "the container gets its display from DISPLAY_PATH",
  "btn-connect": "the server connects by itself and stays connected",
  "connect-btn-label": "belongs to btn-connect",
  "btn-orient": "the page saves the orientation as soon as it is picked",
  "website-form": "the page builds the form in web/sources/website/form.ts",
  "website-url-help": "belongs to website-url",
  "info-website-url": "belongs to website-url",
  "website-status": "the page says it in website-retry",
  "website-url": "the page builds the form in web/sources/website/form.ts",
  "website-load": "the page builds the form in web/sources/website/form.ts",
  "website-setup": "opens a window of the app; the container has no screen",
  "gallery-pick": "a folder dialog of Windows; the page takes the path as text",
  "gallery-row": "the page builds the form in web/sources/gallery/form.ts",
  "gallery-folder": "belongs to gallery-pick",
  "gallery-folder-title": "belongs to gallery-pick",
  "info-gallery-folder": "belongs to gallery-pick",
  "gallery-status": "the page says it below the form when the folder is loaded",
  "gallery-duration": "the page builds the form in web/sources/gallery/form.ts",
  "gallery-cover": "the page builds the form in web/sources/gallery/form.ts",
  "app-windows-colors": "the accent colour of Windows",
  "software-rendering": "the graphics card of the PC; the container always renders in software",
  "software-rendering-restart-btn": "belongs to software-rendering",
  "software-rendering-restart": "belongs to software-rendering",
  "info-software-rendering": "belongs to software-rendering",
  "settings-performance-title": "the section of software-rendering",
  "settings-status": "the page says it in settings-error",
  "report-open": "the log of the app; the container writes its log to the output of Docker",
  // From before the rule: these could work on the server.
  "update-open": "older gap: update check",
  "update-automatic": "older gap: update check",
  "update-check": "older gap: update check",
  "update-open-dialog": "older gap: update check",
  "info-update": "older gap: update check",
  "update-check-status": "older gap: update check",
  "report-status": "belongs to report-open",
};

/**
 * The ids of a page.
 * @param page the path of the HTML file
 * @returns the ids of its elements
 */
function ids(page: string): Set<string> {
  const html = readFileSync(new URL(page, import.meta.url), "utf8");
  const tags = html.matchAll(/<[a-z][^>]*?\sid="([^"]+)"/g);
  return new Set(Array.from(tags, (tag) => tag[1]!));
}

describe("one app in two variants", () => {
  it("has every part of the app on the configuration page, or a reason why not", () => {
    const page = ids("./index.html");
    const missing = [...ids("../../src/renderer/index.html")].filter((id) => !page.has(id));
    expect(missing.toSorted()).toEqual(Object.keys(APP_ONLY).toSorted());
  });
});
