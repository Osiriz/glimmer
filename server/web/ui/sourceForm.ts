/**
 * The frame around the form of a source: the button that saves and loads it, the buttons that remove a stored secret
 * and the line that says how it went. The fields and their check come from the folder of the source.
 */

import type { MessageKey } from "../../../src/shared/i18n/messages";
import { t } from "../../../src/shared/i18n/translate";
import { screenModeTitle } from "../../../src/shared/settings";
import { sendForm } from "../formCheck";
import { ownNames } from "../../../src/sources/customapi/ownCards";
import { formOf } from "../formModes";
import type { PageMode } from "../formModes";
import { problemText, savedText } from "../view";
import type { Context } from "./context";
import { button, el } from "./dom";
import { FormKit } from "./formKit";
import { SOURCE_FORMS } from "./sourceForms";

/** A form on the screen. */
export interface FormView {
  readonly root: HTMLElement;
  /** Whether the user entered something (a redraw would otherwise throw it away). */
  readonly dirty: () => boolean;
}

/**
 * Build the form of a source.
 * @param mode the source
 * @param ctx the shared parts
 * @param notice a message to show at once (what the last save said), or null
 * @returns the form
 */
export function sourceForm(
  mode: PageMode,
  ctx: Context,
  notice: { readonly text: string; readonly failed: boolean } | null = null,
): FormView {
  const kit = new FormKit(mode, ctx);
  const { nodes, check, send, afterLoad } = SOURCE_FORMS[formOf(mode)](kit);
  const feedback = el("p", {
    class: notice?.failed === true ? "form-status form-status-error" : "form-status",
    text: notice?.text ?? "",
    attrs: { role: "status" },
  });
  const say = (key: MessageKey, params?: Record<string, string | number>, failed = true): void => {
    feedback.textContent = t(key, params);
    feedback.classList.toggle("form-status-error", failed);
  };
  /** @returns whether the source is on the display now */
  const apply = async (): Promise<boolean> => {
    feedback.textContent = "";
    const result = check();
    kit.showErrors(result.ok ? {} : result.errors);
    if (!result.ok) {
      say("web.error.invalid");
      return false;
    }
    const answer = await (send === undefined ? sendForm(ctx.api, result, mode) : send());
    if (!answer.ok) {
      const problem = problemText(answer.problem);
      say(problem.key, problem.params);
      ctx.notify(mode, feedback.textContent ?? "", true);
      return false;
    }
    kit.changed = false;
    const text = savedText(
      answer.value.shown,
      answer.value.startError,
      screenModeTitle(mode, ownNames(ctx.state().settings.customapiCards)),
    );
    say(text.key, text.params, answer.value.startError !== null);
    ctx.notify(mode, feedback.textContent ?? "", answer.value.startError !== null);
    await ctx.refresh();
    return answer.value.startError === null;
  };
  const root = el("form", { class: "form-row form-row--stack", attrs: { novalidate: "" } });
  root.append(...nodes);
  root.append(
    el(
      "div",
      { class: "button-row" },
      el("button", { class: "btn-secondary", text: t("common.load"), attrs: { type: "submit" } }),
      ...(afterLoad === undefined
        ? []
        : [
            button(
              t(afterLoad.label),
              // Loading what is on the display already would only take it away for a moment.
              () =>
                void (kit.changed || ctx.state().mode !== mode ? apply() : Promise.resolve(true)).then(
                  (loaded) => (loaded ? afterLoad.run() : undefined),
                ),
              { class: "btn-secondary" },
            ),
          ]),
      ...kit.removers,
    ),
    feedback,
  );
  root.addEventListener("submit", (event) => {
    event.preventDefault();
    void apply();
  });
  return { root, dirty: () => kit.changed };
}
