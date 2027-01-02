/**
 * Settings schema + types of the app and the server.
 *
 * Settings are stored in `settings.json` (external data: can be edited by hand,
 * corrupted, or written by an older app version), so they are validated at
 * runtime with Zod before use. The TypeScript type is derived from the schema
 * (`z.infer`), so the schema is the single source of truth.
 */

import * as z from "zod";
import { APP_DEFAULT_STYLE } from "./appearance/appTheme";
import { t } from "./i18n/translate";
import { DARK_MODE_DEFAULT, DayMinuteSchema } from "./display/darkMode";
import { DISPLAY_MODELS, type DisplayModel } from "./display/displayModels";
import { HueSchema } from "./appearance/cardStyle";
import { TEMPLATE_MODES } from "../sources/names";
import type { TemplateMode } from "../sources/names";
import { clockSettings } from "../sources/clock/settings";
import type { ClockSettings } from "../sources/clock/settings";
import { discordSettings } from "../sources/discord/settings";
import type { DiscordSettings } from "../sources/discord/settings";
import { lhmSettings } from "../sources/lhm/settings";
import type { LhmSettings } from "../sources/lhm/settings";
import { mediaplayerSettings } from "../sources/mediaplayer/settings";
import type { MediaplayerSettings } from "../sources/mediaplayer/settings";
import { openrouterSettings } from "../sources/openrouter/settings";
import type { OpenrouterSettings } from "../sources/openrouter/settings";
import { adguardhomeSettings } from "../sources/adguardhome/settings";
import type { AdguardhomeSettings } from "../sources/adguardhome/settings";
import { uptimekumaSettings } from "../sources/uptimekuma/settings";
import type { UptimekumaSettings } from "../sources/uptimekuma/settings";
import { beszelSettings } from "../sources/beszel/settings";
import type { BeszelSettings } from "../sources/beszel/settings";
import { customapiSettings } from "../sources/customapi/settings";
import type { CustomapiSettings } from "../sources/customapi/settings";
import {
  cardOf,
  OwnModeSchema,
  isOwnMode,
  SavedOwnCardsSchema,
  withOwnCards,
} from "../sources/customapi/ownCards";
import type { OwnCard, OwnMode, OwnName } from "../sources/customapi/ownCards";
import { takeOutKeptCards, withKeptCards } from "../sources/customapi/keptCards";
import type { KeptCard } from "../sources/customapi/keptCards";
import { piholeSettings } from "../sources/pihole/settings";
import type { PiholeSettings } from "../sources/pihole/settings";
import { calendarSettings } from "../sources/calendar/settings";
import type { CalendarSettings } from "../sources/calendar/settings";
import { rssSettings } from "../sources/rss/settings";
import type { RssSettings } from "../sources/rss/settings";
import { steamSettings } from "../sources/steam/settings";
import type { SteamSettings } from "../sources/steam/settings";
import { unraidSettings } from "../sources/unraid/settings";
import type { UnraidSettings } from "../sources/unraid/settings";
import { weatherSettings } from "../sources/weather/settings";
import type { WeatherSettings } from "../sources/weather/settings";

export { takeOutKeptCards, TEMPLATE_MODES, withKeptCards };
export type { KeptCard, TemplateMode };

/** Brightness cap: the panel can overheat above this level. */
export const BRIGHTNESS_DEFAULT = 15;

/** The brightness of the LEDs on the back of a display, in percent, on a new installation. */
export const LED_BRIGHTNESS_DEFAULT = 50;
export const BRIGHTNESS_MAX = 60;

export const OrientationSchema = z.enum(["portrait", "landscape", "reverse_portrait", "reverse_landscape"]);
export type OrientationSetting = z.infer<typeof OrientationSchema>;

// The clock is the default source and comes first in the menus, the other card sources follow the app's own two.
const [CLOCK, ...OTHER_CARDS] = TEMPLATE_MODES;

/** The content modes that are there without any setup. "customapi" is none: each own card has a mode of its own. */
export const BuiltInModeSchema = z
  .enum(["test", CLOCK, "website", "gallery", ...OTHER_CARDS])
  .exclude(["customapi"]);
export type BuiltInMode = z.infer<typeof BuiltInModeSchema>;

export const ScreenModeSchema = z.union([BuiltInModeSchema, OwnModeSchema]);
export type ScreenModeSetting = z.infer<typeof ScreenModeSchema>;

/**
 * The source a content mode belongs to: a mode is one, except that all own cards belong to the same one.
 * @param mode the content mode
 * @returns the source
 */
export function sourceOf<M extends ScreenModeSetting>(mode: M): Exclude<M, OwnMode> | "customapi" {
  return isOwnMode(mode) ? "customapi" : (mode as Exclude<M, OwnMode>);
}

/**
 * The card source a content mode belongs to.
 * @param mode the content mode
 * @returns the source, null for the modes without a card (test pattern, website, gallery)
 */
export function cardSource(mode: ScreenModeSetting): TemplateMode | null {
  const source = sourceOf(mode);
  return TEMPLATE_MODES.find((name) => name === source) ?? null;
}

/** The built-in modes the user is offered: every one except the test pattern. */
export const BuiltInSourceSchema = BuiltInModeSchema.exclude(["test"]);

/**
 * The content sources the Content Source Switcher can rotate through: the built-in ones and the own cards. Derived
 * from BuiltInModeSchema, so a new mode automatically becomes a switcher source (its title is the badge label).
 */
export const SwitcherSourceSchema = z.union([BuiltInSourceSchema, OwnModeSchema]);
export type SwitcherSource = z.infer<typeof SwitcherSourceSchema>;

/** Selectable rotation intervals of the Content Source Switcher, in minutes (the first is the default). */
export const SWITCHER_INTERVALS_MIN = [1, 2, 5, 10] as const;
export const SwitcherIntervalSchema = z.union([z.literal(1), z.literal(2), z.literal(5), z.literal(10)]);
export type SwitcherIntervalMin = z.infer<typeof SwitcherIntervalSchema>;

/** A scroll offset of the website page in CSS pixels (D54). */
export const ScrollOffsetSchema = z.number().int().min(0).max(1_000_000);

/** Where the website page is scrolled to: read from the setup window, applied to the display page. */
export const WebsiteScrollSchema = z.object({ x: ScrollOffsetSchema, y: ScrollOffsetSchema });
export type WebsiteScroll = z.infer<typeof WebsiteScrollSchema>;

/** The scroll position of a website, saved with its address: another address starts at the top. */
export const SavedWebsiteScrollSchema = WebsiteScrollSchema.extend({ url: z.string().max(2048) });
export type SavedWebsiteScroll = z.infer<typeof SavedWebsiteScrollSchema>;

/** The longest rotation: more than there are sources. */
export const SWITCHER_ORDER_MAX = 32;

/** The rotation list: unique switcher sources in display order (duplicates from a tampered payload are dropped). */
export const SwitcherOrderSchema = z
  .array(SwitcherSourceSchema)
  .max(SWITCHER_ORDER_MAX)
  .transform((order) => [...new Set(order)]);

/**
 * The rotation as an older version saved it: an entry this version does not know (a source that was removed, D76) is
 * dropped, the rest of the rotation stays.
 */
const SavedSwitcherOrderSchema = z
  .array(SwitcherSourceSchema.nullable().catch(null))
  .transform((order) => order.filter((entry) => entry !== null))
  .pipe(SwitcherOrderSchema)
  .default([]);

export const AppSettingsSchema = z.object({
  // A level saved under an older, higher cap (up to 100) is lowered to the cap instead of being thrown away.
  brightness: z
    .number()
    .min(0)
    .max(100)
    .transform((level) => Math.min(level, BRIGHTNESS_MAX)),
  orientation: OrientationSchema,
  // The brightness of the LEDs on the back of a display that has them, 0 = off. Their colour is the primary colour of
  // the app (`shared/appearance/ledColor.ts`).
  ledBrightness: z.number().int().min(0).max(100).default(LED_BRIGHTNESS_DEFAULT),
  screenMode: ScreenModeSchema,
  websiteUrl: z.string().max(2048),
  galleryFolder: z.string().max(4096),
  galleryDurationSec: z.number().int().min(10).max(120),
  galleryCover: z.boolean(),
  // The card sources: each keeps its fields in its own folder.
  ...clockSettings,
  ...steamSettings,
  ...openrouterSettings,
  ...unraidSettings,
  ...weatherSettings,
  ...lhmSettings,
  ...rssSettings,
  ...calendarSettings,
  ...discordSettings,
  ...piholeSettings,
  ...adguardhomeSettings,
  ...uptimekumaSettings,
  ...beszelSettings,
  ...customapiSettings,
  ...mediaplayerSettings,
  // Added with the Content Source Switcher: same rule. Off by default; the rotation list starts empty.
  switcherEnabled: z.boolean().default(false),
  switcherIntervalMin: SwitcherIntervalSchema.default(1),
  switcherOrder: SwitcherOrderSchema.default([]),
  // Added with the app colours: same rule. The slider positions of the two accents of the window.
  appHuePrimary: HueSchema.default(APP_DEFAULT_STYLE.primary),
  appHueSecondary: HueSchema.default(APP_DEFAULT_STYLE.secondary),
  // Added with the Windows colours: same rule. The two app sliders above keep the user's own colours
  // while this is on; the window then shows the Windows accent colour instead. Off by default.
  appUseWindowColors: z.boolean().default(false),
  // Added with the colour cycle: same rule. When the cycle started, in milliseconds since 1970 (null = off). While
  // it runs, the primary colour moves one step along the colour wheel every second and the secondary colour is the
  // complementary one (`shared/appearance/colorCycle.ts`); the two app sliders above keep the user's own colours meanwhile.
  appColorCycleSince: z.number().int().min(0).nullable().default(null),
  // Added with the website setup window (D54): same rule. Where the page was scrolled to in the setup window (null = top).
  websiteScroll: SavedWebsiteScrollSchema.nullable().default(null),
  // Added with the dark mode (D74): same rule. Off by default; the period is in minutes since midnight, 00:00 to 00:00 is all day.
  darkModeEnabled: z.boolean().default(DARK_MODE_DEFAULT.enabled),
  darkModeFrom: DayMinuteSchema.default(DARK_MODE_DEFAULT.from),
  darkModeTo: DayMinuteSchema.default(DARK_MODE_DEFAULT.to),
  // Added with the other display models (D101): same rule. The model of a display that cannot be recognised for sure.
  displayModel: z.enum(DISPLAY_MODELS).default("auto"),
});

/** Fully validated settings shape (derived from the schema). */
export type AppSettings = z.infer<typeof AppSettingsSchema>;

/** The settings of all card sources together. */
export type SourceSettings = ClockSettings &
  SteamSettings &
  OpenrouterSettings &
  UnraidSettings &
  WeatherSettings &
  LhmSettings &
  RssSettings &
  CalendarSettings &
  DiscordSettings &
  PiholeSettings &
  AdguardhomeSettings &
  UptimekumaSettings &
  BeszelSettings &
  CustomapiSettings &
  MediaplayerSettings;

/** The settings of a new installation. The fields without a value here take the default of their schema. */
export const DEFAULT_SETTINGS: AppSettings = AppSettingsSchema.parse({
  brightness: BRIGHTNESS_DEFAULT,
  orientation: "portrait",
  screenMode: "clock",
  websiteUrl: "",
  galleryFolder: "",
  galleryDurationSec: 30,
  galleryCover: false,
});

type LenientShape<S> = { [K in keyof S]: S[K] extends z.ZodType ? z.ZodCatch<S[K]> : never };

/**
 * Give every field its default for a missing or invalid value.
 * @param shape the fields of the settings
 * @returns the same fields, none of which can fail
 */
function lenientFields<S extends typeof AppSettingsSchema.shape>(shape: S): LenientShape<S> {
  const defaults: Readonly<Record<string, unknown>> = DEFAULT_SETTINGS;
  return Object.fromEntries(
    Object.entries(shape).map(([key, field]) => [key, (field as z.ZodType).catch(defaults[key])]),
  ) as LenientShape<S>;
}

/**
 * Lenient variant of AppSettingsSchema for loading: every field falls back to
 * its default on its own when missing or invalid, so one corrupt value (e.g.
 * written by an older version) does not discard all other saved settings.
 */
const LenientSettingsSchema = z.object({
  ...lenientFields(AppSettingsSchema.shape),
  // The test pattern is no longer offered (it stays reachable in dev builds, see `__turing.showTestPattern`):
  // a saved "test" starts the clock instead, so the dropdown never shows a mode it does not list.
  screenMode: AppSettingsSchema.shape.screenMode
    .catch(DEFAULT_SETTINGS.screenMode)
    .transform((mode) => (mode === "test" ? DEFAULT_SETTINGS.screenMode : mode)),
  switcherOrder: SavedSwitcherOrderSchema.catch(DEFAULT_SETTINGS.switcherOrder),
  customapiCards: SavedOwnCardsSchema.catch(DEFAULT_SETTINGS.customapiCards),
}) satisfies z.ZodType<AppSettings>;

/**
 * Validate an unknown raw value (e.g. the parsed settings file) as
 * settings. Valid fields are kept; each missing or invalid field falls back
 * to its DEFAULT_SETTINGS value individually. `null` is returned when the
 * value is not an object at all (e.g. corrupted JSON that parsed to a
 * string/number/array).
 * @param raw the unvalidated payload (typically JSON.parse of the settings file)
 * @returns the validated settings, or null when the payload is not an object
 */
export function parseSettings(raw: unknown): AppSettings | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  return withoutGoneCards(LenientSettingsSchema.parse(withOwnCards(raw)));
}

/**
 * Whether a content mode can be chosen: an own card has to be there.
 * @param mode the content mode
 * @param cards the own cards
 * @returns false for an own card that is gone
 */
export function modeExists(mode: ScreenModeSetting, cards: readonly OwnCard[]): boolean {
  return !isOwnMode(mode) || cardOf(cards, mode) !== undefined;
}

/**
 * Take own cards that are gone out of the selection and the rotation; the clock takes the place of a selected one.
 * @param settings the settings
 * @returns the settings
 */
export function withoutGoneCards(settings: AppSettings): AppSettings {
  const { customapiCards: cards } = settings;
  return {
    ...settings,
    screenMode: modeExists(settings.screenMode, cards) ? settings.screenMode : DEFAULT_SETTINGS.screenMode,
    switcherOrder: settings.switcherOrder.filter((mode) => modeExists(mode, cards)),
  };
}

/**
 * The settings whose saved value is not valid (the default takes its place). A missing one is none: an older version
 * did not know it. Only names, so that they may be logged.
 * @param raw the unvalidated payload
 * @returns the names of the fields
 */
export function invalidSettings(raw: object): string[] {
  const values = new Map<string, unknown>(Object.entries(withOwnCards(raw)));
  const fields = { ...AppSettingsSchema.shape, switcherOrder: SavedSwitcherOrderSchema };
  return Object.entries(fields)
    .filter(([name, field]) => values.has(name) && !field.safeParse(values.get(name)).success)
    .map(([name]) => name);
}

/**
 * Map a <select> value to a screen mode (unknown values → "clock").
 * @param value the raw select value
 * @returns the validated screen mode
 */
export function parseScreenMode(value: string): ScreenModeSetting {
  return ScreenModeSchema.catch("clock").parse(value);
}

/**
 * Map a <select> value to an orientation (unknown values → "portrait").
 * @param value the raw select value
 * @returns the validated orientation
 */
export function parseOrientationSetting(value: string): OrientationSetting {
  return OrientationSchema.catch("portrait").parse(value);
}

/**
 * Map a <select> value to a display model (unknown values → "auto").
 * @param value the raw select value
 * @returns the validated model
 */
export function parseDisplayModel(value: string): DisplayModel {
  return z.enum(DISPLAY_MODELS).catch("auto").parse(value);
}

/**
 * The UI title of a content mode in the language of this process.
 * @param mode the content mode
 * @param names the names of the own cards
 * @returns the title (preview header, tray menu entry, switcher badge)
 */
export function screenModeTitle(mode: ScreenModeSetting, names: readonly OwnName[]): string {
  if (!isOwnMode(mode)) return t(`mode.${mode}`);
  return names.find((own) => own.mode === mode)?.name ?? t("mode.customapi");
}

/** What is configured (input of availableScreenModes). */
export interface ScreenModeSources {
  /** Text of the website URL input. */
  readonly websiteUrl: string;
  /** Selected gallery folder ("" when none). */
  readonly galleryFolder: string;
  /**
   * Whether a card source is set up (the `ready` rule of the source table, registry.ts).
   * @param mode the card source
   * @returns true when it can be started
   */
  readonly cardReady: (mode: Exclude<TemplateMode, "customapi">) => boolean;
  /** The own cards that can be started. */
  readonly ownModes: readonly OwnMode[];
}

/**
 * Content modes that are set up and can be started right away (the test pattern is not offered): a website needs a
 * valid http(s) URL, the gallery a folder, a card source what its row of the source table asks for.
 * @param sources what is configured
 * @returns the usable modes, in menu order
 */
export function availableScreenModes(sources: ScreenModeSources): SwitcherSource[] {
  const builtIn = BuiltInSourceSchema.options.filter((mode) => {
    if (mode === "website") return isHttpUrl(sources.websiteUrl);
    if (mode === "gallery") return sources.galleryFolder.trim() !== "";
    return sources.cardReady(mode);
  });
  return [...builtIn, ...sources.ownModes];
}

/**
 * True for a parseable http(s) URL (the only schemes the website view loads).
 * @param value the raw URL text
 * @returns whether the value is an http or https URL
 */
function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value.trim());
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

/** True when the payload covers all required settings keys (saved at least
 *  once). Used by the main process to decide whether an autostart launch can
 *  start hidden in the tray.
 *  @param raw the unvalidated payload
 *  @returns true when the payload passes the full AppSettingsSchema */
export function hasCompleteSettings(raw: unknown): boolean {
  const current = typeof raw === "object" && raw !== null ? withOwnCards(raw) : raw;
  return AppSettingsSchema.extend({ switcherOrder: SavedSwitcherOrderSchema }).safeParse(current).success;
}
