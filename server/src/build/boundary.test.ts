import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { describe, expect, it } from "vitest";
import { boundaryPlugin, forbiddenReason } from "./boundary";

const ELECTRON_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const OPTIONS = { electronRoot: ELECTRON_ROOT };

/**
 * An absolute path inside the Electron package.
 * @param relative the path in the repository
 * @returns the absolute path
 */
function inside(relative: string): string {
  return path.join(ELECTRON_ROOT, ...relative.split("/"));
}

/**
 * Bundle a small entry with the boundary plugin, like scripts/build.mjs does.
 * @param contents the entry's source
 * @param forbidCore whether the core is forbidden too
 * @returns the esbuild errors (empty when the bundle built)
 */
async function bundle(contents: string, forbidCore = false): Promise<string[]> {
  try {
    await build({
      stdin: { contents, resolveDir: path.join(ELECTRON_ROOT, "server", "src"), loader: "ts" },
      bundle: true,
      write: false,
      platform: "node",
      format: "esm",
      logLevel: "silent",
      plugins: [boundaryPlugin({ ...OPTIONS, forbidCore })],
    });
    return [];
  } catch (error) {
    return (error as { errors: { text: string }[] }).errors.map((e) => e.text);
  }
}

/**
 * Bundle a small entry for the browser with some renderer files allowed, like the page build does.
 * @param contents the entry's source
 * @param allowRendererFiles the renderer files that may be loaded
 * @returns the esbuild errors (empty when the bundle built)
 */
async function bundleWith(contents: string, allowRendererFiles: readonly string[]): Promise<string[]> {
  try {
    await build({
      stdin: { contents, resolveDir: path.join(ELECTRON_ROOT, "server", "src"), loader: "ts" },
      bundle: true,
      write: false,
      platform: "browser",
      format: "iife",
      logLevel: "silent",
      plugins: [boundaryPlugin({ ...OPTIONS, forbidCore: true, allowRendererFiles })],
    });
    return [];
  } catch (error) {
    return (error as { errors: { text: string }[] }).errors.map((e) => e.text);
  }
}

describe("forbiddenReason", () => {
  it.each([
    "src/main.ts",
    "src/main/tray.ts",
    "src/main/galleryIpc.ts",
    "src/preload.ts",
    "src/templatePreload.ts",
    "src/setupFramePreload.ts",
    "src/renderer/state.ts",
    "src/renderer/controls/display.ts",
    "node_modules/electron/index.js",
    "node_modules/@coooookies/windows-smtc-monitor/index.js",
  ])("forbids %s", (relative) => {
    expect(forbiddenReason(inside(relative), OPTIONS)).toContain(relative);
  });

  it.each([
    "src/shared/display/drivers/lcdRevA.ts",
    "src/core/http.ts",
    "src/sources/clock/card/card.ts",
    "node_modules/zod/index.js",
    "server/src/main.ts",
    "src/mainline.ts",
  ])("allows %s", (relative) => {
    expect(forbiddenReason(inside(relative), OPTIONS)).toBeNull();
  });

  it("allows files outside the Electron package", () => {
    expect(forbiddenReason(path.resolve(ELECTRON_ROOT, "..", "library", "x.py"), OPTIONS)).toBeNull();
  });

  it("judges a path by its start, not by a folder further down", () => {
    const strict = { ...OPTIONS, forbidCore: true };
    for (const relative of [
      "node_modules/pkg/src/core/index.js",
      "node_modules/pkg/src/sourcekit/options/index.js",
    ])
      expect(forbiddenReason(inside(relative), strict)).toBeNull();
  });

  it("lets the web bundle load the renderer files it names, and only those", () => {
    const allow = { ...OPTIONS, allowRendererFiles: ["src/renderer/i18n.ts"] };
    expect(forbiddenReason(inside("src/renderer/i18n.ts"), allow)).toBeNull();
    expect(forbiddenReason(inside("src/renderer/elements.ts"), allow)).toContain("src/renderer/elements.ts");
    expect(forbiddenReason(inside("src/renderer/i18n.ts"), OPTIONS)).toContain("src/renderer/i18n.ts");
  });

  it("does not let an allowed file open the way to the rest of the renderer", async () => {
    // A file that is allowed is checked like every other: what it imports counts.
    const errors = await bundleWith('import "../../src/renderer/controls/aboutDialog";', [
      "src/renderer/controls/aboutDialog.ts",
    ]);
    expect(errors.join("\n")).toContain("src/renderer/elements.ts");
  });

  it("builds the renderer modules the configuration page reuses", async () => {
    const errors = await bundleWith(
      'import "../../src/renderer/i18n"; import "../../src/renderer/controls/modalDialog"; import "../../src/renderer/controls/badgeList";',
      ["src/renderer/i18n.ts", "src/renderer/controls/modalDialog.ts", "src/renderer/controls/badgeList.ts"],
    );
    expect(errors).toEqual([]);
  });

  it("forbids the core only for the web bundle", () => {
    const file = inside("src/core/http.ts");
    expect(forbiddenReason(file, { ...OPTIONS, forbidCore: true })).toContain("src/core/http.ts");
    expect(forbiddenReason(file, { ...OPTIONS, forbidCore: false })).toBeNull();
  });
});

describe("boundaryPlugin", () => {
  it("lets the pure shared code through", async () => {
    expect(await bundle('export { LcdCommRevA } from "../../src/shared/display/drivers/lcdRevA";')).toEqual(
      [],
    );
  });

  it.each([
    'import "electron";',
    'import { app } from "electron/main"; console.log(app);',
    'import "@coooookies/windows-smtc-monitor";',
  ])("fails the build for %s", async (contents) => {
    const errors = await bundle(contents);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("Electron-only");
  });

  it.each(['import "my-electron";', 'import "electron-extras";', 'import "@coooookies-not/x";'])(
    "does not take %s for Electron",
    async (contents) => {
      const errors = await bundle(contents);
      expect(errors.join("\n")).not.toContain("Electron-only");
    },
  );

  it("fails the build for renderer code", async () => {
    const errors = await bundle('import "../../src/renderer/state";');
    expect(errors.join("\n")).toContain("src/renderer/state.ts");
  });

  it("keeps the Electron-bound template view out", async () => {
    const errors = await bundle('import "../../src/main/templateView";');
    expect(errors.join("\n")).toContain("src/main/templateView.ts");
  });

  // The source modules take their environment and import nothing from
  // electron, so the server can register them. A module that slips back fails here, in the server's checks.
  it.each(["core/gallery", "core/security", "sourcekit/host/startGuard", "sourcekit/host/sourceEnvironment"])(
    "lets the platform-neutral module %s through",
    async (name) => {
      expect(await bundle(`export * from "../../src/${name}";`)).toEqual([]);
    },
  );

  it.each(["main/electronSourceEnvironment", "sources/mediaplayer/hostWindows/ipc"])(
    "keeps the Electron-bound %s out",
    async (name) => {
      const errors = await bundle(`import "../../src/${name}";`);
      expect(errors.join("\n")).toContain(`src/${name}.ts`);
    },
  );

  it.each([
    "adguardhome",
    "beszel",
    "calendar",
    "clock",
    "customapi",
    "discord",
    "lhm",
    "openrouter",
    "pihole",
    "rss",
    "steam",
    "unraid",
    "uptimekuma",
    "weather",
  ])("lets the host part of the source %s through", async (name) => {
    expect(await bundle(`export * from "../../src/sources/${name}/host/ipc";`)).toEqual([]);
  });

  it.each(["sources/rss/options/options", "sourcekit/options/templateCard"])(
    "keeps the window code %s out",
    async (name) => {
      const errors = await bundle(`import "../../src/${name}";`);
      expect(errors.join("\n")).toContain(`src/${name}.ts`);
    },
  );

  it("forbids the host part of a source in the web bundle and allows its model", async () => {
    const errors = await bundle('import "../../src/sources/pihole/host/api";', true);
    expect(errors.join("\n")).toContain("src/sources/pihole/host/api.ts");
    expect(await bundle('export * from "../../src/sources/pihole/model";', true)).toEqual([]);
  });

  it.each(["core/http", "sourcekit/host/imageCache"])("forbids %s in the web bundle", async (name) => {
    const errors = await bundle(`import "../../src/${name}";`, true);
    expect(errors.join("\n")).toContain(`src/${name}.ts`);
  });
});
