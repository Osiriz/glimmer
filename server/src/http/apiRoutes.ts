/**
 * The routes of the page that do more than read: the state, a change of
 * settings, a run against image retention, the update check and a call of a source module. This is where a saved change reaches the running server: the settings
 * store writes the file, the content controller applies the change, and the other pages are told.
 */

import * as z from "zod";
import type { UpdateCheck } from "../../../src/core/updateCheck";
import { errorMessage } from "../../../src/shared/diagnostics/errorMessage";
import type { WebsiteScroll } from "../../../src/shared/settings";
import type { DisplayEngine } from "../engine/displayEngine";
import type { ApplyOutcome, ContentController } from "../sources/contentController";
import type { ServerScreenMode } from "../sources/sourceTable";
import { checkWebsiteAddress } from "../sources/websiteAddress";
import { SetupInputSchema } from "../sources/websiteSetup";
import type { WebsiteSetup } from "../sources/websiteSetup";
import type { SettingsStore } from "../../../src/core/settingsStore";
import { callChannel } from "./apiRegistrar";
import type { ApiResult } from "./apiRegistrar";
import { createOwnCardRoute } from "./ownCardRoute";
import type { PageEvent } from "./eventHub";
import { asksOtherAddress, secretsToClear, typedForOtherAddress } from "./secretBinding";

/** What the routes need. */
export interface ApiRoutesDeps {
  readonly store: Pick<SettingsStore, "get" | "update">;
  readonly controller: {
    applyChange: ContentController["applyChange"];
    startAgain(mode: ServerScreenMode): Promise<ApplyOutcome>;
  };
  /** The mode on the display. */
  readonly current: () => ServerScreenMode | null;
  readonly display: Pick<DisplayEngine, "startRetention" | "stopRetention">;
  readonly updates: Pick<UpdateCheck, "setAutomatic" | "check">;
  readonly websiteSetup: Pick<WebsiteSetup, "open" | "look" | "input" | "close">;
  /** Keep the rotation waiting while the editor of a source is open on a page. */
  readonly holdForEditor: (open: boolean) => void;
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
  readonly log: { warn(message: string): void };
}

/** The routes. */
export interface ApiRoutes {
  readonly state: () => Promise<unknown>;
  readonly updateSettings: (patch: unknown) => Promise<ApiResult>;
  /** Start or end a run against image retention: `{ running }`. */
  readonly setRetention: (body: unknown) => ApiResult;
  /** Turn the automatic update check on or off (`{ automatic }`), or check now (`{ check: true }`). */
  readonly update: (body: unknown) => Promise<ApiResult>;
  /** Set up the webpage on the display: `{ action }`, with the `id` of the setup for all but `open`. */
  readonly websiteSetup: (body: unknown) => Promise<ApiResult>;
  /** Save, recolour or delete one own card with its address (ownCardRoute.ts). */
  readonly ownCard: (body: unknown) => Promise<ApiResult>;
  /** The editor of a source is (still) open or was closed: `{ open }`. */
  readonly setEditor: (body: unknown) => ApiResult;
  /** The end of a setup, no route: keep the scroll position (null: unknown) and load the webpage again. */
  readonly leaveWebsiteSetup: (scroll: WebsiteScroll | null) => Promise<void>;
  readonly call: (channel: string, body: unknown) => Promise<ApiResult>;
}

const RetentionSchema = z.strictObject({ running: z.boolean() });

const UpdateSchema = z.union([
  z.strictObject({ automatic: z.boolean() }),
  z.strictObject({ check: z.literal(true) }),
]);

const EditorSchema = z.strictObject({ open: z.boolean() });

const SetupIdSchema = z.string().max(64);

const WebsiteSetupSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("open") }),
  z.strictObject({ action: z.literal("look"), id: SetupIdSchema }),
  z.strictObject({
    action: z.literal("input"),
    id: SetupIdSchema,
    number: z.number().int().min(1),
    input: SetupInputSchema,
  }),
  z.strictObject({ action: z.literal("close"), id: SetupIdSchema }),
]);

/**
 * Make the routes.
 * @param deps the parts of the server
 * @returns the routes
 */
export function createApiRoutes(deps: ApiRoutesDeps): ApiRoutes {
  const notRunning: ApiResult = { status: 503, body: { ok: false, error: "sourcesNotRunning" } };
  const ownCard = createOwnCardRoute({
    controller: deps.controller,
    current: deps.current,
    invoke: deps.invoke,
    publish: () => deps.publish("state"),
  });
  return {
    state: deps.state,
    ownCard: async (body) => (deps.stopping() || !deps.sourcesReady() ? notRunning : ownCard(body)),
    updateSettings: async (patch) => {
      if (deps.stopping()) return notRunning;
      // One page would overwrite the cards of another: they have a route of their own.
      if (typeof patch === "object" && patch !== null && Object.hasOwn(patch, "customapiCards")) {
        return { status: 400, body: { ok: false, error: "invalidSettings", invalid: ["customapiCards"] } };
      }
      // Without the sources nothing can delete the secret of an address that changes: refuse before it is saved.
      const result = await deps.store.update(
        patch,
        (previous, next) => deps.sourcesReady() || secretsToClear(previous, next).length === 0,
      );
      if (!result.ok) {
        if (result.reason === "refused") return notRunning;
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
      // Also when only the source on the display changed (a form that is loaded again with the same settings).
      if (apply.length > 0) deps.publish("state");
      return { status: 200, body: { ok: true, changed: result.changed, outcome } };
    },
    setRetention: (body) => {
      if (deps.stopping()) return notRunning;
      const wanted = RetentionSchema.safeParse(body);
      if (!wanted.success) return { status: 400, body: { ok: false, error: "invalidArguments" } };
      if (!wanted.data.running) deps.display.stopRetention();
      else if (!deps.display.startRetention())
        return { status: 409, body: { ok: false, error: "displayNotConnected" } };
      return { status: 200, body: { ok: true } };
    },
    update: async (body) => {
      if (deps.stopping()) return notRunning;
      const wanted = UpdateSchema.safeParse(body);
      if (!wanted.success) return { status: 400, body: { ok: false, error: "invalidArguments" } };
      if ("check" in wanted.data) {
        return { status: 200, body: { ok: true, result: await deps.updates.check() } };
      }
      try {
        deps.updates.setAutomatic(wanted.data.automatic);
      } catch (error) {
        deps.log.warn(errorMessage(error));
        return { status: 500, body: { ok: false, error: "writeFailed" } };
      }
      deps.publish("state");
      return { status: 200, body: { ok: true } };
    },
    websiteSetup: async (body) => {
      if (deps.stopping()) return notRunning;
      const wanted = WebsiteSetupSchema.safeParse(body);
      if (!wanted.success) return { status: 400, body: { ok: false, error: "invalidArguments" } };
      const { data } = wanted;
      const setup = deps.websiteSetup;
      const ended: ApiResult = { status: 409, body: { ok: false, error: "setupEnded" } };
      if (data.action === "open") {
        const opened = setup.open();
        if (typeof opened === "object") return { status: 200, body: { ok: true, id: opened.id } };
        return {
          status: 409,
          body: { ok: false, error: opened === "busy" ? "setupBusy" : "websiteNotShown" },
        };
      }
      if (data.action === "look") {
        const picture = await setup.look(data.id);
        if (picture === "ended") return ended;
        // Base64 in the answer of a POST: a picture with an address of its own could be opened without the id.
        const encoded = picture === null ? null : Buffer.from(picture).toString("base64");
        return { status: 200, body: { ok: true, picture: encoded } };
      }
      const done =
        data.action === "input"
          ? await setup.input(data.id, data.number, data.input)
          : await setup.close(data.id);
      return done ? { status: 200, body: { ok: true } } : ended;
    },
    setEditor: (body) => {
      if (deps.stopping()) return notRunning;
      const wanted = EditorSchema.safeParse(body);
      if (!wanted.success) return { status: 400, body: { ok: false, error: "invalidArguments" } };
      deps.holdForEditor(wanted.data.open);
      return { status: 200, body: { ok: true } };
    },
    leaveWebsiteSetup: async (scroll) => {
      if (deps.stopping()) return;
      // Only the position is saved, never the source: another one may have been picked meanwhile, or the rotation
      // shows the webpage.
      if (scroll !== null) {
        const url = checkWebsiteAddress(deps.store.get().websiteUrl);
        await deps.store.update({ websiteScroll: { ...scroll, url } });
      }
      await deps.controller.startAgain("website");
      deps.publish("state");
    },
    call: async (channel, body) => {
      if (!deps.sourcesReady()) return notRunning;
      // The page says which address a secret was typed for. Checked in the same step that queues the save: a change of
      // the address after it deletes the secret again.
      const form = typeof body === "object" && body !== null && "args" in body ? body : null;
      const input = form ? form.args : body;
      const settings = deps.store.get();
      if (
        (form && typedForOtherAddress(channel, settings, "settings" in form ? form.settings : null)) ||
        asksOtherAddress(channel, settings, input)
      ) {
        return { status: 409, body: { ok: false, error: "addressChanged" } };
      }
      return callChannel(
        {
          // Stored calendars outside the list may be deleted: what is in it says the server, not an outdated page.
          invoke: (name, ...args) =>
            deps.invoke(
              name,
              ...(name === "calendar:add" || name === "calendar:import"
                ? [...args.slice(0, -1), deps.store.get().calendarList.map(({ id }) => id)]
                : args),
            ),
          // A form shows its source right after its secret. Starting it here as well would send a wrong login twice,
          // and AdGuard Home blocks an address after five.
          secretChanged: async (mode) => (form ? { shown: null } : deps.controller.startAgain(mode)),
          changed: () => deps.publish("state"),
          log: deps.log,
        },
        channel,
        input,
      );
    },
  };
}
