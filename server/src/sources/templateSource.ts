/**
 * A card source on the server: the exe's own source module with the
 * server's parts. Its card page runs in the {@link ChromiumCardHost}; every "painted" signal of the page is captured
 * by a {@link CaptureFeed} and handed to the display engine. The source is started like the exe's renderer starts it,
 * with its `<name>:start` call and the values of the settings.
 *
 * A source is registered once ({@link createTemplateSource}) and can then be shown and taken off the display any
 * number of times (the Content Source Switcher): only a shown source has a page and only its pictures reach the
 * display. Leaving a source stops its service like the exe does; the module keeps its last good answer (D25).
 *
 * The events a module sends to "the main window" (`<name>:connected`, `<name>:rendered`) have no receiver: the
 * configuration page gets its state as server-sent events (eventHub.ts).
 */

import * as path from "node:path";
import { pathToFileURL } from "node:url";
import type { SourceEnvironment } from "../../../src/sourcekit/host/sourceEnvironment";
import type {
  SourcePrefix,
  SourceWindow,
  TemplateSourceHandle,
  TemplateSourceOptions,
} from "../../../src/sourcekit/host/templateSourceIpc";
import type { SourceLog } from "../../../src/sourcekit/host/polling/outageLog";
import type { DisplaySize } from "../../../src/shared/display/panelDriver";
import type { RgbaImage } from "../../../src/shared/display/rgb565";
import type { AppSettings } from "../../../src/shared/settings";
import type { CardBrowser, ChromiumCardHostOptions } from "../render/chromiumCardHost";
import { createCardView } from "./cardView";
import type { ServerScreenMode } from "./sourceTable";
import { isServerCall } from "./inProcessIpc";
import type { InProcessIpc } from "./inProcessIpc";

/** What every card source needs from the server. */
export interface SourceOptions {
  readonly ipc: InProcessIpc;
  readonly env: SourceEnvironment;
  readonly browser: CardBrowser;
  /** The folder of the built card pages (`dist/templates`). */
  readonly templatesDir: string;
  /** Where the pictures go, and the size they must have. */
  readonly display: {
    submit(image: RgbaImage): void;
    frameSize(): DisplaySize;
    readonly capabilities?: { readonly round?: true };
  };
  readonly log: SourceLog & { debug(message: string): void };
}

/** What makes one source. */
export interface TemplateSourceSpec {
  /** The name for the log ("Clock"). */
  readonly name: string;
  /** The channel prefix of the module (`clock`): its stop channel is `<prefix>:stop`. */
  readonly prefix: SourcePrefix;
  /** The folder of its card page below the templates folder. */
  readonly templateDir: string;
  readonly cardSchema: ChromiumCardHostOptions["cardSchema"];
  /** The exe's register function of the module (`registerClockIpc`, `registerLhmIpc`). */
  readonly register: (options: TemplateSourceOptions, env: SourceEnvironment) => TemplateSourceHandle;
  /** Start it over its IPC, as the exe's renderer does; the mode says which of the own cards it is. */
  readonly start: (ipc: InProcessIpc, settings: AppSettings, mode: ServerScreenMode) => Promise<unknown>;
  /**
   * Give the shown card new colours over its IPC (`<name>:setStyle`), as the exe's renderer does when a slider is
   * released. Only a source whose colours can change while it runs has one; it sends nothing when the card does not
   * follow the colours of the app.
   */
  readonly restyle?: (ipc: InProcessIpc, settings: AppSettings, mode: ServerScreenMode) => void;
  /** The environment the module gets (default: the server's), for a source that answers some requests itself. */
  readonly environment?: (env: SourceEnvironment) => SourceEnvironment;
}

/** A registered source that can be shown and taken off the display. */
export interface TemplateSource {
  /**
   * Show the source: open its page and start its service.
   * @param settings the settings the start call takes its values from
   * @param mode the screen mode
   * @throws Error when the start is refused (no key, an invalid address) or its page cannot be loaded; the source is
   *   taken off again
   */
  show(settings: AppSettings, mode: ServerScreenMode): Promise<void>;
  /**
   * Give the card on the display new colours without starting the source again (a step of the colour cycle).
   * Nothing happens when the source is not shown or its colours do not change while it runs.
   * @param settings the settings the colours are taken from
   */
  restyle(settings: AppSettings): void;
  /** Take the source off the display: its service stops and its page closes. Nothing happens when it is not shown. */
  hide(): Promise<void>;
  /** End the source for good (the server stops): hide it and let the module clean up (the Pi-hole logout). */
  shutdown(): Promise<void>;
}

/** The main window of the server: there is none, so the events of the module go nowhere. */
const NO_WINDOW: SourceWindow = { isDestroyed: () => false, webContents: { send: () => undefined } };

/**
 * Register a card source. Nothing runs until {@link TemplateSource.show}.
 * @param options the server's parts
 * @param spec the source
 * @returns the source
 */
export function createTemplateSource(options: SourceOptions, spec: TemplateSourceSpec): TemplateSource {
  const indexPath = path.join(options.templatesDir, spec.templateDir, "index.html");
  const env = spec.environment ? spec.environment(options.env) : options.env;
  let shown: ServerScreenMode | null = null;
  const { host, feed } = createCardView({
    browser: options.browser,
    indexPath,
    cardSchema: spec.cardSchema,
    display: options.display,
    log: options.log,
  });
  const handle = spec.register(
    {
      isMainRenderer: isServerCall,
      getMainWindow: () => NO_WINDOW,
      host,
      pageUrl: pathToFileURL(indexPath).href,
      log: options.log,
    },
    env,
  );

  const hide = async (): Promise<void> => {
    if (shown === null) return;
    shown = null;
    // The module's own stop: pending starts end, the service stops, the page closes.
    options.ipc.send(`${spec.prefix}:stop`);
    await feed.idle();
  };

  return {
    show: async (settings, mode) => {
      shown = mode;
      try {
        await spec.start(options.ipc, settings, mode);
      } catch (error) {
        await hide();
        throw error;
      }
      options.log.info(`${spec.name} started.`);
    },
    restyle: (settings) => {
      if (shown !== null) spec.restyle?.(options.ipc, settings, shown);
    },
    hide,
    shutdown: async () => {
      await hide();
      await handle.stop();
      host.close();
      await feed.idle();
    },
  };
}
