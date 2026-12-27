/**
 * Tray menu entries for switching the content mode. Pure (no Electron runtime
 * import) so it can be unit tested; main.ts feeds the result into the menu.
 */

import type { MenuItemConstructorOptions } from "electron";
import { screenModeTitle } from "../shared/settings";
import type { ScreenModeSetting } from "../shared/settings";
import type { OwnName } from "../sources/customapi/ownCards";

/**
 * Radio entries (one per usable content mode) followed by a separator.
 * @param available the modes that are set up, in menu order
 * @param current the active mode
 * @param names the names of the own cards
 * @param onSelect called with the mode the user picked
 * @returns the entries, or an empty list when nothing was reported yet
 */
export function buildModeMenuItems(
  available: readonly ScreenModeSetting[],
  current: ScreenModeSetting,
  names: readonly OwnName[],
  onSelect: (mode: ScreenModeSetting) => void,
): MenuItemConstructorOptions[] {
  if (available.length === 0) return [];
  return [
    ...available.map((mode): MenuItemConstructorOptions => ({
      // A single "&" would mark a key and not be shown.
      label: screenModeTitle(mode, names).replaceAll("&", "&&"),
      type: "radio",
      checked: mode === current,
      click: () => onSelect(mode),
    })),
    { type: "separator" },
  ];
}
