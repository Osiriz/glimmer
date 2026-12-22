/**
 * Pure view model for the connection UI (badge, connect button, orientation
 * button, live badge, preview dimming). The UI state is a discriminated union,
 * so impossible combinations (e.g. "connected" without a port) cannot exist.
 */

import { t } from "../shared/i18n/translate";

/** What the connection UI currently shows. */
export type ConnectionView =
  | { readonly kind: "idle" }
  | { readonly kind: "connecting" }
  | { readonly kind: "connected"; readonly portDesc: string }
  | { readonly kind: "error"; readonly message: string };

/** Value of the `data-state` attribute on the connection badge. */
export type ConnectionBadgeState = "idle" | "connecting" | "connected" | "error";

/** Everything the DOM layer needs to render a {@link ConnectionView}. */
export interface ConnectionPresentation {
  readonly badgeState: ConnectionBadgeState;
  readonly statusText: string;
  readonly buttonLabel: string;
  readonly buttonDisabled: boolean;
  readonly liveText: string;
  readonly orientationEnabled: boolean;
  readonly previewLive: boolean;
}

/**
 * Derive the presentation of a connection view.
 * @param view the current connection view
 * @returns the texts and flags to render
 */
export function presentConnection(view: ConnectionView): ConnectionPresentation {
  switch (view.kind) {
    case "idle":
      return {
        badgeState: "idle",
        statusText: t("connection.notConnected"),
        buttonLabel: t("connection.connect"),
        buttonDisabled: false,
        liveText: t("connection.off"),
        orientationEnabled: false,
        previewLive: false,
      };
    case "connecting":
      return {
        badgeState: "connecting",
        statusText: t("connection.connecting"),
        buttonLabel: t("connection.connect"),
        buttonDisabled: true,
        liveText: t("connection.off"),
        orientationEnabled: false,
        previewLive: false,
      };
    case "connected":
      return {
        badgeState: "connected",
        statusText: t("connection.connected", { port: view.portDesc }),
        buttonLabel: t("connection.disconnect"),
        buttonDisabled: false,
        liveText: t("connection.live"),
        orientationEnabled: true,
        previewLive: true,
      };
    case "error":
      return {
        badgeState: "error",
        statusText: view.message,
        buttonLabel: t("connection.connect"),
        buttonDisabled: false,
        liveText: t("connection.off"),
        orientationEnabled: false,
        previewLive: false,
      };
    default: {
      const unreachable: never = view;
      throw new Error(`Unknown connection view: ${String(unreachable)}`);
    }
  }
}
