/**
 * Makes every source of the server once Chromium runs: the secrets they read are prepared first, then the card
 * sources of the catalog, the gallery and the website are registered.
 */

import { deleteRemovedSourceFiles } from "../../../src/core/removedSources";
import type { Logger } from "../../../src/shared/diagnostics/logger";
import { CALENDAR_FILE_NAME } from "../../../src/sources/calendar/host/store";
import { SECRET_MODES, SOURCES } from "../../../src/sources/registry";
import type { DataLayout } from "../config/dataDir";
import type { ServerConfig } from "../config/env";
import type { RunningCardBrowser } from "../render/chromiumBrowser";
import { createFileSafeStorage } from "../secrets/fileSafeStorage";
import { seedSecrets } from "../secrets/secretSeed";
import type { HostSensors } from "../sensors/hostSensors";
import { buildHostTree } from "../sensors/lhmTree";
import type { ServerDeps } from "../serverDeps";
import { createGallerySource } from "./gallerySource";
import type { InProcessIpc } from "./inProcessIpc";
import { nodeSourceEnvironment } from "./nodeEnvironment";
import { sourceCatalog } from "./sourceCatalog";
import { templateSources } from "./sourceManager";
import type { ManagedSource } from "./sourceManager";
import type { ServerScreenMode } from "./sourceTable";
import type { SourceOptions } from "./templateSource";
import { createWebsiteSource } from "./websiteSource";

/** What the sources are made of. */
export interface CreateSourcesOptions {
  readonly deps: Pick<
    ServerDeps,
    "env" | "fs" | "randomBytes" | "templatesDir" | "galleryFs" | "launchWebsite"
  >;
  readonly config: ServerConfig;
  readonly layout: DataLayout;
  readonly browser: RunningCardBrowser;
  /** The language and the time zone of the pages. */
  readonly locale: { readonly locale: string; readonly timezoneId?: string };
  /** The source modules register their channels in it. */
  readonly ipc: InProcessIpc;
  readonly display: SourceOptions["display"];
  readonly sensors: HostSensors;
  readonly galleryRoots: readonly string[];
  readonly log: Logger;
}

/**
 * Whether the data folder holds an encrypted secret of a source or a stored calendar.
 * @param dataDir the data folder
 * @param fs the file system
 * @returns true when there is at least one
 */
async function hasStoredSecrets(dataDir: string, fs: Pick<ServerDeps["fs"], "readdir">): Promise<boolean> {
  const secrets = new Set<string>(SECRET_MODES.map((mode) => SOURCES[mode].secret.file));
  const names = await fs.readdir(dataDir).catch(() => []);
  return names.some((name) => secrets.has(name) || CALENDAR_FILE_NAME.test(name));
}

/**
 * Prepare the secrets and make the sources.
 * @param options the parts of the server they need
 * @returns the sources in menu order
 */
export async function createSources(
  options: CreateSourcesOptions,
): Promise<Map<ServerScreenMode, ManagedSource>> {
  const { deps, config, layout, browser, ipc, display, sensors, log } = options;
  // Secrets are encrypted with the key file (SECRET_KEY_FILE, else the data folder's own); the ones the
  // environment gives replace what is stored (D67).
  const safeStorage = createFileSafeStorage({
    keyFile: config.SECRET_KEY_FILE ?? layout.secretKeyFile,
    fs: deps.fs,
    randomBytes: deps.randomBytes,
    hasSecrets: () => hasStoredSecrets(layout.root, deps.fs),
    log,
  });
  await deleteRemovedSourceFiles(layout.root, deps.fs, log);
  await seedSecrets({ env: deps.env, dataDir: layout.root, safeStorage, fs: deps.fs, log });

  const { templatesDir } = deps;
  const sources = templateSources(
    {
      ipc,
      env: nodeSourceEnvironment({ ipc, dataDir: layout.root, safeStorage }),
      browser,
      templatesDir,
      display,
      log,
    },
    sourceCatalog({ tree: async () => buildHostTree(await sensors.snapshot()) }),
  );
  sources.set(
    "gallery",
    createGallerySource({
      browser,
      templatesDir,
      display,
      log,
      fs: deps.galleryFs,
      roots: options.galleryRoots,
    }),
  );
  sources.set(
    "website",
    createWebsiteSource({
      launch: (onLost) =>
        deps.launchWebsite({ profileDir: layout.browserProfileDir, ...options.locale }, onLost),
      display,
      log,
    }),
  );
  return sources;
}
