/**
 * The state the configuration page shows (`GET /api/state`): the settings, which
 * sources are set up, whether a secret is stored (never the secret itself), the display and the
 * last transfers. The page asks for it at the start and again whenever an event says something changed, so every
 * browser shows the same thing.
 */

import type { UpdateStatus } from "../../../src/shared/app/update";
import type { DisplayFacts } from "../../../src/shared/diagnostics/displayFacts";
import type { Language } from "../../../src/shared/i18n/languages";
import type { AppSettings } from "../../../src/shared/settings";
import { SECRET_MODES } from "../../../src/sources/registry";
import { deviceNoteFlags } from "../../../src/shared/display/deviceNotes";
import { fullFrameBytes } from "../../../src/shared/display/transferHistory";
import type { TransferRecord } from "../../../src/shared/display/transferHistory";
import { BAUD_RATE } from "../display/nodeSerialLink";
import type { DisplayState } from "../engine/connectionLifecycle";
import type { DisplayEngine } from "../engine/displayEngine";
import { ownModes } from "../../../src/sources/customapi/ownCards";
import { StatusAnswerSchema } from "../sources/secretStatus";
import type { SecretStatus } from "../sources/secretStatus";
import { availableSources } from "../sources/sourceTable";
import type { ServerScreenMode, ServerSource } from "../sources/sourceTable";
import { UNAVAILABLE_OPTIONS } from "../sources/unavailableOptions";

/** One source of the page. */
export interface ModeState {
  readonly mode: ServerScreenMode;
  /** Whether it is set up, so that the switcher may show it. */
  readonly usable: boolean;
}

/** What the page shows. */
export interface StateReport {
  readonly version: string;
  /** The language of the page and its error texts (`LANG`). */
  readonly language: Language;
  readonly display: {
    readonly state: DisplayState;
    /** Where the display is (a device path, or the simulated display). */
    readonly target: string;
    /** The size of a picture in the current orientation. */
    readonly width: number;
    readonly height: number;
    /** The time a run against image retention still takes, null while there is none. */
    readonly retentionRemainingMs: number | null;
    /** Whether the brightness can be set; some panels only know off and full. */
    readonly dimming: boolean;
    /** Whether the panel has LEDs on its back whose colour can be set. */
    readonly leds: boolean;
    /** Whether the display takes parts of a picture. */
    readonly partial: boolean;
    /** The bytes of one full picture on the wire. */
    readonly fullFrameBytes: number;
    /** The speed of the serial port, null for a USB display. */
    readonly baud: number | null;
    /** Whether the maker's software must be closed, known for a recognised display also while it is not open. */
    readonly makerSoftware: boolean;
    /** Whether a connected round display cuts the corners of a card. */
    readonly round: boolean;
  };
  /** The source on the display, null while none is. */
  readonly mode: ServerScreenMode | null;
  readonly modes: readonly ModeState[];
  /** Whether the webpage could not be loaded and is tried again; something else is on the display meanwhile. */
  readonly websiteRetrying: boolean;
  readonly secrets: Readonly<Partial<Record<ServerSource, SecretStatus>>>;
  readonly settings: AppSettings;
  /** The options of the exe the server does not offer, with the reason code. */
  readonly unavailable: Readonly<Record<string, string>>;
  /** `HOST_NETWORK`: the Network card shows the host's adapters. */
  readonly hostNetwork: boolean;
  /** The folders the gallery may read from. */
  readonly galleryRoots: readonly string[];
  readonly transfers: readonly TransferRecord[];
  /** The time of the server in milliseconds since 1970, which the transfers are recorded with. */
  readonly now: number;
  /** The update check: whether it runs by itself, and the newer version it found. */
  readonly updates: UpdateStatus;
}

/** What {@link buildState} needs. */
export interface StateDeps {
  readonly version: string;
  readonly language: Language;
  readonly target: string;
  readonly display: Pick<
    DisplayEngine,
    "state" | "frameSize" | "retentionRemainingMs" | "capabilities" | "usb"
  >;
  /** The USB IDs of the display the connection is about, null without one. */
  readonly displayIds: () => DisplayFacts["ids"];
  readonly settings: () => AppSettings;
  readonly current: () => ServerScreenMode | null;
  readonly usableModes: () => Promise<readonly ServerScreenMode[]>;
  readonly websiteRetrying: () => boolean;
  /** Call a channel of the source modules. */
  readonly invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
  readonly hostNetwork: boolean;
  readonly galleryRoots: readonly string[];
  readonly transfers: () => readonly TransferRecord[];
  readonly wallClock: () => number;
  readonly updates: () => UpdateStatus;
}

/**
 * Ask a module whether it holds a secret; a module that cannot say counts as having none.
 * @param deps the parts of the server
 * @param mode the source
 * @returns whether it does, and for the own cards which of them have an address
 */
async function secretStatus(deps: StateDeps, mode: ServerSource): Promise<SecretStatus> {
  try {
    return StatusAnswerSchema.parse(await deps.invoke(`${mode}:status`));
  } catch {
    return { hasKey: false, encryptionAvailable: false };
  }
}

/**
 * Collect the state.
 * @param deps the parts of the server
 * @returns the report
 */
export async function buildState(deps: StateDeps): Promise<StateReport> {
  const usable = new Set(await deps.usableModes());
  const secrets: Partial<Record<ServerSource, SecretStatus>> = {};
  for (const mode of SECRET_MODES) secrets[mode] = await secretStatus(deps, mode);
  const settings = deps.settings();
  const modes: ServerScreenMode[] = [
    ...availableSources().filter((source) => source !== "customapi"),
    ...ownModes(settings.customapiCards),
  ];
  const size = deps.display.frameSize();
  const { capabilities } = deps.display;
  return {
    version: deps.version,
    language: deps.language,
    display: {
      state: deps.display.state,
      target: deps.target,
      ...size,
      retentionRemainingMs: deps.display.retentionRemainingMs,
      dimming: capabilities.dimming,
      leds: capabilities.leds === true,
      partial: capabilities.partial,
      fullFrameBytes: fullFrameBytes(size, capabilities),
      baud: deps.display.usb ? null : BAUD_RATE,
      ...deviceNoteFlags(deps.displayIds(), deps.display.state === "connected", capabilities),
    },
    mode: deps.current(),
    modes: modes.map((mode) => ({ mode, usable: usable.has(mode) })),
    websiteRetrying: deps.websiteRetrying(),
    secrets,
    settings,
    unavailable: Object.fromEntries(
      Object.entries(UNAVAILABLE_OPTIONS).map(([name, { reason }]) => [name, reason]),
    ),
    hostNetwork: deps.hostNetwork,
    galleryRoots: deps.galleryRoots,
    transfers: deps.transfers(),
    now: deps.wallClock(),
    updates: deps.updates(),
  };
}
