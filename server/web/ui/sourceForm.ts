/**
 * The frame around the form of a source: the button that saves and loads it, the buttons that remove a stored secret
 * and the line that says how it went. The fields and their check come from the folder of the source.
 */

import { t } from "../../../src/shared/i18n/translate";
import { screenModeTitle, sourceOf } from "../../../src/shared/settings";
import { sendForm } from "../formCheck";
import { ownNames } from "../../../src/sources/customapi/ownCards";
import type { PageMode } from "../formModes";
import { problemText, savedText } from "../view";
import type { Context } from "./context";
import { onAppColorStep } from "./theme";
import { button } from "../../../src/sourcekit/form/dom";
import { formFrame } from "../../../src/sourcekit/form/formFrame";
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
  const { nodes, check, send, afterLoad } = SOURCE_FORMS[sourceOf(mode)](kit);
  const load = (): void => void apply();
  const extra =
    afterLoad === undefined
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
        ];
  const frame = formFrame(nodes, [...extra, ...kit.removers], load);
  if (notice !== null) frame.say(notice.text, notice.failed);
  /**
   * Show how it went, also after the next redraw of the form.
   * @param text the text
   * @param failed whether it tells about a failure
   */
  const report = (text: string, failed: boolean): void => {
    frame.say(text, failed);
    ctx.notify(mode, text, failed);
  };
  /** @returns whether the source is on the display now */
  const apply = async (): Promise<boolean> => {
    frame.say("");
    const result = check();
    kit.showErrors(result.ok ? {} : result.errors);
    if (!result.ok) {
      frame.say(t("web.error.invalid"), true);
      return false;
    }
    const answer = await (send === undefined ? sendForm(ctx.api, result, mode) : send());
    if (!answer.ok) {
      const problem = problemText(answer.problem);
      report(t(problem.key, problem.params), true);
      return false;
    }
    kit.changed = false;
    const text = savedText(
      answer.value.shown,
      answer.value.startError,
      screenModeTitle(mode, ownNames(ctx.state().settings.customapiCards)),
    );
    report(t(text.key, text.params), answer.value.startError !== null);
    await ctx.refresh();
    return answer.value.startError === null;
  };
  // The colour cycle moves the colours a card follows: the locked sliders move with them, until the form is gone.
  const stopAsking = onAppColorStep(() => {
    if (frame.root.isConnected) kit.appColorsChanged();
    else stopAsking();
  });
  return { root: frame.root, dirty: () => kit.changed };
}
