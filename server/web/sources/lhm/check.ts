/** What the form of LibreHardwareMonitor may send and when it is valid. */

import type { MessageKey } from "../../../../src/shared/i18n/messages";
import type { AppSettings } from "../../../../src/shared/settings";
import {
  LHM_ADDRESS_MAX_LENGTH,
  LHM_DEFAULT_PORT,
  LhmPasswordSchema,
  LhmPortSchema,
  LhmUserSchema,
  normalizeLhmEndpoint,
} from "../../../../src/sources/lhm/model";
import { formCheck, type FormCheck, pick } from "../../formCheck";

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
 * Check the login: both fields or none (which keeps a stored login). A user without a password, or the reverse, is
 * refused: the two are stored together.
 * @param typed what the user typed
 * @returns the text per field, null for one that is fine
 */
function checkLogin(typed: LhmTyped): Record<"user" | "secret", MessageKey | null> {
  if (typed.user === "" && typed.password === "") return { user: null, secret: null };
  return {
    user: LhmUserSchema.safeParse(typed.user).success ? null : "lhm.userInvalid",
    secret: LhmPasswordSchema.safeParse(typed.password).success ? null : "lhm.passwordMissing",
  };
}

/**
 * Check the form.
 * @param draft the settings of the controls
 * @param typed what the user typed
 * @returns what to send, or the text per wrong field
 */
export function checkLhm(draft: AppSettings, typed: LhmTyped): FormCheck {
  const lhmHost = typed.host.trim();
  const port = parsePort(typed.port);
  const hostFits =
    lhmHost.length <= LHM_ADDRESS_MAX_LENGTH && normalizeLhmEndpoint(lhmHost, LHM_DEFAULT_PORT) !== null;
  return formCheck(
    {
      lhmHost: hostFits ? null : "lhm.hostInvalid",
      port: port === null ? "lhm.portInvalid" : null,
      ...checkLogin(typed),
    },
    {
      lhmHost,
      ...(port === null ? {} : { lhmPort: port }),
      ...pick(draft, ["lhmTheme", "lhmUseAppColors", "lhmHue", "lhmHue2", "lhmLayout", "lhmHistory"]),
    },
    typed.user !== "" && typed.password !== ""
      ? [{ channel: "lhm:saveSecret", args: [typed.user, typed.password] }]
      : [],
  );
}
