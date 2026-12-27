/**
 * Tray menu shortcuts (renderer side): reports which content modes are set up
 * so the tray menu only offers usable sources, and applies a mode picked there.
 *
 * What a source needs is in the source table (sources/registry.ts); LibreHardwareMonitor also needs a first successful
 * load here.
 * Only "is a key stored" is known here — never the key itself.
 */

import { availableScreenModes, ScreenModeSchema } from "../shared/settings";
import type { ScreenModeSetting, TemplateMode } from "../shared/settings";
import { SOURCES } from "../sources/registry";
import type { SecretMode } from "../sources/registry";
import { ownNames } from "../sources/customapi/ownCards";
import { customapiState } from "../sources/customapi/options/state";
import { galleryFolderLabel, trayBridge, websiteUrlInput } from "./elements";
import { readSourceSettings, SOURCE_FORMS } from "./sourceForms";
import { state } from "./state";

/** The sources whose key, token or password is stored. */
const storedSecrets = new Set<TemplateMode>();
// Last report, so unchanged state does not cause IPC traffic or menu rebuilds.
let lastReport = "";

/**
 * The content modes that are set up right now (the test pattern always).
 * @returns the usable modes, in menu order
 */
export function getAvailableModes(): ScreenModeSetting[] {
  const settings = readSourceSettings();
  return availableScreenModes({
    websiteUrl: websiteUrlInput.value,
    galleryFolder: galleryFolderLabel.dataset.path ?? "",
    cardReady: (mode) => {
      if (SOURCE_FORMS[mode].offered?.() === false) return false;
      return SOURCES[mode].ready(settings, storedSecrets.has(mode));
    },
    ownCards: customapiState.cards.map(({ id }) => id).filter((id) => customapiState.stored.includes(id)),
  });
}

/**
 * Tell the tray menu which modes are usable and which one is active. Cheap to
 * call often: identical reports are dropped.
 */
export function syncTrayModes(): void {
  const available = getAvailableModes();
  const names = ownNames(customapiState.cards);
  const key = JSON.stringify([available, state.screenMode, names]);
  if (key === lastReport) return;
  lastReport = key;
  trayBridge.reportModes(available, state.screenMode, names);
}

/**
 * Remember whether the secret of a source is stored and refresh the tray menu.
 * @param mode the source
 * @param stored true when the main process holds its key, token or password
 */
export function setSecretStored(mode: SecretMode, stored: boolean): void {
  if (stored) storedSecrets.add(mode);
  else storedSecrets.delete(mode);
  syncTrayModes();
}

/**
 * Listen for modes picked in the tray menu.
 * @param select switches to the given mode (loads its content)
 */
export function wireTrayModes(select: (mode: ScreenModeSetting) => void): void {
  trayBridge.onSelectMode((value) => {
    const parsed = ScreenModeSchema.safeParse(value);
    if (parsed.success) select(parsed.data);
  });
}
