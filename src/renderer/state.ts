/**
 * Central mutable state for the renderer process. Split out of renderer.ts so
 * the connection, scene, gallery, website and settings modules share one
 * explicit state container instead of scattered module-level `let` bindings.
 * The phase of the connection is not here: connectionMachine.ts owns it. What only one card source remembers is in the
 * options/state.ts of its folder.
 */

import type { DisplaySize, PanelCapabilities, PanelDriver } from "../shared/display/panelDriver";
import { DEFAULT_CAPABILITIES, Orientation, TURING_3_5_SIZE } from "../shared/display/panelDriver";
import type { DisplayModel } from "../shared/display/displayModels";
import type { DisplayPort } from "./displayPorts";
import type { DarkModeSetting } from "../shared/display/darkMode";
import { DARK_MODE_DEFAULT } from "../shared/display/darkMode";
import type { PixelDiff } from "../shared/display/pixelDiff";
import type { SendLoop } from "../shared/display/sendLoop";
import type { FrameConverter } from "../shared/display/frameConverter";
import { TransferHistory } from "../shared/display/transferHistory";
import type {
  SavedWebsiteScroll,
  ScreenModeSetting,
  SwitcherIntervalMin,
  SwitcherSource,
} from "../shared/settings";

/** Content mode; derived from the settings schema (single source of truth). */
export type ScreenMode = ScreenModeSetting;

/** A gallery image, scaled once into a canvas of the display's frame size. It is only valid for that size and fit mode. */
export interface GalleryPicture {
  readonly canvas: HTMLCanvasElement;
  /** The fit mode it was scaled with (see galleryCover). */
  readonly cover: boolean;
}

export interface RendererState {
  lcd: PanelDriver | null;
  serialPort: DisplayPort | null;
  // The ports of the dropdown, in its order: the connected displays, then (development builds) the simulated ones.
  availablePorts: DisplayPort[];
  // Development builds only (D50): list the simulated displays in the port dropdown.
  simulatedDisplaysEnabled: boolean;
  portPollTimer: ReturnType<typeof setInterval> | null;
  isRefreshingPorts: boolean;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  // Drains the port's readable stream so unexpected device data (Rev A never
  // sends, but a misbehaving/other panel might) cannot accumulate in
  // Chromium's internal buffer and stall the link.
  readerRef: ReadableStreamDefaultReader<Uint8Array> | null;
  settingsApplied: boolean;
  serialUnavailableLogged: boolean;
  screenMode: ScreenMode;
  websiteUrl: string;
  // The mode whose page (the website or a card) is open, null while none is: ask isViewOpen() (activeView.ts).
  activeView: ScreenMode | null;
  // Where the website was scrolled to in the setup window, with its address (persisted; null = top).
  websiteScroll: SavedWebsiteScroll | null;
  // Content Source Switcher (persisted in the settings): on/off, minutes per source, rotation order.
  switcherEnabled: boolean;
  switcherIntervalMin: SwitcherIntervalMin;
  switcherOrder: SwitcherSource[];
  // The website's setup window is open (D54): nothing switches the content meanwhile, because leaving the
  // website mode would close the window in the middle of a login.
  websiteSetupOpen: boolean;
  // The editor of a source is open (contentHold.ts): its picture of the display must not change to another source.
  editorOpen: boolean;
  websiteCaptureInProgress: boolean;
  // A capture was asked for while another one was running: it is repeated once that one ends.
  websiteCaptureQueued: boolean;
  websiteCaptureErrorLogged: boolean;
  websiteSizeMismatchLogged: boolean;

  // Image gallery state.
  galleryFiles: string[];
  galleryIndex: number;
  galleryDurationMs: number;
  galleryImage: GalleryPicture | null;
  galleryNextImage: GalleryPicture | null;
  galleryNextIndex: number;
  /** When the gallery last switched images (performance.now() time, monotonic). */
  galleryLastSwitchAt: number;
  galleryLoadFailedLogged: boolean;
  // true = object-fit: cover (image fills the screen, overflow cropped);
  // false = contain (whole image visible, letterbox bars).
  galleryCover: boolean;
  // Frame-dropping transfer loop. Owns serialization of the diff+send
  // pipeline: submissions keep only the newest frame, so the serial link can
  // never build up backlog while a slow (full-frame) transfer is running.
  sendLoop: SendLoop | null;
  currentOrientation: Orientation;
  // The model the user picked, for a display that cannot be recognised for sure (persisted).
  displayModel: DisplayModel;
  // The size a sleeping Rev C panel named: awake it does not name it any more (displayPorts.ts).
  wokenSize: DisplaySize | null;
  // The size of the display in portrait, as lcd.initSize() reported it (the 3.5" until a panel says otherwise).
  displaySize: DisplaySize;
  // What the connected panel can do; the last one's while there is no connection.
  capabilities: PanelCapabilities;
  writerRef: WritableStreamDefaultWriter<Uint8Array> | null;

  // The dark mode of the settings (persisted) and whether the last frame captured for the panel was darkened.
  darkMode: DarkModeSetting;
  darkShown: boolean;

  // The white and black pictures against image retention are running (controls/imageRetention.ts): no content is sent.
  retentionRunning: boolean;

  // Converts a picture into the pixel format of the panel. Sized for one frame of the display (the same pixel
  // count in both orientations), so that not every frame allocates its own buffer.
  frameConverter: FrameConverter | null;

  // Offscreen scene canvas: the single source of truth that is both sent to
  // the smart screen and (only when the window is visible) blitted to the
  // preview. Keeping GUI rendering separate lets the tray send screen updates
  // without touching the visible canvas.
  sceneCanvas: HTMLCanvasElement | null;
  sceneCtx: CanvasRenderingContext2D | null;

  // Whether the user can see the window (not in the tray, not minimized), as the main process reports it: only then is
  // the scene blitted to the preview. document.hidden cannot tell, because background throttling is off.
  windowVisible: boolean;

  // Scratch canvas used to convert the raw BGRA capture bitmap (main process)
  // into a drawImage-able surface before scaling it into the scene canvas.
  websiteScratchCanvas: HTMLCanvasElement | null;

  // True while a freshly captured page (website, card) or a newly drawn gallery image is waiting to be sent by
  // renderDiff(). With the main-process change detection unchanged
  // pages never reach the renderer, so sendChangedFrame() can skip the full
  // readback+convert and only run when a new frame actually arrived.
  websiteFrameDirty: boolean;

  // True once a captured view frame was drawn into the scene since the scene was last
  // prepared (prepareWebsiteScene fills it black). A black placeholder scene must never
  // be sent to the device: renderDiff() after a hold only runs when this is set.
  viewFrameDrawn: boolean;

  // Timestamp (ms) until which no frame is sent to the device: after a screen
  // switch the HTML view needs a moment to render completely, otherwise the
  // display shows black or just the background (see holdDeviceFrames).
  /** Until when no frame goes to the panel (performance.now() time, monotonic). */
  deviceHoldUntil: number;

  // Static background (grid, rulers, colour swatches) drawn once and reused.
  bgCanvas: HTMLCanvasElement | null;
  // Pixel-diff abstraction: tracks the last frame sent to the device.
  pixelDiff: PixelDiff | null;

  // Animation loop state. Only one loop can be active, even if the user
  // toggles animation while a serial transfer is in progress.
  animEnabled: boolean;
  animLoopRunning: boolean;
  lastDiffLog: number;
  // The last transfers to the display (kind, size, duration), shown in the transfer chart.
  transferHistory: TransferHistory;
}

export const state: RendererState = {
  lcd: null,
  serialPort: null,
  availablePorts: [],
  simulatedDisplaysEnabled: false,
  portPollTimer: null,
  isRefreshingPorts: false,
  reconnectTimer: null,
  readerRef: null,
  settingsApplied: false,
  serialUnavailableLogged: false,
  screenMode: "clock",
  websiteUrl: "",
  websiteScroll: null,
  activeView: null,
  switcherEnabled: false,
  switcherIntervalMin: 1,
  switcherOrder: [],
  websiteSetupOpen: false,
  editorOpen: false,
  websiteCaptureInProgress: false,
  websiteCaptureQueued: false,
  websiteCaptureErrorLogged: false,
  websiteSizeMismatchLogged: false,
  galleryFiles: [],
  galleryIndex: -1,
  galleryDurationMs: 30000,
  galleryImage: null,
  galleryNextImage: null,
  galleryNextIndex: -1,
  galleryLastSwitchAt: 0,
  galleryLoadFailedLogged: false,
  galleryCover: false,
  sendLoop: null,
  currentOrientation: Orientation.PORTRAIT,
  displayModel: "auto",
  wokenSize: null,
  displaySize: TURING_3_5_SIZE,
  capabilities: DEFAULT_CAPABILITIES,
  writerRef: null,
  darkMode: DARK_MODE_DEFAULT,
  darkShown: false,
  retentionRunning: false,
  frameConverter: null,
  sceneCanvas: null,
  sceneCtx: null,
  windowVisible: true,
  websiteScratchCanvas: null,
  websiteFrameDirty: false,
  viewFrameDrawn: false,
  deviceHoldUntil: 0,
  bgCanvas: null,
  pixelDiff: null,
  animEnabled: false,
  animLoopRunning: false,
  lastDiffLog: 0,
  transferHistory: new TransferHistory(),
};
