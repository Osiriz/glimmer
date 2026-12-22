/**
 * The boundary check of the server build: an esbuild plugin that fails
 * the build when the server bundle reaches Electron, the native Windows library, the renderer, the main
 * process or a preload. esbuild resolves every import, so indirect imports are caught as well: if a
 * module the server uses imports `electron` again one day, the server build turns red and the Electron app
 * stays green.
 *
 * scripts/build.mjs loads this file directly (Node strips the types), so it imports nothing but types and
 * Node built-ins.
 */

import * as path from "node:path";
import type { Plugin } from "esbuild";

/** Options of {@link boundaryPlugin}. */
export interface BoundaryOptions {
  /** The folder of the Electron package (the root of the repository). */
  readonly electronRoot: string;
  /** Also forbid `src/core/**`, `src/sourcekit/host/**` and `src/sources/<name>/host/**` (the web bundle, which runs in a browser: the core needs Node). */
  readonly forbidCore?: boolean;
  /**
   * Files below `src/renderer/` the bundle may load anyway (paths below the Electron package, with `/`). The
   * configuration page reuses the few renderer modules that need neither the window nor a bridge; everything they
   * import is checked like the rest, so one that starts to need `elements.ts` turns the build red.
   */
  readonly allowRendererFiles?: readonly string[];
}

/** Bare imports that are Electron-only. */
const FORBIDDEN_SPECIFIER = /^(?:electron(?:\/.*)?|@coooookies\/.*)$/;

/** Files of the Electron package the server must never load. */
const FORBIDDEN_FILES = new Set([
  "src/main.ts",
  "src/preload.ts",
  "src/templatePreload.ts",
  "src/setupFramePreload.ts",
]);

/** Folders of the Electron package the server must never load. */
const FORBIDDEN_FOLDERS = [
  "src/main/",
  "src/renderer/",
  "node_modules/electron/",
  "node_modules/@coooookies/",
];

/** The parts of a content source and of the source kit that belong to the Electron app: its options in the window and what runs on Windows only. */
const SOURCE_APP_ONLY = /^src\/(?:sources\/[^/]+|sourcekit)\/(?:options|hostWindows)\//;
/** What needs Node: the core and the host parts of the content sources and of the source kit. */
const NODE_CODE = /^src\/(?:core|sources\/[^/]+\/host|sourcekit\/host)\//;

/**
 * Decide whether a resolved file is out of bounds for the server.
 * @param file the absolute path esbuild resolved
 * @param options the boundary options
 * @returns why the file is forbidden, or null when it may be bundled
 */
export function forbiddenReason(file: string, options: BoundaryOptions): string | null {
  const relative = path.relative(options.electronRoot, file).split(path.sep).join("/");
  if (relative.startsWith("../") || path.isAbsolute(relative)) return null;
  if (FORBIDDEN_FILES.has(relative)) return `${relative} belongs to the Electron app only.`;
  if (options.allowRendererFiles?.includes(relative) === true) return null;
  const folder = FORBIDDEN_FOLDERS.find((prefix) => relative.startsWith(prefix));
  if (folder) return `${relative} is in ${folder}, which belongs to the Electron app only.`;
  if (SOURCE_APP_ONLY.test(relative)) return `${relative} belongs to the Electron app only.`;
  if (options.forbidCore === true && NODE_CODE.test(relative)) {
    return `${relative} is server-side code, which the web page must not bundle.`;
  }
  return null;
}

/**
 * The esbuild plugin.
 * @param options the boundary options
 * @returns the plugin
 */
export function boundaryPlugin(options: BoundaryOptions): Plugin {
  return {
    name: "glimmer-server-boundary",
    setup(build) {
      build.onResolve({ filter: FORBIDDEN_SPECIFIER }, (args) => ({
        errors: [{ text: `"${args.path}" is Electron-only and must not reach the server bundle.` }],
      }));
      build.onLoad({ filter: /.*/ }, (args) => {
        const reason = forbiddenReason(args.path, options);
        return reason === null ? undefined : { errors: [{ text: reason }] };
      });
    },
  };
}
