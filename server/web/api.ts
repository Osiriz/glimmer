/**
 * The page's calls to the server. `fetch` comes in as an argument, so the answers (and every way a call can fail) are
 * tested without a network. Addresses are relative: the page may sit under a `BASE_PATH` behind a proxy.
 *
 * A call never throws. It returns `{ ok: true, value }` or `{ ok: false, problem }`, and the problem is a code the page
 * turns into a catalogue text; the only free text is a module's own message (a source's "could not start" reason).
 */

import * as z from "zod";
import { ISSUE_URL_HEADER } from "../../src/shared/diagnostics/issueUrl";
import { type UpdateCheckResult, UpdateCheckResultSchema } from "../../src/shared/app/update";
import type { OwnCardChange } from "../../src/sources/customapi/cardChange";
import type { NumberedInput } from "./setupInput";
import { type PageState, StateSchema } from "./state";

/** The `fetch` the calls use. */
export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

/** Why a call failed. */
export type Problem =
  /** No answer: the server is off or the network is down. */
  | { readonly kind: "network" }
  /** The server refused the request; `reason` is its code (`origin`, `fetchSite`, `contentType`), if it gave one. */
  | { readonly kind: "refused"; readonly reason?: string }
  /** Nobody is logged in any more. */
  | { readonly kind: "loginRequired" }
  /** The address of the source changed (in another window) while its secret was typed. */
  | { readonly kind: "addressChanged" }
  /** The server would not take the settings; `names` are the ones it did not accept. */
  | { readonly kind: "invalid"; readonly names: readonly string[] }
  /** The own card was deleted or is there already, got a name that is taken, or there is no room for it (in another window). */
  | { readonly kind: "ownCardGone" | "ownCardExists" | "ownCardName" | "ownCardsFull" }
  /** The settings could not be written on the server. */
  | { readonly kind: "writeFailed" }
  /** The sources do not run (the browser of the server could not start). */
  | { readonly kind: "sourcesNotRunning" }
  /** Somebody else sets the webpage up right now. */
  | { readonly kind: "setupBusy" }
  /** The webpage is not on the display, so it cannot be set up. */
  | { readonly kind: "websiteNotShown" }
  /** The setup of the webpage is over. */
  | { readonly kind: "setupEnded" }
  /** A module said no; `message` is its text (paths masked by the server). */
  | { readonly kind: "module"; readonly message: string }
  /** Anything else, including an answer the page cannot read. */
  | { readonly kind: "other" };

/** The result of a call. */
export type Result<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly problem: Problem };

/** The problem report and the address of the issue form that goes with it. */
export interface ProblemReport {
  readonly text: string;
  /** Unchecked: the page takes it only as an address of the issue form. */
  readonly issueUrl: string | null;
}

/** What saving settings did on the server. */
export interface SaveOutcome {
  /** The names of the settings that changed. */
  readonly changed: readonly string[];
  /** The source the server put on the display because of it (null: none). */
  readonly shown: string | null;
  /** Why a source could not be started; the one shown before stays. */
  readonly startError: string | null;
}

/** The calls. */
export interface Api {
  /** Read the state. */
  state(): Promise<Result<PageState>>;
  /** Save settings (the keys that did not change are not sent). */
  saveSettings(patch: Readonly<Record<string, unknown>>): Promise<Result<SaveOutcome>>;
  /** Save, recolour or delete one own card (`server/src/http/ownCardRoute.ts`). */
  ownCard(change: OwnCardChange): Promise<Result<SaveOutcome>>;
  /** Start or end a run against image retention. */
  setRetention(running: boolean): Promise<Result<null>>;
  /** Turn the automatic update check on or off. */
  setUpdateCheck(automatic: boolean): Promise<Result<null>>;
  /** Begin to set up the webpage on the display; the value is the id of the setup. */
  openSetup(): Promise<Result<string>>;
  /** The webpage as PNG in base64; null while there is no picture. */
  lookAtSetup(id: string): Promise<Result<string | null>>;
  /** Enter something into the webpage; an input that is sent again is entered once. */
  enterInSetup(id: string, entered: NumberedInput): Promise<Result<null>>;
  /** End the setup. */
  closeSetup(id: string): Promise<Result<null>>;
  /** Say that the editor of a source is (still) open or was closed: the rotation waits meanwhile. */
  setEditor(open: boolean): Promise<Result<null>>;
  /** Read the problem report; null when it could not be read. */
  report(): Promise<ProblemReport | null>;
  /** Look for a newer version now; a call without an answer counts as failed. */
  checkForUpdate(): Promise<UpdateCheckResult>;
  /**
   * Call a channel of a source module (store a secret, search a location, check a feed). With `settings`, the ones a
   * secret was typed for, the server refuses to store it when the address was changed meanwhile, and leaves showing
   * the source to the save that follows.
   */
  call(
    channel: string,
    args: readonly unknown[],
    settings?: Readonly<Record<string, unknown>>,
  ): Promise<Result<unknown>>;
}

const OutcomeSchema = z.object({ shown: z.string().nullable(), error: z.string().optional() });

const SavedSchema = z.object({ ok: z.literal(true), changed: z.array(z.string()), outcome: OutcomeSchema });

const CallSchema = z.object({
  ok: z.literal(true),
  result: z.unknown().optional(),
  outcome: OutcomeSchema.optional(),
});

const CheckedSchema = z.object({ ok: z.literal(true), result: UpdateCheckResultSchema });

const SetupOpenedSchema = z.object({ ok: z.literal(true), id: z.string() });

const SetupPictureSchema = z.object({ ok: z.literal(true), picture: z.base64().nullable() });

const FailureSchema = z.object({
  ok: z.literal(false),
  error: z.string(),
  invalid: z.array(z.string()).optional(),
  reason: z.string().optional(),
});

/**
 * Send a request and read the answer as JSON.
 * @param send the `fetch`
 * @param url the relative address
 * @param init the request
 * @returns the status and the body (undefined when the body is no JSON), or null when no answer came
 */
async function exchange(
  send: FetchFn,
  url: string,
  init?: RequestInit,
): Promise<{ readonly status: number; readonly body: unknown } | null> {
  let response: Response;
  try {
    response = await send(url, init);
  } catch {
    return null;
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = undefined;
  }
  return { status: response.status, body };
}

/**
 * The problem an unsuccessful answer stands for.
 * @param status the HTTP status
 * @param body the body, as far as it is JSON
 * @returns the problem
 */
function problemOf(status: number, body: unknown): Problem {
  const failure = FailureSchema.safeParse(body);
  if (!failure.success) return { kind: status === 403 ? "refused" : "other" };
  const { error, invalid, reason } = failure.data;
  if (error === "refused") return reason === undefined ? { kind: "refused" } : { kind: "refused", reason };
  if (error === "loginRequired") return { kind: "loginRequired" };
  if (error === "addressChanged") return { kind: "addressChanged" };
  if (error === "invalidSettings") return { kind: "invalid", names: invalid ?? [] };
  if (error === "ownCardGone" || error === "ownCardExists") return { kind: error };
  if (error === "ownCardName" || error === "ownCardsFull") return { kind: error };
  if (error === "writeFailed") return { kind: "writeFailed" };
  if (error === "sourcesNotRunning") return { kind: "sourcesNotRunning" };
  if (error === "setupBusy" || error === "setupEnded" || error === "websiteNotShown") return { kind: error };
  // 422: a module refused; the others are the server's own codes (unknownChannel, invalidArguments, ...).
  return status === 422 ? { kind: "module", message: error } : { kind: "other" };
}

const JSON_HEADERS = { "Content-Type": "application/json" };

/**
 * Create the calls.
 * @param send the `fetch` (the page's own in the browser)
 * @returns the calls
 */
export function createApi(send: FetchFn): Api {
  /**
   * POST a JSON body.
   * @param url the relative address
   * @param payload the body
   * @returns the exchange
   */
  const post = (url: string, payload: unknown): ReturnType<typeof exchange> =>
    exchange(send, url, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(payload) });

  /**
   * POST a request whose answer has a value.
   * @param url the relative address
   * @param payload the body
   * @param schema what a good answer looks like
   * @returns the answer
   */
  const ask = async <T>(url: string, payload: unknown, schema: z.ZodType<T>): Promise<Result<T>> => {
    const answer = await post(url, payload);
    if (answer === null) return { ok: false, problem: { kind: "network" } };
    const read = schema.safeParse(answer.body);
    return answer.status === 200 && read.success
      ? { ok: true, value: read.data }
      : { ok: false, problem: problemOf(answer.status, answer.body) };
  };

  /**
   * POST a change that may put a source on the display.
   * @param url the relative address
   * @param payload the body
   * @returns what the change did
   */
  const save = async (url: string, payload: unknown): Promise<Result<SaveOutcome>> => {
    const answer = await post(url, payload);
    if (answer === null) return { ok: false, problem: { kind: "network" } };
    const saved = SavedSchema.safeParse(answer.body);
    if (answer.status !== 200 || !saved.success)
      return { ok: false, problem: problemOf(answer.status, answer.body) };
    const { changed, outcome } = saved.data;
    return { ok: true, value: { changed, shown: outcome.shown, startError: outcome.error ?? null } };
  };

  /**
   * POST a change that is answered with nothing but its success.
   * @param url the relative address
   * @param payload the body
   * @returns the result
   */
  const change = async (url: string, payload: unknown): Promise<Result<null>> => {
    const answer = await post(url, payload);
    if (answer === null) return { ok: false, problem: { kind: "network" } };
    return answer.status === 200
      ? { ok: true, value: null }
      : { ok: false, problem: problemOf(answer.status, answer.body) };
  };

  return {
    async state() {
      const answer = await exchange(send, "api/state");
      if (answer === null) return { ok: false, problem: { kind: "network" } };
      const state = answer.status === 200 ? StateSchema.safeParse(answer.body) : null;
      return state?.success
        ? { ok: true, value: state.data }
        : { ok: false, problem: problemOf(answer.status, answer.body) };
    },
    saveSettings: (patch) => save("api/settings", patch),
    ownCard: (card) => save("api/own-card", card),
    setRetention: (running) => change("api/retention", { running }),
    setUpdateCheck: (automatic) => change("api/update", { automatic }),
    async openSetup() {
      const answer = await ask("api/website-setup", { action: "open" }, SetupOpenedSchema);
      return answer.ok ? { ok: true, value: answer.value.id } : answer;
    },
    async lookAtSetup(id) {
      const answer = await ask("api/website-setup", { action: "look", id }, SetupPictureSchema);
      return answer.ok ? { ok: true, value: answer.value.picture } : answer;
    },
    enterInSetup: (id, entered) => change("api/website-setup", { action: "input", id, ...entered }),
    setEditor: (open) => change("api/editor", { open }),
    closeSetup: (id) => change("api/website-setup", { action: "close", id }),
    async report() {
      try {
        const response = await send("api/report");
        if (!response.ok) return null;
        return { text: await response.text(), issueUrl: response.headers.get(ISSUE_URL_HEADER) };
      } catch {
        return null;
      }
    },
    async checkForUpdate() {
      const checked = CheckedSchema.safeParse((await post("api/update", { check: true }))?.body);
      return checked.success ? checked.data.result : "failed";
    },
    async call(channel, args, settings) {
      const answer = await post(`api/${channel}`, settings === undefined ? args : { args, settings });
      if (answer === null) return { ok: false, problem: { kind: "network" } };
      const done = CallSchema.safeParse(answer.body);
      if (answer.status !== 200 || !done.success)
        return { ok: false, problem: problemOf(answer.status, answer.body) };
      return { ok: true, value: done.data.outcome ?? done.data.result ?? null };
    },
  };
}
