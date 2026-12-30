/**
 * Zod schemas for every IPC channel between renderer and main: the argument
 * tuples the main process accepts, and the result shapes the renderer gets
 * back. The TypeScript types used by preload/renderer (bridges.ts) are derived
 * from these schemas, so the runtime checks and the static types cannot drift.
 *
 * Shape checks live here; semantic checks that need more context (URL scheme,
 * UNC paths, sandbox root) stay in src/core/security.ts.
 */

import * as z from "zod";
import { LanguagePreferenceSchema } from "./i18n/languages";
import { InfoLinkUrlSchema } from "./app/infoLinks";
import type { LogLevel } from "./diagnostics/logger";
import { ReportContextSchema } from "./diagnostics/report";
import { AppSettingsSchema, BuiltInModeSchema, ScreenModeSchema, ScrollOffsetSchema } from "./settings";
import type { TemplateMode } from "../sources/names";
import { calendarIpc } from "../sources/calendar/ipc";
import { clockIpc } from "../sources/clock/ipc";
import { discordIpc } from "../sources/discord/ipc";
import { lhmIpc } from "../sources/lhm/ipc";
import { mediaplayerIpc } from "../sources/mediaplayer/ipc";
import { openrouterIpc } from "../sources/openrouter/ipc";
import { adguardhomeIpc } from "../sources/adguardhome/ipc";
import { uptimekumaIpc } from "../sources/uptimekuma/ipc";
import { beszelIpc } from "../sources/beszel/ipc";
import { customapiIpc } from "../sources/customapi/ipc";
import { OWN_CARDS_MAX, OwnNameSchema } from "../sources/customapi/ownCards";
import { piholeIpc } from "../sources/pihole/ipc";
import { rssIpc } from "../sources/rss/ipc";
import { steamIpc } from "../sources/steam/ipc";
import { unraidIpc } from "../sources/unraid/ipc";
import { weatherIpc } from "../sources/weather/ipc";

export const LogLevelSchema = z.enum(["debug", "info", "notice", "warn", "error"]);
// Compile-time guard: the schema must list exactly the logger's levels.
const LOG_LEVELS_MATCH: [z.infer<typeof LogLevelSchema>] extends [LogLevel]
  ? [LogLevel] extends [z.infer<typeof LogLevelSchema>]
    ? true
    : never
  : never = true;
void LOG_LEVELS_MATCH;

/** Requested screenshot/frame dimension in pixels (one side of the display; the longest has 2560). */
const DimensionSchema = z.number().int().min(1).max(4096);
/** Captured bitmap dimension (the view's DIP size; generous upper bound). */
const BitmapDimensionSchema = z.number().int().min(1).max(8192);
/** The content width of the main window in DIPs (generous upper bound, the main process limits it to the screen). */
const WindowWidthSchema = z.number().int().min(1).max(8192);
/** How far the setup window's frame page is scrolled, in DIPs (generous upper bound). */
const FrameScrollSchema = z.number().int().min(0).max(16384);
/** Filesystem path as sent by the renderer (bounded length). */
const FsPathSchema = z.string().min(1).max(4096);

/**
 * What the window changed in the settings: the names are checked here, the values one by one by the settings store. The
 * own cards are not among them, they are changed one at a time (`customapi:change`).
 */
export const SettingsPatchSchema = z.partialRecord(
  AppSettingsSchema.keyof().exclude(["customapiCards"]),
  z.unknown(),
);

/** Longest renderer log message the main process accepts; the renderer cuts longer ones (a long stack) to fit. */
export const LOG_MESSAGE_MAX_CHARS = 4096;

/** Argument tuples per channel, as received by the main process. */
export const IpcArgsSchemas = {
  "log:append": z.tuple([LogLevelSchema, z.string().max(LOG_MESSAGE_MAX_CHARS)]),
  "app:isPackaged": z.tuple([]),
  "app:getVersion": z.tuple([]),
  // The accent colour of Windows (answered with an `RRGGBBAA` text or null; the renderer validates the answer).
  "app:getAccentColor": z.tuple([]),
  // The problem report goes to the clipboard; the renderer only adds what the main process cannot know.
  "app:copyReport": z.tuple([ReportContextSchema]),
  // The browser opens a new issue; the main process builds the address, the renderer passes no text of its own.
  "app:openIssue": z.tuple([ReportContextSchema]),
  // An address of an info text, opened in the browser (only the allowed ones, see infoLinks.ts).
  "app:openExternal": z.tuple([InfoLinkUrlSchema]),
  // The page shows the saved settings and is complete.
  "app:settings-ready": z.tuple([]),
  // The settings: read once when the page opens (the renderer validates the answer), then only what changes is sent.
  "settings:load": z.tuple([]),
  "settings:save": z.tuple([SettingsPatchSchema]),
  // The answer to the event `system:quit`: the display is off and its port closed, the app may quit.
  "app:displayReleased": z.tuple([]),
  // Hardware or software rendering: the saved choice and the one of this run, saving a choice, restarting to apply it.
  "app:getRendering": z.tuple([]),
  "app:setSoftwareRendering": z.tuple([z.boolean()]),
  "app:restart": z.tuple([]),
  // The update check (D84): what is known, the on/off choice, a check now, the page of the found version.
  "update:status": z.tuple([]),
  "update:setAutomatic": z.tuple([z.boolean()]),
  "update:check": z.tuple([]),
  "update:openRelease": z.tuple([]),
  // The language of the app: read once at the start of a page (synchronously), and the user's choice.
  "app:getLanguage": z.tuple([]),
  "app:setLanguage": z.tuple([LanguagePreferenceSchema]),
  // Usable content modes, the active one and the names of the own cards, for the tray menu shortcuts.
  "tray:modes": z.tuple([
    z.array(ScreenModeSchema).max(BuiltInModeSchema.options.length + OWN_CARDS_MAX),
    ScreenModeSchema,
    z.array(OwnNameSchema).max(OWN_CARDS_MAX),
  ]),
  // The address and where to scroll the page to (x, y in CSS pixels; 0, 0 = top).
  "website:load": z.tuple([z.string().max(2048), ScrollOffsetSchema, ScrollOffsetSchema]),
  "website:setup": z.tuple([z.string().max(2048), ScrollOffsetSchema, ScrollOffsetSchema]),
  // The frame size of the display and whether it is round: the cards and the website render offscreen at this size (D53, D54).
  "view:setLayoutSize": z.tuple([DimensionSchema, DimensionSchema, z.boolean()]),
  // The content width the main window needs to show the preview without cutting it off (D52).
  "view:fitWindow": z.tuple([WindowWidthSchema]),
  // From the frame page of the website's setup window (D55): where it is scrolled to (x, y). The sender is checked
  // by the setup window (its own frame page), not by the main-renderer check.
  "setupFrame:scroll": z.tuple([FrameScrollSchema, FrameScrollSchema]),
  "website:clear": z.tuple([]),
  "website:capture": z.tuple([]),
  "gallery:pickFolder": z.tuple([]),
  "gallery:useFolder": z.tuple([FsPathSchema]),
  "gallery:readImage": z.tuple([FsPathSchema]),
  // The card sources: each declares its channels in its own folder.
  ...clockIpc,
  ...steamIpc,
  ...openrouterIpc,
  ...unraidIpc,
  ...weatherIpc,
  ...lhmIpc,
  ...rssIpc,
  ...calendarIpc,
  ...discordIpc,
  ...piholeIpc,
  ...adguardhomeIpc,
  ...uptimekumaIpc,
  ...beszelIpc,
  ...customapiIpc,
  ...mediaplayerIpc,
  // Sent by a template page itself (not the main renderer) after it painted.
  "template:rendered": z.tuple([]),
} as const;

export type IpcChannel = keyof typeof IpcArgsSchemas;
/** The channels of the card sources (`<name>:<action>`). */
export type SourceChannel = Extract<IpcChannel, `${TemplateMode}:${string}`>;
export type IpcArgs<C extends IpcChannel> = z.infer<(typeof IpcArgsSchemas)[C]>;

/**
 * Validate the raw arguments of an IPC message against its channel schema.
 * @param channel the IPC channel name
 * @param args the raw arguments after the event (untrusted)
 * @returns the typed argument tuple
 * @throws Error when the arguments do not match the channel schema
 */
export function parseIpcArgs<C extends IpcChannel>(channel: C, args: readonly unknown[]): IpcArgs<C> {
  const result = IpcArgsSchemas[channel].safeParse(args);
  if (!result.success) throw new Error(`Invalid IPC arguments for "${channel}".`);
  return result.data as IpcArgs<C>;
}

/**
 * Like parseIpcArgs, for fire-and-forget channels (ipcMain.on) where an
 * invalid message is simply dropped.
 * @param channel the IPC channel name
 * @param args the raw arguments after the event (untrusted)
 * @returns the typed argument tuple, or null when invalid
 */
export function tryParseIpcArgs<C extends IpcChannel>(
  channel: C,
  args: readonly unknown[],
): IpcArgs<C> | null {
  const result = IpcArgsSchemas[channel].safeParse(args);
  return result.success ? (result.data as IpcArgs<C>) : null;
}

/** Result of a website frame capture: either "unchanged" or a new raw frame
 *  (BGRA on Windows) with its size. */
export const WebsiteCaptureResultSchema = z.discriminatedUnion("changed", [
  z.object({ changed: z.literal(false) }),
  z.object({
    changed: z.literal(true),
    width: BitmapDimensionSchema,
    height: BitmapDimensionSchema,
    // custom instead of z.instanceof: the main process hands over a Node
    // Buffer (Uint8Array<ArrayBufferLike>); over IPC it arrives as Uint8Array.
    data: z.custom<Uint8Array>((value) => value instanceof Uint8Array, "Uint8Array expected"),
  }),
]);
export type WebsiteCaptureResult = z.infer<typeof WebsiteCaptureResultSchema>;

/** A scanned gallery folder: its path and the sorted image file paths. */
export const GalleryFolderSchema = z.object({
  folder: FsPathSchema,
  files: z.array(FsPathSchema),
});
export type GalleryFolder = z.infer<typeof GalleryFolderSchema>;
