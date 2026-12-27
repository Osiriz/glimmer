/**
 * The sources of the server and which one is on the display. Every source is
 * registered once; exactly one is shown at a time. Showing another one takes the first off the display (its service
 * stops and its page closes) before the next one starts, so only one page exists at any time.
 *
 * What is on the display changes in a line: the calls queue, so the start of the server and the switcher never run
 * two changes at once.
 */

import { errorMessage } from "../../../src/shared/diagnostics/errorMessage";
import type { AppSettings } from "../../../src/shared/settings";
import { ownMode } from "../../../src/sources/customapi/ownCards";
import { sourceOf } from "./sourceTable";
import type { ServerScreenMode, ServerSource } from "./sourceTable";
import type { CatalogEntry, ServerTemplateMode } from "./sourceCatalog";
import { createTemplateSource } from "./templateSource";
import type { SourceOptions, TemplateSource } from "./templateSource";
import type { WebsiteRemote } from "./websiteSetup";

/** A source the manager can put on the display. */
export interface ManagedSource {
  /**
   * Show the source (start its service, open its page); throws when it cannot start.
   * @param settings the settings
   * @param mode the screen mode: which of the own cards it is
   */
  show(settings: AppSettings, mode: ServerScreenMode): Promise<void>;
  /** Take it off the display; nothing happens when it is not shown. */
  hide(): Promise<void>;
  /**
   * Give the card on the display new colours without starting it again; a source whose colours cannot change while
   * it runs (the gallery, the website) has none.
   * @param settings the settings the colours are taken from
   */
  restyle?(settings: AppSettings): void;
  /** The page on the display for its setup (the website only). */
  readonly remote?: WebsiteRemote;
  /** End it for good (the server stops). */
  shutdown(): Promise<void>;
  /**
   * Whether it is set up, so that the switcher may show it.
   * @param settings the settings
   * @returns true when it can be started
   */
  ready(settings: AppSettings): Promise<boolean>;
  /**
   * The screen modes of the own cards that can be started; only their source has some, and then `ready` is not asked.
   * @param settings the settings
   * @returns the modes, in order
   */
  ownModes?(settings: AppSettings): Promise<ServerScreenMode[]>;
}

/** What the switcher uses. */
export interface SourceControl {
  /** The mode on the display, null while none is. */
  readonly current: ServerScreenMode | null;
  /** The modes that are set up, in the order of the sources. */
  usableModes(): Promise<ServerScreenMode[]>;
  /** Put a source on the display. */
  show(mode: ServerScreenMode): Promise<void>;
}

/** What the manager needs. */
export interface SourceManagerOptions {
  /** The sources in menu order. */
  readonly sources: ReadonlyMap<ServerSource, ManagedSource>;
  /** The settings now (read at every change, so a later phase can change them while the server runs). */
  readonly settings: () => AppSettings;
  readonly log: { warn(message: string): void };
}

/**
 * Register the card sources of the catalog.
 * @param source the server's parts shared by every card source
 * @param catalog the card sources
 * @returns the sources, in the order of the catalog
 */
export function templateSources(
  source: SourceOptions,
  catalog: Readonly<Record<ServerTemplateMode, CatalogEntry>>,
): Map<ServerSource, ManagedSource> {
  const sources = new Map<ServerSource, ManagedSource>();
  for (const [mode, entry] of Object.entries(catalog) as [ServerTemplateMode, CatalogEntry][]) {
    const registered: TemplateSource = createTemplateSource(source, entry.spec);
    sources.set(mode, {
      ...registered,
      ready: async (settings) =>
        entry.ready(settings, entry.secret && (await secretStatus(source, entry)).hasKey),
      ...(mode === "customapi"
        ? {
            ownModes: async ({ customapiCards }: AppSettings) => {
              const { stored = [] } = await secretStatus(source, entry);
              return customapiCards.filter(({ id }) => stored.includes(id)).map(({ id }) => ownMode(id));
            },
          }
        : {}),
    });
  }
  return sources;
}

/** What a module says about its secrets. */
interface SecretStatus {
  readonly hasKey: boolean;
  /** The own cards with a stored address. */
  readonly stored?: readonly string[];
}

/**
 * Whether a module holds its secret (its `<name>:status`).
 * @param source the parts, for the module's channels
 * @param entry the module's catalog entry
 * @returns the status, that of no secret when the module cannot say
 */
async function secretStatus(source: SourceOptions, entry: CatalogEntry): Promise<SecretStatus> {
  try {
    return (await source.ipc.invoke(`${entry.spec.prefix}:status`)) as SecretStatus;
  } catch {
    return { hasKey: false };
  }
}

/** The registered sources and the one that is shown. */
export class SourceManager implements SourceControl {
  private readonly options: SourceManagerOptions;
  private shown: ServerScreenMode | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  /** @param options the sources and the settings */
  constructor(options: SourceManagerOptions) {
    this.options = options;
  }

  /** @returns the mode on the display, null while none is */
  get current(): ServerScreenMode | null {
    return this.shown;
  }

  /** @returns the webpage on the display for its setup, null while another source is shown */
  get remote(): WebsiteRemote | null {
    return this.shown === null ? null : (this.get(this.shown).remote ?? null);
  }

  /**
   * Which sources are set up.
   * @returns the modes, in the order of the sources
   */
  async usableModes(): Promise<ServerScreenMode[]> {
    const settings = this.options.settings();
    const usable: ServerScreenMode[] = [];
    for (const [name, source] of this.options.sources) {
      if (source.ownModes) usable.push(...(await source.ownModes(settings)));
      else if (name !== "customapi" && (await source.ready(settings))) usable.push(name);
    }
    return usable;
  }

  /**
   * Put a source on the display; the one shown before is taken off first. When the new one cannot start (no key, an
   * invalid address), the old one comes back and the error is thrown.
   * @param mode the source
   * @returns resolves once the source is on the display
   * @throws Error when the source cannot be started
   */
  show(mode: ServerScreenMode): Promise<void> {
    return this.enqueue(async () => {
      const previous = this.shown;
      await this.hide();
      try {
        await this.get(mode).show(this.options.settings(), mode);
        this.shown = mode;
      } catch (error) {
        if (previous !== null && previous !== mode) await this.restore(previous);
        throw error;
      }
    });
  }

  /**
   * Give the source on the display new colours, with the settings now. Nothing happens while none is shown or while
   * one is being put there (it starts with the colours of the settings anyway).
   */
  restyle(): void {
    if (this.shown !== null) this.get(this.shown).restyle?.(this.options.settings());
  }

  /**
   * Start the source on the display again, because the display has another size. It waits for a source that is just
   * being put there (that one may have read the old size). A failure is logged.
   * @returns resolves once the source is back
   */
  redraw(): Promise<void> {
    return this.enqueue(async () => {
      const mode = this.shown;
      if (mode === null) return;
      await this.hide();
      await this.restore(mode);
    });
  }

  /**
   * End every source (the server stops): the one shown is taken off, the modules clean up.
   * @returns resolves once every source has ended
   */
  stop(): Promise<void> {
    return this.enqueue(async () => {
      await this.hide();
      // allSettled: one source that fails to clean up must not keep the others waiting.
      await Promise.allSettled(
        [...this.options.sources].map(([mode, source]) =>
          source.shutdown().catch((error: unknown) => {
            this.options.log.warn(`The ${mode} source could not clean up (${errorMessage(error)}).`);
          }),
        ),
      );
    });
  }

  /**
   * Run a change after the ones before it, whether they failed or not.
   * @param change the change
   * @returns the change's result
   */
  private enqueue(change: () => Promise<void>): Promise<void> {
    const result = this.queue.then(change);
    this.queue = result.catch(() => undefined);
    return result;
  }

  /**
   * Take the shown source off the display.
   * @returns resolves once it is off
   */
  private async hide(): Promise<void> {
    const mode = this.shown;
    this.shown = null;
    if (mode !== null) await this.get(mode).hide();
  }

  /**
   * Bring back the source that was shown before a failed change.
   * @param mode that source
   * @returns resolves once it is back, or once the log says it cannot be
   */
  private async restore(mode: ServerScreenMode): Promise<void> {
    try {
      await this.get(mode).show(this.options.settings(), mode);
      this.shown = mode;
    } catch (error) {
      this.options.log.warn(
        `The ${mode} source, shown before, could not be started again (${errorMessage(error)}).`,
      );
    }
  }

  /**
   * A registered source.
   * @param mode its mode
   * @returns the source
   * @throws Error when the server does not offer the mode
   */
  private get(mode: ServerScreenMode): ManagedSource {
    const source = this.options.sources.get(sourceOf(mode));
    if (!source) throw new Error(`The source "${mode}" is not offered.`);
    return source;
  }
}
