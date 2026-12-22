/** Pure helper for error messages that came through Electron's IPC. */

import { errorMessage } from "../shared/diagnostics/errorMessage";

/**
 * Strip Electron's "Error invoking remote method ..." wrapper from an IPC error.
 * @param error the caught error
 * @returns the message meant for the user
 */
export function ipcErrorMessage(error: unknown): string {
  const raw = errorMessage(error);
  return raw.replace(/^Error invoking remote method '[^']*': (?:Error: )?/, "");
}
