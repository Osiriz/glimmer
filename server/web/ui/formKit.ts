/**
 * What the forms of the sources are built with (`sources/<name>/form.ts`): the controls of the page, tied to the
 * settings the form changes, and the lines for errors. A form puts them together by hand and adds what only it needs.
 */

import { HUE_STEPS } from "../../../src/shared/appearance/hue";
import type { MessageKey } from "../../../src/shared/i18n/messages";
import { t } from "../../../src/shared/i18n/translate";
import type { AppSettings } from "../../../src/shared/settings";
import type { Problem, Result, SaveOutcome } from "../api";
import type { FormCheck } from "../formCheck";
import type { OwnCardLook } from "../../../src/sources/customapi/ownCards";
import { formOf } from "../formModes";
import type { FormMode, PageMode } from "../formModes";
import { problemText } from "../view";
import type { Context } from "./context";
import { checkbox, type Control, dropdown, type HueControl, hueSlider, textInput } from "./controls";
import type { TextControl } from "./controls";
import { button, el } from "./dom";
import type { InfoSpec } from "./info";
import { appColorsNow, onAppColorStep } from "./theme";

/** The settings with a value of a type. */
type KeyOf<V> = { [K in keyof AppSettings]: AppSettings[K] extends V ? K : never }[keyof AppSettings];

/** The form of a source. */
export interface SourceForm {
  /** The fields, in order. */
  readonly nodes: readonly HTMLElement[];
  /** Check what was entered and work out what to send. */
  readonly check: () => FormCheck;
  /** Sends a checked form in its own way; without it, its settings and secrets are saved. */
  readonly send?: () => Promise<Result<SaveOutcome>>;
  /** A button that loads the form like the first one, and then does something with what is on the display. */
  readonly afterLoad?: { readonly label: MessageKey; readonly run: () => Promise<void> };
}

/** Builds the form of a source. */
export type BuildSourceForm = (kit: FormKit) => SourceForm;

/** The two colours of a card, and whether it follows those of the app. */
interface Colors {
  follow: boolean;
  primary: number;
  secondary: number;
}

/** @returns the entries of the theme dropdown */
const themes = () =>
  [
    { value: "dark", text: t("common.themeDark") },
    { value: "light", text: t("common.themeLight") },
  ] as const;

/** The parts of one form on the screen. */
export class FormKit {
  /** The settings the form changes (a copy of the saved ones). */
  readonly draft: AppSettings;
  /** The buttons that remove a stored secret (they stand next to the button that loads the form). */
  readonly removers: HTMLButtonElement[] = [];
  /** Whether the user entered something. */
  changed = false;
  readonly ctx: Context;
  /** The entry of the dropdown the form belongs to. */
  readonly mode: PageMode;
  readonly #mode: FormMode;
  readonly #errors = new Map<string, Control["setError"]>();

  /**
   * @param mode the entry of the dropdown
   * @param ctx the shared parts of the page
   */
  constructor(mode: PageMode, ctx: Context) {
    this.mode = mode;
    this.#mode = formOf(mode);
    this.ctx = ctx;
    this.draft = structuredClone(ctx.state().settings);
  }

  /** @returns whether the server holds the secret of the source now (a new address deletes it) */
  get hasSecret(): boolean {
    return this.ctx.state().secrets[this.#mode]?.hasKey === true;
  }

  /** Tell the form that something was entered (so that a redraw does not throw it away). */
  touched(): void {
    this.changed = true;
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
   * Give a control the name its errors have in the check of the form.
   * @param name the name
   * @param control the control
   * @returns the same control
   */
  named<C extends Control>(name: string, control: C): C {
    this.#errors.set(name, control.setError);
    return control;
  }

  /**
   * Show the errors of a check and clear the lines of all other fields.
   * @param errors the text per field
   */
  showErrors(errors: Readonly<Record<string, MessageKey>>): void {
    for (const [name, setError] of this.#errors) {
      const key = errors[name];
      setError(key === undefined ? null : t(key));
    }
  }

  /**
   * A text field.
   * @param name the name of its errors
   * @param label the label
   * @param options start value, limit, placeholder, kind and the text behind the "i" button
   * @returns the control; its `input.value` is what the user typed
   */
  text(
    name: string,
    label: MessageKey,
    options: { value: string; maxLength: number; placeholder?: string; secret?: boolean; info?: InfoSpec },
  ): TextControl {
    return this.named(name, textInput(t(label), { ...options, onInput: () => this.touched() }));
  }

  /**
   * The field of the source's secret, with the button that removes a stored one. A stored secret is never shown.
   * @param label the label
   * @param options the text of the button, the placeholder while none is stored and the text behind the "i" button
   * @returns the control
   */
  secret(
    label: MessageKey,
    options: { removeLabel: MessageKey; placeholder?: MessageKey; info?: InfoSpec },
  ): TextControl {
    this.addRemover(options.removeLabel);
    const placeholder = this.hasSecret ? "common.storedKeepEmpty" : options.placeholder;
    return this.text("secret", label, {
      value: "",
      maxLength: 4096,
      secret: true,
      ...(placeholder === undefined ? {} : { placeholder: t(placeholder) }),
      ...(options.info === undefined ? {} : { info: options.info }),
    });
  }

  /**
   * Add the button that removes the stored secret, when there is one.
   * @param label the text of the button
   */
  addRemover(label: MessageKey): void {
    if (!this.hasSecret) return;
    const remove = async (): Promise<void> => {
      const answer = await this.ctx.api.call(`${this.#mode}:clearSecret`, []);
      if (!answer.ok) return this.#errors.get("secret")?.(failure(answer.problem));
      // What the last save said is no longer true.
      this.ctx.notify(this.mode, "", false);
      await this.ctx.refresh();
    };
    this.removers.push(button(t(label), () => void remove(), { class: "btn-secondary" }));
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
   * The theme and the colours of an own card.
   * @param look its look; it is changed
   * @returns the nodes
   */
  cardLook(look: { -readonly [K in keyof OwnCardLook]: OwnCardLook[K] }): HTMLElement[] {
    const theme = dropdown(t("common.theme"), themes(), look.theme, (value) => {
      look.theme = value;
      this.touched();
    });
    const colors = { follow: look.useAppColors, primary: look.hue, secondary: look.hue2 };
    return [
      theme.root,
      ...this.#colorNodes(colors, ({ follow, primary, secondary }) => {
        Object.assign(look, { useAppColors: follow, hue: primary, hue2: secondary });
        this.touched();
      }),
    ];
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
    return this.#colorNodes(colors, save, info);
  }

  /**
   * The controls of {@link colors}.
   * @param colors the colours; they are changed
   * @param save called after every change
   * @param info the text behind the "i" button of the first slider
   * @returns the nodes
   */
  #colorNodes(colors: Colors, save: (colors: Colors) => void, info?: InfoSpec): HTMLElement[] {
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
