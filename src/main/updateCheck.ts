/**
 * The update check (D84): asks GitHub for the newest published release, some seconds after the start and once a day,
 * and tells when it is newer than this app. It downloads and installs nothing; the user opens the release page.
 * This is the one request the app makes without a content source of the user, so it can be turned off.
 */

import type { FetchLike, FetchResponse } from "../core/http";
import { bodyErrorKind, discardBody, networkCause, readJsonBody, shapeCause } from "../core/http";
import type { IsMainRenderer } from "../core/ipcAuth";
import type { IpcRegistrar } from "../sourcekit/host/templateSourceIpc";
import { parseIpcArgs } from "../shared/ipc";
import type { Logger } from "../shared/diagnostics/logger";
import {
  isNewerVersion,
  LATEST_RELEASE_URL,
  LatestReleaseSchema,
  releasePageUrl,
} from "../shared/app/update";
import type { UpdateCheckResult, UpdateStatus } from "../shared/app/update";
import { readStartupConfig, updateStartupConfig } from "./startupConfig";
import type { StartupFs } from "./startupConfig";

/** The first check waits until the app is up and, after a login, the network is there. */
export const FIRST_CHECK_DELAY_MS = 30_000;
/** Between two checks that got an answer. */
export const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
/** After a check without an answer (GitHub allows 60 requests per hour and address without a login). */
export const RETRY_DELAY_MS = 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10_000;
/** An answer is a few KiB; the notes of a release are part of it. */
const MAX_BODY_BYTES = 1024 * 1024;

/** What the update check needs. */
export interface UpdateCheckOptions {
  /** Absolute path of the start-up config file (it holds the on/off choice). */
  readonly file: string;
  /** The version of this app. */
  readonly currentVersion: string;
  readonly fetchFn: FetchLike;
  /** Called when a newer version was found that was not known yet. */
  readonly onAvailable: (version: string) => void;
  readonly log: Pick<Logger, "info" | "warn">;
  /** The file system (default: the real one). */
  readonly fs?: StartupFs;
}

/** GitHub answered, but not with a release: the message says how and holds nothing of the answer. */
class UpdateAnswerError extends Error {}

/** Looks for a newer version, by itself and on request. */
export class UpdateCheck {
  private readonly options: UpdateCheckOptions;
  private available: string | null = null;
  private running: Promise<UpdateCheckResult> | null = null;
  private timer: NodeJS.Timeout | null = null;
  private started = false;
  private warned = false;

  /** @param options the config file, this version, the network and whom to tell */
  constructor(options: UpdateCheckOptions) {
    this.options = options;
  }

  /** @returns the on/off choice and the newer version that was found */
  get status(): UpdateStatus {
    const { file, fs } = this.options;
    return { automatic: readStartupConfig(file, fs).updateCheck, available: this.available };
  }

  /** Begin with the automatic checks, if they are on. Without this call only {@link check} asks GitHub. */
  start(): void {
    this.started = true;
    if (this.status.automatic) this.schedule(FIRST_CHECK_DELAY_MS);
  }

  /**
   * Turn the automatic checks on or off, now and for the next starts.
   * @param automatic the choice
   * @throws Error when the choice cannot be saved
   */
  setAutomatic(automatic: boolean): void {
    const { file, fs } = this.options;
    updateStartupConfig(file, { updateCheck: automatic }, fs);
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (automatic && this.started) this.schedule(0);
  }

  /**
   * Ask GitHub now. A check that is already running is shared.
   * @returns how it ended; never rejects
   */
  check(): Promise<UpdateCheckResult> {
    this.running ??= this.ask().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  /**
   * Plan the next automatic check.
   * @param delayMs the wait before it
   */
  private schedule(delayMs: number): void {
    const timer = setTimeout(() => {
      void this.check().then((result) => {
        // Turned off, or off and on again, while the request ran: this chain is over.
        if (this.timer === timer) this.schedule(result === "failed" ? RETRY_DELAY_MS : CHECK_INTERVAL_MS);
      });
    }, delayMs);
    this.timer = timer;
  }

  /**
   * One request and what follows from it.
   * @returns how it ended
   */
  private async ask(): Promise<UpdateCheckResult> {
    let version: string;
    try {
      version = await this.latestVersion();
    } catch (error) {
      this.report(error);
      return "failed";
    }
    if (!isNewerVersion(version, this.options.currentVersion)) return "current";
    if (version !== this.available) {
      this.available = version;
      this.options.onAvailable(version);
    }
    return "available";
  }

  /**
   * Log why a check failed. Being offline is normal and no warning. A wrong answer would go on with every check (the
   * repository moved, GitHub changed its answer) and nobody would hear of new versions: one warning per run.
   * @param error what the request threw
   */
  private report(error: unknown): void {
    const { log } = this.options;
    if (!(error instanceof UpdateAnswerError)) {
      log.info(`Update check without an answer (${networkCause(error) ?? "unknown"}).`);
      return;
    }
    if (this.warned) return;
    this.warned = true;
    log.warn(`Update check failed (${error.message}).`);
  }

  /**
   * Read the version of the newest release.
   * @returns the version
   * @throws Error for no answer, an error status or an answer of another shape
   */
  private async latestVersion(): Promise<string> {
    const response: FetchResponse = await this.options.fetchFn(LATEST_RELEASE_URL, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "Glimmer",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      redirect: "error",
    });
    if (!response.ok) {
      await discardBody(response);
      throw new UpdateAnswerError(`HTTP ${response.status}`);
    }
    let body: unknown;
    try {
      body = await readJsonBody(response, MAX_BODY_BYTES);
    } catch (error) {
      if (bodyErrorKind(error) === "network") throw error;
      throw new UpdateAnswerError("no valid answer", { cause: error });
    }
    const release = LatestReleaseSchema.safeParse(body);
    if (!release.success) throw new UpdateAnswerError(`no valid answer ${shapeCause(release.error)}`);
    return release.data.tag_name;
  }
}

/** What the channels need. */
export interface UpdateIpcOptions {
  readonly ipc: Pick<IpcRegistrar, "handle">;
  readonly isMainRenderer: IsMainRenderer;
  readonly updates: Pick<UpdateCheck, "status" | "setAutomatic" | "check">;
  /** Opens an address in the user's browser. */
  readonly openExternal: (url: string) => Promise<void>;
}

/**
 * Register `update:status`, `update:setAutomatic`, `update:check` and `update:openRelease`.
 * @param options the sender check, the update check and how a page is opened
 */
export function registerUpdateIpc(options: UpdateIpcOptions): void {
  const { ipc, isMainRenderer, updates, openExternal } = options;

  ipc.handle("update:status", (event, ...args): UpdateStatus => {
    if (!isMainRenderer(event)) throw new Error("Unauthorized renderer.");
    parseIpcArgs("update:status", args);
    return updates.status;
  });

  ipc.handle("update:setAutomatic", (event, ...args): void => {
    if (!isMainRenderer(event)) throw new Error("Unauthorized renderer.");
    const [automatic] = parseIpcArgs("update:setAutomatic", args);
    updates.setAutomatic(automatic);
  });

  ipc.handle("update:check", (event, ...args): Promise<UpdateCheckResult> => {
    if (!isMainRenderer(event)) throw new Error("Unauthorized renderer.");
    parseIpcArgs("update:check", args);
    return updates.check();
  });

  // The page names no address: the main process opens the page of the version it found itself.
  ipc.handle("update:openRelease", async (event, ...args): Promise<void> => {
    if (!isMainRenderer(event)) throw new Error("Unauthorized renderer.");
    parseIpcArgs("update:openRelease", args);
    const { available } = updates.status;
    if (available !== null) await openExternal(releasePageUrl(available));
  });
}
