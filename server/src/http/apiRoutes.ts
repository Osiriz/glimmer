/**
 * The three routes of the page that do more than read: the state, a change of
 * settings and a call of a source module. This is where a saved change reaches the running server: the settings
 * store writes the file, the content controller applies the change, and the other pages are told.
 */

import type { ApplyOutcome, ContentController } from "../sources/contentController";
import type { ServerScreenMode } from "../sources/sourceTable";
import type { SettingsStore } from "../store/settingsStore";
import { callChannel } from "./apiRegistrar";
import type { ApiResult } from "./apiRegistrar";
import type { PageEvent } from "./eventHub";
import { namesBoundAddress, secretsToClear } from "./secretBinding";

/** What the routes need. */
export interface ApiRoutesDeps {
  readonly store: Pick<SettingsStore, "update">;
  readonly controller: {
    applyChange: ContentController["applyChange"];
    secretChanged(mode: ServerScreenMode): Promise<ApplyOutcome>;
  };
  /** Call a channel of the source modules. */
  readonly invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
  /** Whether the sources run (they do not when the browser could not start, nor while the server stops). */
  readonly sourcesReady: () => boolean;
  /** Whether the server is stopping: then no change is taken, so that nothing starts a source again. */
  readonly stopping: () => boolean;
  /** The state of the page. */
  readonly state: () => Promise<unknown>;
  /** Tell the other pages. */
  readonly publish: (event: PageEvent) => void;
}

/** The routes. */
export interface ApiRoutes {
  readonly state: () => Promise<unknown>;
  readonly updateSettings: (patch: unknown) => Promise<ApiResult>;
  readonly call: (channel: string, body: unknown) => Promise<ApiResult>;
}

/**
 * Make the routes.
 * @param deps the parts of the server
 * @returns the routes
 */
export function createApiRoutes(deps: ApiRoutesDeps): ApiRoutes {
  return {
    state: deps.state,
    updateSettings: async (patch) => {
      // Without the sources nothing can delete the secret of an address that changes: refuse before it is saved.
      if (deps.stopping() || (!deps.sourcesReady() && namesBoundAddress(patch))) {
        return { status: 503, body: { ok: false, error: "sourcesNotRunning" } };
      }
      const result = await deps.store.update(patch);
      if (!result.ok) {
        return result.reason === "invalid"
          ? { status: 400, body: { ok: false, error: "invalidSettings", invalid: result.invalid } }
          : { status: 500, body: { ok: false, error: "writeFailed" } };
      }
      // A change that did not change anything writes nothing and starts nothing, except when the request names the
      // source: "Apply" on a form puts the source on the display again, so that a start that failed can be retried.
      const names = typeof patch === "object" && patch !== null && Object.hasOwn(patch, "screenMode");
      const apply =
        names && !result.changed.includes("screenMode")
          ? [...result.changed, "screenMode" as const]
          : result.changed;
      // A secret does not stay behind when its address changes (secretBinding.ts); the source then starts without it.
      for (const channel of secretsToClear(result.previous, result.settings)) {
        await deps.invoke(channel);
      }
      const outcome = apply.length > 0 ? await deps.controller.applyChange(apply) : { shown: null };
      if (result.changed.length > 0) deps.publish("state");
      return { status: 200, body: { ok: true, changed: result.changed, outcome } };
    },
    call: async (channel, body) => {
      if (!deps.sourcesReady()) return { status: 503, body: { ok: false, error: "sourcesNotRunning" } };
      return callChannel(
        {
          invoke: deps.invoke,
          secretChanged: (mode) => deps.controller.secretChanged(mode),
          changed: () => deps.publish("state"),
        },
        channel,
        body,
      );
    },
  };
}
