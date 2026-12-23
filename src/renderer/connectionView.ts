/**
 * Pure view model for the connection UI (badge, connect button, orientation
 * button, live badge, preview dimming). The UI state is a discriminated union,
 * so impossible combinations (e.g. "connected" without a port) cannot exist.
 */

import type { ConnectFailure } from "../shared/display/serialErrors";
import { t } from "../shared/i18n/translate";

/** What the connection UI currently shows. */
export type ConnectionView =
  | { readonly kind: "idle" }
  | { readonly kind: "connecting" }
  /** The link dropped; the app connects again by itself. */
  | { readonly kind: "reconnecting" }
  | { readonly kind: "connected"; readonly portDesc: string }
  /** An attempt failed; the next one follows by itself. */
  | { readonly kind: "error"; readonly failure: ConnectFailure };

/** Value of the `data-state` attribute on the connection badge. */
export type ConnectionBadgeState = "idle" | "connecting" | "connected" | "error";

/** Everything the DOM layer needs to render a {@link ConnectionView}. */
export interface ConnectionPresentation {
  readonly badgeState: ConnectionBadgeState;
  readonly statusText: string;
  /** What the user can do, as the tooltip of the badge ("" when there is nothing to say). */
  readonly hint: string;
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
        hint: "",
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
        hint: "",
        buttonLabel: t("connection.connect"),
        buttonDisabled: true,
        liveText: t("connection.off"),
        orientationEnabled: false,
        previewLive: false,
      };
    case "reconnecting":
      return {
        badgeState: "connecting",
        statusText: t("connection.reconnecting"),
        hint: "",
        buttonLabel: t("connection.connect"),
        buttonDisabled: false,
        liveText: t("connection.off"),
        orientationEnabled: false,
        previewLive: false,
      };
    case "connected":
      return {
        badgeState: "connected",
        statusText: t("connection.connected", { port: view.portDesc }),
        hint: "",
        buttonLabel: t("connection.disconnect"),
        buttonDisabled: false,
        liveText: t("connection.live"),
        orientationEnabled: true,
        previewLive: true,
      };
    case "error":
      return {
        badgeState: "error",
        statusText: t(`connection.failure.${view.failure}`),
        hint: view.failure === "other" ? "" : t(`connection.hint.${view.failure}`),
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
