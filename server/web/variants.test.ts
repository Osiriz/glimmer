import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * The controls of the app's window that the configuration page does not have, each with the reason (D99). Glimmer is one
 * app in two variants: a new control belongs on both pages. Add an entry only when it cannot work on a server or
 * makes no sense there, never to build the second half later.
 */
const APP_ONLY: Readonly<Record<string, string>> = {
  "port-select": "the container gets its display from DISPLAY_PATH",
  "btn-connect": "the server connects by itself and stays connected",
  "btn-orient": "the page saves the orientation as soon as it is picked",
  "website-url": "the page builds the form in web/sources/website/form.ts",
  "website-load": "the page builds the form in web/sources/website/form.ts",
  "website-setup": "opens a window of the app; the container has no screen",
  "gallery-pick": "a folder dialog of Windows; the page takes the path as text",
  "gallery-duration": "the page builds the form in web/sources/gallery/form.ts",
  "gallery-cover": "the page builds the form in web/sources/gallery/form.ts",
  "app-windows-colors": "the accent colour of Windows",
  "software-rendering": "the graphics card of the PC; the container always renders in software",
  "software-rendering-restart-btn": "belongs to software-rendering",
  "report-open": "the log of the app; the container writes its log to the output of Docker",
  // From before the rule: these could work on the server.
  "update-open": "older gap: update check",
  "update-automatic": "older gap: update check",
  "update-check": "older gap: update check",
  "update-open-dialog": "older gap: update check",
  "transfer-overlay-switch": "older gap: list of the last transfers",
};

/**
 * The ids of the controls of a page.
 * @param page the path of the HTML file
 * @returns the ids of its buttons and fields
 */
function controls(page: string): Set<string> {
  const html = readFileSync(new URL(page, import.meta.url), "utf8");
  const tags = html.matchAll(/<(?:button|input|select|textarea)\b[^>]*?\sid="([^"]+)"/g);
  return new Set(Array.from(tags, (tag) => tag[1]!));
}

describe("one app in two variants", () => {
  it("has every control of the app on the configuration page, or a reason why not", () => {
    const page = controls("./index.html");
    const missing = [...controls("../../src/renderer/index.html")].filter((id) => !page.has(id));
    expect(missing.toSorted()).toEqual(Object.keys(APP_ONLY).toSorted());
  });
});
