/**
 * What the forms of the sources are built with on this page (`sources/<name>/form.ts`): the parts shared with the app
 * window (`src/sourcekit/form/formParts.ts`), and what only this page has.
 */

import type { MessageKey } from "../../../src/shared/i18n/messages";
import { t } from "../../../src/shared/i18n/translate";
import { sourceOf } from "../../../src/shared/settings";
import type { Problem, Result, SaveOutcome } from "../api";
import { FormParts, type SourceForm as SharedForm } from "../../../src/sourcekit/form/formParts";
import type { PageMode } from "../formModes";
import { problemText } from "../view";
import type { Context } from "./context";
import { el } from "../../../src/sourcekit/form/dom";
import { appColorsNow } from "./theme";

/** The form of a source on this page. */
export interface SourceForm extends SharedForm {
  /** Sends a checked form in its own way; without it, its settings and secrets are saved. */
  readonly send?: () => Promise<Result<SaveOutcome>>;
  /** A button that loads the form like the first one, and then does something with what is on the display. */
  readonly afterLoad?: { readonly label: MessageKey; readonly run: () => Promise<void> };
}

/** Builds the form of a source. */
export type BuildSourceForm = (kit: FormKit) => SourceForm;

/** The parts of one form on this page: the shared ones, tied to the server. */
export class FormKit extends FormParts {
  readonly ctx: Context;
  readonly mode: PageMode;

  /**
   * @param mode the entry of the dropdown the form belongs to
   * @param ctx the shared parts of the page
   */
  constructor(mode: PageMode, ctx: Context) {
    const source = sourceOf(mode);
    super({
      settings: structuredClone(ctx.state().settings),
      // Everything is saved together, when the form is loaded.
      settingChanged: () => undefined,
      appColors: () => {
        const { appHuePrimary, appHueSecondary } = ctx.state().settings;
        return appColorsNow({ primary: appHuePrimary, secondary: appHueSecondary });
      },
      hasSecret: () => ctx.state().secrets[source]?.hasKey === true,
      onThisPc: false,
      removeSecret: async () => {
        const answer = await ctx.api.call(`${source}:clearSecret`, []);
        if (!answer.ok) return failure(answer.problem);
        // What the last save said is no longer true.
        ctx.notify(mode, "", false);
        await ctx.refresh();
        return null;
      },
    });
    this.ctx = ctx;
    this.mode = mode;
  }
}

/**
 * A hint between the fields.
 * @param text the text
 * @returns the node
 */
export function note(text: MessageKey): HTMLElement {
  return el("div", { class: "info-card", attrs: { role: "note" } }, el("p", { text: t(text) }));
}

/**
 * A status line that tells what a search or a check is doing.
 * @returns the node and a setter for its text
 */
export function statusLine(): { root: HTMLElement; say: (text: string) => void } {
  const root = el("p", { class: "form-status", attrs: { role: "status" } });
  return {
    root,
    say: (text) => {
      root.textContent = text;
    },
  };
}

/**
 * The text of a failed call.
 * @param problem what went wrong
 * @returns the text
 */
export function failure(problem: Problem): string {
  const say = problemText(problem);
  return t(say.key, say.params);
}

/**
 * Call a function when Enter is pressed in a field, instead of sending the form.
 * @param input the field
 * @param action what Enter does
 */
export function onEnter(input: HTMLInputElement, action: () => void): void {
  input.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    action();
  });
}
