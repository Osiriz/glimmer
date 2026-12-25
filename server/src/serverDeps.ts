/** What the server needs from the process: `server.ts` gives the real things, the tests give fakes. */

import type { GalleryFileSystem } from "../../src/core/gallery";
import type { FetchLike } from "../../src/core/http";
import type { KeyFileSystem } from "../../src/core/keyStore";
import type { StartupFs } from "../../src/core/startupConfig";
import type { Logger } from "../../src/shared/diagnostics/logger";
import type { DataDirFs } from "./config/dataDir";
import type { RunProgram } from "./display/exclusiveLock";
import type { NodePortFactory } from "./display/nodeSerialLink";
import type { PngFileFs } from "./display/pngFileLink";
import type { SysfsReader } from "./display/sysfsPorts";
import type { UsbDeviceLister } from "./display/usbPanel";
import type { RequestHandler, RunningHttpServer, WebAssets } from "./http/httpServer";
import type { CardBrowserOptions, RunningCardBrowser, WebsiteBrowserOptions } from "./render/chromiumBrowser";
import type { KeyFileFs } from "./secrets/fileSafeStorage";
import type { SeedFs } from "./secrets/secretSeed";
import type { StatfsLike } from "./sensors/readers/drives";
import type { RunForOutput } from "./sensors/readers/nvidiaSmi";
import type { WebsiteBrowser } from "./sources/websiteSource";
import type { SettingsFs } from "./store/settingsFile";
import type { SettingsWriteFs } from "./store/settingsStore";

/** The version of a server that was not built: it looks for updates only on request, like the app in development. */
export const DEV_VERSION = "dev";

/** What `startServer` needs from the process. */
export interface ServerDeps {
  /** The environment (process.env). */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** The logger; its minimum level is set from LOG_LEVEL. */
  readonly logger: Logger;
  /** The end of the log, for the problem report. */
  readonly recentLog: () => string;
  /** The operating system for the problem report, for example "linux 6.12.0 x64". */
  readonly system: string;
  /** The file system: the data folder, the settings, the simulated display's PNG and the secrets. */
  readonly fs: DataDirFs &
    SettingsFs &
    SettingsWriteFs &
    PngFileFs &
    SeedFs &
    KeyFileFs &
    KeyFileSystem & { readdir(folder: string): Promise<string[]> };
  /** The file system of the choice for the update check. */
  readonly startupFs: StartupFs;
  /** The network of the update check. */
  readonly fetchFn: FetchLike;
  /** Random bytes (`crypto.randomBytes`), for the key and the IVs of the secret store. */
  readonly randomBytes: (size: number) => Buffer;
  /** The version of the server, for the log and the health check; {@link DEV_VERSION} for one that was not built. */
  readonly version: string;
  /** Register a handler for a stop signal (process.once in production). */
  readonly onSignal: (signal: "SIGTERM" | "SIGINT", handler: () => void) => void;
  /** End the process (process.exit in production). */
  readonly exit: (code: number) => void;
  /** Creates a serial port (`new SerialPort(options)` in production). */
  readonly portFactory: NodePortFactory;
  /** Lists the USB devices, for the displays that are no serial port. */
  readonly usbDevices: UsbDeviceLister;
  /** Runs a helper program (the exclusive mode of the port). */
  readonly runProgram: RunProgram;
  /** Reads sysfs and /proc (the identity check, `auto`, the reset watch and the host sensors). */
  readonly sysfs: SysfsReader;
  /** `statfs` of a path (the drives under /hostfs), null when it fails. */
  readonly statfs: (path: string) => StatfsLike | null;
  /** Runs a program and gives its output (`nvidia-smi`). */
  readonly runForOutput: RunForOutput;
  /** A monotonic clock in milliseconds (`performance.now`), for the sensor rates. */
  readonly now: () => number;
  /** The wall clock in milliseconds since 1970 (`Date.now`): the time the colour cycle starts at and is counted from. */
  readonly wallClock: () => number;
  /** Waits for the display engine (connecting, resetting, reopening); the real wait when absent. Tests pass an instant one. */
  readonly sleep?: (ms: number) => Promise<void>;
  /** The computer's name for the sensor tree. */
  readonly hostname: () => string;
  /** Starts Chromium for the card pages; `onLost` is called when it ends without being closed. */
  readonly launchBrowser: (options: CardBrowserOptions, onLost: () => void) => Promise<RunningCardBrowser>;
  /** The configuration page (`dist/web`), read at the start. */
  readonly webAssets: WebAssets;
  /** The folder of the built card pages (`dist/templates`). */
  readonly templatesDir: string;
  /** Starts the browser of the website mode (its own storage in the data folder). */
  readonly launchWebsite: (options: WebsiteBrowserOptions, onLost: () => void) => Promise<WebsiteBrowser>;
  /** The file system the gallery reads its images from. */
  readonly galleryFs: GalleryFileSystem;
  /** The folders the gallery may read from (default: the data folder and `/media`). */
  readonly galleryRoots?: readonly string[];
  /** Start the HTTP server (default: `startHttpServer` on all addresses). */
  readonly listen?: (handler: RequestHandler, port: number) => Promise<RunningHttpServer>;
}
