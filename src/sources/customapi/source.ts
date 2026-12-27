/** What the app and the server need to know about the Custom API source: its page, settings, secret and when it is set up. */

import type { SourceDescriptor } from "../../sourcekit/sourceDescriptor";
import { CONNECTION_PATTERN } from "./connection";
import { CUSTOMAPI_MAX_INTERVAL_S, CUSTOMAPI_MIN_INTERVAL_S } from "./intervals";
import { CustomapiCardSchema } from "./model";

export const customapiSource = {
  templateDir: "customapi",
  cardSchema: CustomapiCardSchema,
  settingKeys: ["customapiCards"],
  // The user sets the interval.
  refresh: { everyMs: [CUSTOMAPI_MIN_INTERVAL_S * 1000, CUSTOMAPI_MAX_INTERVAL_S * 1000], live: false },
  followsAppColors: true,
  // The one of the first card; the other cards have files of their own (host/connections.ts).
  secret: {
    file: "customapi-connection.bin",
    pattern: CONNECTION_PATTERN,
    label: "secret.connection",
    variable: "CUSTOMAPI_CONNECTION",
    optional: false,
    // The address is a part of the secret, so the login cannot go to another one.
    address: null,
  },
  ready: (settings, hasSecret) => hasSecret && settings.customapiCards.length > 0,
} as const satisfies SourceDescriptor;
