/**
 * The state that many modules of the window share: the session to the display, the display itself and the content mode.
 * What belongs to one part of the window is next to it: galleryState.ts, websiteState.ts, switcherState.ts,
 * sceneState.ts, the phase of the connection in connectionMachine.ts, and what only one card source remembers in the
 * options/state.ts of its folder.
 */

import type { DisplaySize, PanelCapabilities, PanelDriver } from "../shared/display/panelDriver";
import { DEFAULT_CAPABILITIES, Orientation, TURING_3_5_SIZE } from "../shared/display/panelDriver";
import type { DisplayModel } from "../shared/display/displayModels";
import type { DisplayPort } from "./displayPorts";
import type { DarkModeSetting } from "../shared/display/darkMode";
import { DARK_MODE_DEFAULT } from "../shared/display/darkMode";
import type { SendLoop } from "../shared/display/sendLoop";
import type { ScreenModeSetting } from "../shared/settings";

/** Content mode; derived from the settings schema (single source of truth). */
export type ScreenMode = ScreenModeSetting;

export interface RendererState {
  // The session (serialSession.ts opens and closes it).
  lcd: PanelDriver | null;
  serialPort: DisplayPort | null;
  // Frame-dropping transfer loop. Owns serialization of the diff+send
  // pipeline: submissions keep only the newest frame, so the serial link can
  // never build up backlog while a slow (full-frame) transfer is running.
  sendLoop: SendLoop | null;

  // The display.
  currentOrientation: Orientation;
  // The model the user picked, for a display that cannot be recognised for sure (persisted).
  displayModel: DisplayModel;
  // The size a sleeping Rev C panel named: awake it does not name it any more (displayPorts.ts).
  wokenSize: DisplaySize | null;
  // The size of the display in portrait, as lcd.initSize() reported it (the 3.5" until a panel says otherwise).
  displaySize: DisplaySize;
  // What the connected panel can do; the last one's while there is no connection.
  capabilities: PanelCapabilities;
  // The dark mode of the settings (persisted).
  darkMode: DarkModeSetting;

  // The content.
  screenMode: ScreenMode;
  // The mode whose page (the website or a card) is open, null while none is: ask isViewOpen() (activeView.ts).
  activeView: ScreenMode | null;
  // The editor of a source is open (contentHold.ts): its picture of the display must not change to another source.
  editorOpen: boolean;

  // The window.
  settingsApplied: boolean;
  // Development builds only (D50): list the simulated displays in the port dropdown.
  simulatedDisplaysEnabled: boolean;
  // Whether the user can see the window (not in the tray, not minimized), as the main process reports it: only then is
  // the scene blitted to the preview. document.hidden cannot tell, because background throttling is off.
  windowVisible: boolean;
  // Animation loop state. Only one loop can be active, even if the user
  // toggles animation while a serial transfer is in progress.
  animEnabled: boolean;
  animLoopRunning: boolean;
}

export const state: RendererState = {
  lcd: null,
  serialPort: null,
  sendLoop: null,
  currentOrientation: Orientation.PORTRAIT,
  displayModel: "auto",
  wokenSize: null,
  displaySize: TURING_3_5_SIZE,
  capabilities: DEFAULT_CAPABILITIES,
  darkMode: DARK_MODE_DEFAULT,
  screenMode: "clock",
  activeView: null,
  editorOpen: false,
  settingsApplied: false,
  simulatedDisplaysEnabled: false,
  windowVisible: true,
  animEnabled: false,
  animLoopRunning: false,
};
