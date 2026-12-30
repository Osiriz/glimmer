/**
 * Makes every source of the server once Chromium runs: the secrets they read are prepared first, then the card
 * sources of the catalog, the gallery and the website are registered.
 */

import type { SafeStorageLike } from "../../../src/core/keyStore";
import { deleteRemovedSourceFiles } from "../../../src/core/removedSources";
import type { SourceSettings } from "../../../src/sourcekit/host/sourceEnvironment";
import type { Logger } from "../../../src/shared/diagnostics/logger";
import { CALENDAR_FILE_NAME } from "../../../src/sources/calendar/host/store";
import { SECRET_MODES, SOURCES } from "../../../src/sources/registry";
import { PIN_FILE_NAME } from "../config/dataDir";
import type { DataLayout } from "../config/dataDir";
import type { ServerConfig } from "../config/env";
import type { RunningCardBrowser } from "../render/chromiumBrowser";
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
import { cardOfFile } from "../../../src/sources/customapi/host/connections";
import type { ServerSource } from "./sourceTable";
import type { SourceOptions } from "./templateSource";
import { createWebsiteSource } from "./websiteSource";

/** What the sources are made of. */
export interface CreateSourcesOptions {
  readonly deps: Pick<ServerDeps, "env" | "fs" | "templatesDir" | "galleryFs" | "launchWebsite">;
  readonly config: ServerConfig;
  readonly layout: DataLayout;
  readonly settings: SourceSettings;
  /** The encryption of the secrets. */
  readonly safeStorage: SafeStorageLike;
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
 * Whether the data folder holds something encrypted: a secret of a source or an own card, a stored calendar or the
 * PIN of the page.
 * @param dataDir the data folder
 * @param fs the file system
 * @returns true when there is at least one
 */
export async function hasStoredSecrets(
  dataDir: string,
  fs: Pick<ServerDeps["fs"], "readdir">,
): Promise<boolean> {
  const secrets = new Set<string>([PIN_FILE_NAME, ...SECRET_MODES.map((mode) => SOURCES[mode].secret.file)]);
  const names = await fs.readdir(dataDir).catch(() => []);
  return names.some(
    (name) => secrets.has(name) || CALENDAR_FILE_NAME.test(name) || cardOfFile(name) !== null,
  );
}

/**
 * Prepare the secrets and make the sources.
 * @param options the parts of the server they need
 * @returns the sources in menu order
 */
export async function createSources(
  options: CreateSourcesOptions,
): Promise<Map<ServerSource, ManagedSource>> {
  const { deps, layout, safeStorage, browser, ipc, display, sensors, log } = options;
  await deleteRemovedSourceFiles(layout.root, deps.fs, log);
  // The secrets the environment gives replace what is stored (D67).
  await seedSecrets({ env: deps.env, dataDir: layout.root, safeStorage, fs: deps.fs, log });

  const { templatesDir } = deps;
  const sources = templateSources(
    {
      ipc,
      env: nodeSourceEnvironment({
        ipc,
        dataDir: layout.root,
        safeStorage,
        settings: options.settings,
        display,
      }),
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
