/**
 * The IPC every template-card content source (Steam, OpenRouter, Unraid, Weather, LHM, RSS, Discord, Pi-hole, AdGuard Home,
 * Media player, Clock)
 * shares: authorization, the start flow that survives a racing stop, stop,
 * frame capture and the "card painted" relay. What differs per
 * source (secrets, the arguments of `start`, when the badge says "connected")
 * stays in its own `host/ipc.ts`.
 *
 * Electron-free on purpose: `ipcMain` and the window are injected, so one test
 * covers the wiring of all sources.
 */

import { parseIpcArgs, tryParseIpcArgs } from "../../shared/ipc";
import type { IpcArgs, IpcChannel, SourceChannel, WebsiteCaptureResult } from "../../shared/ipc";
import type { TemplateMode } from "../../sources/names";
import type { IpcSenderEvent, IsMainRenderer } from "../../core/ipcAuth";
import { errorCode, isTrustedRendererFrame } from "../../core/security";
import { t } from "../../shared/i18n/translate";
import { StartGuard, START_ABORTED } from "./startGuard";
import type { SourceLog } from "./polling/outageLog";

/** Channel prefix of a source (`steam:stop`, `steam:rendered`, ...). */
export type SourcePrefix = TemplateMode;

/** The `ipcMain` methods the sources use. */
export interface IpcRegistrar {
  handle(channel: string, listener: (event: IpcSenderEvent, ...args: unknown[]) => unknown): void;
  on(channel: string, listener: (event: IpcSenderEvent, ...args: unknown[]) => void): void;
}

/** The part of the main window the sources talk to. */
export interface SourceWindow {
  isDestroyed(): boolean;
  readonly webContents: { send(channel: string, ...args: unknown[]): void };
}

/** The part of a template host the shared IPC drives (TemplateHost satisfies it). */
export interface SourceHost {
  isTemplateContents(sender: unknown): boolean;
  open(): Promise<void>;
  close(): void;
  /** Show a card; false when it was rejected (it does not match the schema of the source). */
  sendCard(card: unknown): boolean | void;
  capture(): Promise<WebsiteCaptureResult | null>;
}

/**
 * What a source's IPC module needs from main. A source that needs more of the
 * window than the shared IPC names the real
 * window type in `W`.
 */
export interface TemplateSourceOptions<W extends SourceWindow = SourceWindow> {
  readonly isMainRenderer: IsMainRenderer;
  readonly getMainWindow: () => W | null;
  readonly host: SourceHost;
  /** Absolute path of the template's index.html (sender check of the page). */
  readonly templateIndex: string;
  readonly log: SourceLog;
}

/** What the shared IPC needs from a source's polling service. */
export interface SourceService {
  /** Stop polling; a returned promise is clean-up the app waits for before it quits (the Pi-hole logout). */
  stop(): void | Promise<void>;
  refreshSoon(): void;
}

/** Control handle returned to main. */
export interface TemplateSourceHandle {
  /** Refresh soon (system resumed from sleep). */
  refreshSoon(): void;
  /** Stop the service before the app quits; resolves once its clean-up is done. */
  stop(): Promise<void>;
}

/** The channels that save a secret. */
type SaveChannel = Extract<IpcChannel, `${string}:saveSecret`>;
/** The sources that keep a secret. */
type SecretPrefix = SaveChannel extends `${infer S}:saveSecret` ? S : never;

/** The stored secret of a source and what the source does when it changes. */
export interface SecretHandling {
  readonly store: { status(): Promise<unknown>; save(secret: string): Promise<void>; clear(): Promise<void> };
  /** Forgets the address the secret was used for; only for a source whose address the user types (D78). */
  readonly binding?: { reset(): Promise<void> };
  /** The name for the log, e.g. "Steam: API key". */
  readonly name: string;
  /** Runs before a new secret is stored. */
  readonly beforeSave?: () => void;
  /** Runs after a new secret was stored. */
  readonly afterSave?: () => void;
  /** Runs before the secret is deleted. */
  readonly beforeClear?: () => void;
}

type RenderedRelay = (event: IpcSenderEvent, ...args: unknown[]) => void;

/** The relays of `template:rendered` per registrar; the registrar holds one listener for all of them. */
const renderedRelays = new WeakMap<IpcRegistrar, RenderedRelay[]>();

/** The shared IPC of one template source. */
export class TemplateSourceIpc {
  private readonly startGuard = new StartGuard();
  private readonly options: TemplateSourceOptions;
  private readonly ipc: IpcRegistrar;
  private readonly prefix: SourcePrefix;

  /**
   * @param options the window access, template host and logger
   * @param ipc where the channels are registered (`ipcMain`)
   * @param prefix the channel prefix of the source
   */
  constructor(options: TemplateSourceOptions, ipc: IpcRegistrar, prefix: SourcePrefix) {
    this.options = options;
    this.ipc = ipc;
    this.prefix = prefix;
  }

  /**
   * Refuse an IPC call that does not come from the main window's own page.
   * @param event the IPC event
   * @throws Error when the sender is not the main renderer
   */
  authorize(event: IpcSenderEvent): void {
    if (!this.options.isMainRenderer(event)) throw new Error("Unauthorized renderer.");
  }

  /**
   * Answer a channel of the source. Every call is authorized and its arguments are checked first.
   * @param channel the channel
   * @param run answers the call with its checked arguments
   */
  handle<C extends SourceChannel>(channel: C, run: (...args: IpcArgs<C>) => unknown): void {
    this.ipc.handle(channel, async (event, ...args) => {
      this.authorize(event);
      return run(...parseIpcArgs(channel, args));
    });
  }

  /**
   * Listen to a channel of the source that has no answer. A message from another sender or with invalid arguments is
   * dropped.
   * @param channel the channel
   * @param run gets the checked arguments
   */
  on<C extends SourceChannel>(channel: C, run: (...args: IpcArgs<C>) => void): void {
    this.ipc.on(channel, (event, ...args) => {
      if (!this.options.isMainRenderer(event)) return;
      const parsed = tryParseIpcArgs(channel, args);
      if (parsed) run(...parsed);
    });
  }

  /**
   * Register the channels of a stored secret: status, save and delete. A new or deleted secret also forgets the
   * address the old one belonged to.
   * @param secret the store and what the source does when the secret changes
   */
  handleSecret(secret: SecretHandling): void {
    const { store, binding, name } = secret;
    const prefix = this.prefix as SecretPrefix;
    this.handle(`${prefix}:status`, () => store.status());
    this.handle(`${prefix}:saveSecret`, async (...parts: string[]) => {
      secret.beforeSave?.();
      try {
        // A login has two parts (user name and password), every other secret one.
        await store.save(parts.join(":"));
        await binding?.reset();
      } catch (error) {
        throw this.secretFailure(error, `${name} could not be saved`, "error.secretNotSaved");
      }
      secret.afterSave?.();
      this.options.log.info(`${name} saved.`);
    });
    this.handle(`${prefix}:clearSecret`, async () => {
      secret.beforeClear?.();
      try {
        await store.clear();
        await binding?.reset();
      } catch (error) {
        throw this.secretFailure(error, `${name} could not be deleted`, "error.secretNotDeleted");
      }
      this.options.log.info(`${name} deleted.`);
    });
  }

  /**
   * Log that a secret could not be saved or deleted, and word it for the user. The message of a file error quotes the
   * path, so the log and the user get its code; an error without a code (an invalid secret, no encryption) has a
   * translated message already.
   * @param error what the store threw
   * @param what what failed, for the log
   * @param key the text for the user
   * @returns the error to throw
   */
  private secretFailure(
    error: unknown,
    what: string,
    key: "error.secretNotSaved" | "error.secretNotDeleted",
  ): unknown {
    const code = errorCode(error);
    this.options.log.warn(`${what} (${code}).`);
    return code === "unknown" ? error : new Error(t(key, { code }), { cause: error });
  }

  /**
   * Show a card on the template and tell the main window whether it carries real data.
   * The badge next to Sync shows that flag; a card the page rejected is not connected.
   * @param card the card of the source's service
   * @param connected true when the card shows fresh, real data (not a message or stale data)
   */
  publishCard(card: unknown, connected: boolean): void {
    const shown = this.options.host.sendCard(card) !== false;
    this.sendToWindow(`${this.prefix}:connected`, connected && shown);
  }

  /**
   * Open the template view, then start the service, unless a stop (or a newer
   * start) arrived while the awaits were pending. Throws START_ABORTED then.
   * @param precondition checked first (e.g. a stored key); throws to refuse the start, null when none
   * @param startService starts the polling service once the view is open
   * @throws Error when the precondition fails or the start was aborted
   */
  async start(precondition: (() => Promise<void>) | null, startService: () => void): Promise<void> {
    const { host } = this.options;
    const ticket = this.startGuard.begin();
    await precondition?.();
    if (ticket.aborted()) throw new Error(START_ABORTED);
    try {
      await host.open();
    } catch (error) {
      // A stop meanwhile destroyed the window and with it the load (ERR_ABORTED, with the file path): that is
      // the abort, not a failure to show the user.
      if (ticket.aborted()) throw new Error(START_ABORTED, { cause: error });
      // The message of a failed load quotes the path of the page.
      throw new Error(t("error.cardPage", { code: errorCode(error) }), { cause: error });
    }
    if (ticket.aborted()) {
      // A stop arrived while the view was loading: do not leave it open.
      if (ticket.isLatest()) host.close();
      throw new Error(START_ABORTED);
    }
    startService();
  }

  /**
   * Stop everything the source runs: pending starts, the polling and the view.
   * @param service the source's polling service
   */
  halt(service: SourceService): void {
    this.startGuard.cancel();
    void service.stop();
    this.options.host.close();
  }

  /**
   * Register the channels every source has: stop, capture and the
   * relay of the template's "card painted" signal.
   * @param service the source's polling service
   * @returns the handle for power-event integration
   */
  register(service: SourceService): TemplateSourceHandle {
    const { host, isMainRenderer, templateIndex } = this.options;
    const { prefix, ipc } = this;

    ipc.on(`${prefix}:stop`, (event, ...args) => {
      if (!isMainRenderer(event) || !tryParseIpcArgs(`${prefix}:stop`, args)) return;
      this.halt(service);
    });

    ipc.handle(`${prefix}:capture`, (event, ...args): Promise<WebsiteCaptureResult | null> => {
      this.authorize(event);
      parseIpcArgs(`${prefix}:capture`, args);
      return host.capture();
    });

    // The template page reports that it painted a new card; the renderer then
    // captures the frame (no polling capture in the steady state).
    this.onRendered((event, ...args) => {
      if (!host.isTemplateContents(event.sender)) return;
      if (!isTrustedRendererFrame(event.senderFrame, templateIndex)) return;
      if (!tryParseIpcArgs("template:rendered", args)) return;
      this.sendToWindow(`${prefix}:rendered`);
    });

    return {
      refreshSoon: () => service.refreshSoon(),
      stop: async () => {
        this.startGuard.cancel();
        await service.stop();
      },
    };
  }

  /**
   * Add a relay for `template:rendered`. All sources share one channel, so the
   * registrar gets a single listener that calls every relay (one listener per
   * source would exceed Node's default limit of 10 per event).
   * @param relay the source's check and relay of the signal
   */
  private onRendered(relay: RenderedRelay): void {
    let relays = renderedRelays.get(this.ipc);
    if (!relays) {
      const all: RenderedRelay[] = [];
      relays = all;
      renderedRelays.set(this.ipc, all);
      this.ipc.on("template:rendered", (event, ...args) => {
        for (const each of all) each(event, ...args);
      });
    }
    relays.push(relay);
  }

  /**
   * Send a message to the main window's renderer (dropped when there is no live window).
   * @param channel the IPC channel
   * @param args the message arguments
   */
  sendToWindow(channel: string, ...args: unknown[]): void {
    const window = this.options.getMainWindow();
    if (window && !window.isDestroyed()) window.webContents.send(channel, ...args);
  }
}
