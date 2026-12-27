/**
 * What the forms of the sources are built with on this page (`sources/<name>/form.ts`): the parts shared with the app
 * window (`src/sourcekit/form/formParts.ts`), and controls tied to the settings the form changes.
 */

import { HUE_STEPS } from "../../../src/shared/appearance/hue";
import type { MessageKey } from "../../../src/shared/i18n/messages";
import { t } from "../../../src/shared/i18n/translate";
import { sourceOf } from "../../../src/shared/settings";
import type { AppSettings } from "../../../src/shared/settings";
import type { Problem, Result, SaveOutcome } from "../api";
import { FormParts, type SourceForm as SharedForm } from "../../../src/sourcekit/form/formParts";
import type { PageMode } from "../formModes";
import { problemText } from "../view";
import type { Context } from "./context";
import { checkbox, dropdown, type HueControl, hueSlider } from "../../../src/sourcekit/form/controls";
import { el } from "../../../src/sourcekit/form/dom";
import type { InfoSpec } from "../../../src/sourcekit/form/info";
import { appColorsNow, onAppColorStep } from "./theme";

/** The settings with a value of a type. */
type KeyOf<V> = { [K in keyof AppSettings]: AppSettings[K] extends V ? K : never }[keyof AppSettings];

/** The form of a source on this page. */
export interface SourceForm extends SharedForm {
  /** Sends a checked form in its own way; without it, its settings and secrets are saved. */
  readonly send?: () => Promise<Result<SaveOutcome>>;
  /** A button that loads the form like the first one, and then does something with what is on the display. */
  readonly afterLoad?: { readonly label: MessageKey; readonly run: () => Promise<void> };
}

/** Builds the form of a source. */
export type BuildSourceForm = (kit: FormKit) => SourceForm;

/** The two colours of a card, and whether it follows those of the app. */
export interface Colors {
  follow: boolean;
  primary: number;
  secondary: number;
}

/** @returns the entries of the theme dropdown */
export const themes = () =>
  [
    { value: "dark", text: t("common.themeDark") },
    { value: "light", text: t("common.themeLight") },
  ] as const;

/** The parts of one form on this page: the shared ones, and those tied to the settings the form changes. */
export class FormKit extends FormParts {
  /** The settings the form changes (a copy of the saved ones). */
  readonly draft: AppSettings;
  readonly ctx: Context;
  readonly mode: PageMode;

  /**
   * @param mode the entry of the dropdown the form belongs to
   * @param ctx the shared parts of the page
   */
  constructor(mode: PageMode, ctx: Context) {
    const source = sourceOf(mode);
    super({
      hasSecret: () => ctx.state().secrets[source]?.hasKey === true,
      storesOnThisPc: false,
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
    this.draft = structuredClone(ctx.state().settings);
  }

  /**
   * Change a setting of the draft.
   * @param key the name of the setting
   * @param value the new value
   */
  set<K extends keyof AppSettings>(key: K, value: AppSettings[K]): void {
    this.draft[key] = value;
    this.touched();
  }

  /**
   * A switch for a setting.
   * @param key the setting
   * @param label the label
   * @param onChange called with the new value
   * @returns the node
   */
  flag(key: KeyOf<boolean>, label: MessageKey, onChange?: (value: boolean) => void): HTMLElement {
    return checkbox(t(label), this.draft[key], (value) => {
      onChange?.(value);
      this.set(key, value);
    });
  }

  /**
   * A dropdown for a setting.
   * @param key the setting
   * @param label the label
   * @param options the entries
   * @returns the node
   */
  choice<K extends KeyOf<string | number>>(
    key: K,
    label: MessageKey,
    options: readonly { readonly value: AppSettings[K]; readonly text: string }[],
  ): HTMLElement {
    return dropdown(t(label), options, this.draft[key], (value) => this.set(key, value)).root;
  }

  /**
   * The dropdown of a card that has a dark and a light look.
   * @param key the setting
   * @returns the node
   */
  theme(key: "lhmTheme" | "rssTheme" | "calendarTheme" | "uptimekumaTheme"): HTMLElement {
    return this.choice(key, "common.theme", themes());
  }

  /**
   * The two colours of a card and the switch that lets it follow the colours of the app. While it follows, the sliders
   * are locked and show the colours of the app.
   * @param keys the settings: the switch and the two sliders
   * @param info the text behind the "i" button of the first slider
   * @returns the nodes
   */
  colors(
    keys: { follow: KeyOf<boolean>; primary: KeyOf<number>; secondary: KeyOf<number> },
    info?: InfoSpec,
  ): HTMLElement[] {
    const { draft } = this;
    const colors = {
      follow: draft[keys.follow],
      primary: draft[keys.primary],
      secondary: draft[keys.secondary],
    };
    const save = (next: Colors): void => {
      this.set(keys.follow, next.follow);
      this.set(keys.primary, next.primary);
      this.set(keys.secondary, next.secondary);
    };
    return this.colorControls(colors, save, info);
  }

  /**
   * The controls of {@link colors} for colours that are no settings of their own.
   * @param colors the colours; they are changed
   * @param save called after every change
   * @param info the text behind the "i" button of the first slider
   * @returns the nodes
   */
  colorControls(colors: Colors, save: (colors: Colors) => void, info?: InfoSpec): HTMLElement[] {
    const change = (part: Partial<Colors>): void => {
      Object.assign(colors, part);
      save(colors);
    };
    const primary = hueSlider(
      t("common.primaryColor"),
      colors.primary % HUE_STEPS,
      false,
      (step) => change({ primary: step }),
      info,
    );
    const secondary = hueSlider(t("common.secondaryColor"), colors.secondary % HUE_STEPS, true, (step) =>
      change({ secondary: step }),
    );
    const show = (follows: boolean): void => {
      const { appHuePrimary, appHueSecondary } = this.ctx.state().settings;
      const app = appColorsNow({ primary: appHuePrimary, secondary: appHueSecondary });
      const place = (slider: HueControl, own: number, followed: number): void =>
        slider.setLocked(follows, follows ? followed : own % HUE_STEPS);
      place(primary, colors.primary, app.primary);
      place(secondary, colors.secondary, app.secondary);
    };
    show(colors.follow);
    // The colour cycle moves the colours the card follows: the locked sliders move with them, until the form is gone.
    const stopAsking = onAppColorStep(() => {
      if (!primary.root.isConnected) stopAsking();
      else if (colors.follow) show(true);
    });
    const follow = checkbox(t("common.useAppColors"), colors.follow, (value) => {
      show(value);
      change({ follow: value });
    });
    return [follow, primary.root, secondary.root];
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
