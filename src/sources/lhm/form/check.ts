/** What the form of LibreHardwareMonitor may send and when it is valid. */

import type { AppSettings } from "../../../shared/settings";
import { LHM_ADDRESS_MAX_LENGTH, LHM_DEFAULT_PORT, LhmPortSchema, normalizeLhmEndpoint } from "../model";
import { checkLogin, formCheck, type FormCheck, pick, saveLogin } from "../../../sourcekit/form/check";

/** What the user typed. */
export interface LhmTyped {
  readonly host: string;
  readonly port: string;
  readonly user: string;
  readonly password: string;
}

/**
 * Read the port field; an empty one means the default.
 * @param text what the user typed
 * @returns the port, or null when it is not one
 */
export function parsePort(text: string): number | null {
  const value = text.trim();
  if (value === "") return LHM_DEFAULT_PORT;
  if (!/^\d{1,5}$/.test(value)) return null;
  const port = Number(value);
  return LhmPortSchema.safeParse(port).success ? port : null;
}

/**
 * Check the form. Loading it also marks the source as set up: only then the app offers it.
 * @param draft the settings of the controls
 * @param typed what the user typed
 * @returns what to send, or the text per wrong field
 */
export function checkLhm(draft: AppSettings, typed: LhmTyped): FormCheck {
  const lhmHost = typed.host.trim();
  const user = typed.user.trim();
  const port = parsePort(typed.port);
  const hostFits =
    lhmHost.length <= LHM_ADDRESS_MAX_LENGTH && normalizeLhmEndpoint(lhmHost, LHM_DEFAULT_PORT) !== null;
  return formCheck(
    {
      lhmHost: hostFits ? null : "lhm.hostInvalid",
      port: port === null ? "lhm.portInvalid" : null,
      ...checkLogin(user, typed.password, { user: "lhm.userInvalid", secret: "lhm.passwordMissing" }),
    },
    {
      lhmHost,
      ...(port === null ? {} : { lhmPort: port }),
      lhmConfigured: true,
      ...pick(draft, ["lhmTheme", "lhmUseAppColors", "lhmHue", "lhmHue2", "lhmLayout", "lhmHistory"]),
    },
    saveLogin("lhm:saveSecret", user, typed.password),
  );
}
