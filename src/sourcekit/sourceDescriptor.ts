/** What the app and the server both need to know about a card source (D79). Each source fills it in its `source.ts`. */

import type { ZodType } from "zod";
import type { MessageKey } from "../shared/i18n/messages";
import type { AppSettings, SourceSettings } from "../shared/settings";

/** How often a source changes the display, in milliseconds. */
export interface SourceRefresh {
  /** The interval; the shortest and the longest one when it varies. */
  readonly everyMs: number | readonly [number, number];
  /** Whether changes arrive by themselves, so that the interval is only the upper limit. */
  readonly live: boolean;
}

/** The address a secret belongs to: it is never sent to another one (D78). */
export interface BoundAddress {
  /** The file in the data folder that remembers the address. */
  readonly file: string;
  /**
   * The address in the settings.
   * @param settings the settings
   * @returns its origin, null while it is empty or not usable
   */
  readonly origin: (settings: SourceSettings) => string | null;
}

/** The key, token, password or login of a source. */
export interface SourceSecret {
  /** The encrypted file in the data folder. */
  readonly file: string;
  /** The format of a valid secret. */
  readonly pattern: RegExp;
  /** What the secret is called in error messages. */
  readonly label: MessageKey;
  /** The environment variable of the container (`<name>_FILE` is the file form). */
  readonly variable: string;
  /** Whether the source also works without it. */
  readonly optional: boolean;
  /** Only for a source whose address is a setting; null when it is fixed or a part of the secret. */
  readonly address: BoundAddress | null;
}

/** What both variants know about a card source. */
export interface SourceDescriptor {
  /** The folder of its card page below `templates/`. */
  readonly templateDir: string;
  /** Validates a card before it goes to the page. */
  readonly cardSchema: ZodType;
  /** The settings it is made of (the app colours of a card that follows them are not listed). */
  readonly settingKeys: readonly (keyof AppSettings)[];
  /** How often the display changes, for the "Refresh interval" box. */
  readonly refresh: SourceRefresh;
  /** Whether the card can take the colours of the app. */
  readonly followsAppColors: boolean;
  readonly secret: SourceSecret | null;
  /**
   * Whether the source is set up, so that the switcher and the tray may offer it.
   * @param settings the settings
   * @param hasSecret whether its secret is stored
   * @returns true when it can be started
   */
  readonly ready: (settings: SourceSettings, hasSecret: boolean) => boolean;
}
