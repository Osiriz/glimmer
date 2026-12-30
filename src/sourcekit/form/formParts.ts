/**
 * What the form of a source is built with, in the app window and on the page of the server: the fields, their lines for
 * errors and what belongs to a stored secret. A form puts the parts together by hand and adds what only it needs. A part
 * comes in here only when at least two sources need it, and never gets an option for a single one.
 */

import type * as z from "zod";
import type { AppStyle } from "../../shared/appearance/appTheme";
import { HUE_STEPS } from "../../shared/appearance/hue";
import type { MessageKey } from "../../shared/i18n/messages";
import { t } from "../../shared/i18n/translate";
import type { IpcChannel } from "../../shared/ipc";
import type { AppSettings } from "../../shared/settings";
import { isPlainHttpToOtherHost } from "../plainHttp";
import type { ColorKeys, KeyOf } from "./cardLook";
import type { FormCheck } from "./check";
import {
  checkbox,
  type Control,
  dropdown,
  type HueControl,
  hueSlider,
  type TextControl,
  textInput,
} from "./controls";
import { button, el } from "./dom";
import type { InfoSpec } from "./info";

/** The answer to a question, or the text that says why there is none. */
export type Asked<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly text: string };

/** Everything in which the app window and the page of the server differ for a form. */
export interface FormHost {
  /** The settings the form changes: a copy of the saved ones. */
  readonly settings: AppSettings;
  /** A control changed settings: the app window applies them at once, the page of the server when the form is loaded. */
  readonly settingChanged: (patch: Readonly<Partial<AppSettings>>) => void;
  /** The colours of the app now. */
  readonly appColors: () => AppStyle;
  /** Whether a secret of the source is stored now. */
  readonly hasSecret: () => boolean;
  /** Delete the stored secret; answers with the text to show at its field, null when there is none. */
  readonly removeSecret: () => Promise<string | null>;
  /** Call a channel of the source that only answers (is this a feed?); the answer is not validated yet. */
  readonly ask: (channel: IpcChannel, args: readonly unknown[]) => Promise<Asked<unknown>>;
  /** Whether everything runs and is kept on the PC the user sits at. */
  readonly onThisPc: boolean;
}

/** The form of a source. */
export interface SourceForm {
  /** The fields, in order. */
  readonly nodes: readonly HTMLElement[];
  /** Check what was entered and work out what to save. */
  readonly check: () => FormCheck;
}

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

/** The parts of one form on the screen. */
export class FormParts {
  /** The buttons that remove a stored secret (they stand next to the button that loads the form). */
  readonly removers: HTMLButtonElement[] = [];
  /** The settings the form changes (a copy of the saved ones). */
  readonly draft: AppSettings;
  /** Whether the user entered something. */
  changed = false;
  readonly #host: FormHost;
  readonly #controls = new Map<string, Control>();
  /** The fields of the secret. */
  readonly #secretInputs: HTMLInputElement[] = [];
  /** Draws what shows the colours of the app. */
  readonly #appColorParts: (() => void)[] = [];
  /** Draws what depends on whether a secret is stored. */
  readonly #secretParts: (() => void)[] = [];

  /** @param host what the page does for the form */
  constructor(host: FormHost) {
    this.#host = host;
    this.draft = host.settings;
  }

  /** @returns whether a secret of the source is stored now (a new address deletes it) */
  get hasSecret(): boolean {
    return this.#host.hasSecret();
  }

  /** Tell the form that something was entered (so that a redraw does not throw it away). */
  touched(): void {
    this.changed = true;
  }

  /**
   * Texts that are true only where everything runs on the PC of the user.
   * @param texts the texts
   * @returns them in the app window, none on the page of the server
   */
  thisPc(...texts: MessageKey[]): MessageKey[] {
    return this.#host.onThisPc ? texts : [];
  }

  /**
   * Give a control the name its errors have in the check of the form.
   * @param name the name
   * @param control the control
   * @returns the same control
   */
  named<C extends Control>(name: string, control: C): C {
    this.#controls.set(name, control);
    return control;
  }

  /**
   * Show the errors of a check, clear the lines of all other fields and go to the first wrong one.
   * @param errors the text per field
   */
  showErrors(errors: Readonly<Record<string, MessageKey>>): void {
    let first: Control | null = null;
    for (const [name, control] of this.#controls) {
      const key = errors[name];
      control.setError(key === undefined ? null : t(key));
      if (key !== undefined) first ??= control;
    }
    first?.root.querySelector<HTMLElement>("input, select")?.focus();
  }

  /**
   * A text field.
   * @param name the name of its errors
   * @param label the label
   * @param options start value, limit, placeholder, kind, the keyboard on a phone and the text behind the "i" button
   * @returns the control; its `input.value` is what the user typed
   */
  text(
    name: string,
    label: MessageKey,
    options: Omit<Parameters<typeof textInput>[1], "onInput">,
  ): TextControl {
    return this.named(name, textInput(t(label), { ...options, onInput: () => this.touched() }));
  }

  /**
   * Change settings of the form with a control. What is typed is no change yet: the check reads it when the form is sent.
   * @param patch the settings
   */
  change(patch: Partial<AppSettings>): void {
    Object.assign(this.draft, patch);
    this.touched();
    this.#host.settingChanged(patch);
  }

  /**
   * Change a setting of the draft.
   * @param key the name of the setting
   * @param value the new value
   */
  set<K extends keyof AppSettings>(key: K, value: AppSettings[K]): void {
    this.change({ [key]: value });
  }

  /**
   * Ask the source something while the form is filled in.
   * @param channel the channel of the source
   * @param args its arguments
   * @param schema what the answer looks like
   * @returns the answer, or the text to show when there is none
   */
  async ask<T>(channel: IpcChannel, args: readonly unknown[], schema: z.ZodType<T>): Promise<Asked<T>> {
    const answer = await this.#host.ask(channel, args);
    if (!answer.ok) return answer;
    const parsed = schema.safeParse(answer.value);
    return parsed.success ? { ok: true, value: parsed.data } : { ok: false, text: t("web.error.refused") };
  }

  /**
   * A line that only shows while a round display is connected (the page marks itself, see the style sheet).
   * @param text the line
   * @returns the node
   */
  roundHint(text: MessageKey): HTMLElement {
    return el("p", { class: "form-status round-hint", text: t(text) });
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
  theme(key: "lhmTheme" | "rssTheme" | "calendarTheme" | "uptimekumaTheme" | "beszelTheme"): HTMLElement {
    return this.choice(key, "common.theme", themes());
  }

  /**
   * The two colours of a card and the switch that lets it follow the colours of the app. While it follows, the sliders
   * are locked and show the colours of the app.
   * @param keys the settings: the switch and the two sliders
   * @param info the text behind the "i" button of the first slider
   * @returns the nodes
   */
  colors(keys: ColorKeys, info?: InfoSpec): HTMLElement[] {
    const { draft } = this;
    const colors = {
      follow: draft[keys.follow],
      primary: draft[keys.primary],
      secondary: draft[keys.secondary],
    };
    const save = ({ follow, primary, secondary }: Colors): void =>
      this.change({ [keys.follow]: follow, [keys.primary]: primary, [keys.secondary]: secondary });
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
    const show = (): void => {
      const app = this.#host.appColors();
      const place = (slider: HueControl, own: number, followed: number): void =>
        slider.setLocked(colors.follow, colors.follow ? followed : own % HUE_STEPS);
      place(primary, colors.primary, app.primary);
      place(secondary, colors.secondary, app.secondary);
    };
    show();
    // Only sliders that follow: the others may be in the hand of the user.
    this.#appColorParts.push(() => {
      if (colors.follow) show();
    });
    const follow = checkbox(t("common.useAppColors"), colors.follow, (value) => {
      change({ follow: value });
      show();
    });
    return [follow, primary.root, secondary.root];
  }

  /**
   * The field of the source's secret, with the button that removes a stored one. A stored secret is never shown.
   * @param label the label
   * @param options the text of the button, the placeholder while none is stored, the limit and the text behind the "i"
   *   button
   * @returns the control
   */
  secret(
    label: MessageKey,
    options: {
      removeLabel: MessageKey;
      placeholder?: MessageKey;
      maxLength?: number;
      info?: InfoSpec;
    },
  ): TextControl {
    const { info, placeholder } = options;
    const control = this.text("secret", label, {
      value: "",
      maxLength: options.maxLength ?? 4096,
      secret: true,
      ...(info === undefined ? {} : { info }),
    });
    this.#secretInputs.push(control.input);
    this.drawnWithSecret(() => {
      const key = this.hasSecret ? "common.storedKeepEmpty" : placeholder;
      control.input.placeholder = key === undefined ? "" : t(key);
    });
    this.addRemover(options.removeLabel);
    return control;
  }

  /**
   * The user name and the password of a login that is optional, side by side, with the button that removes a stored one.
   * The names of their errors are "user" and "secret" (as in `checkLogin`).
   * @param options the texts
   * @returns the row and its two fields
   */
  login(options: { userLabel: MessageKey; userPlaceholder: MessageKey; info: InfoSpec }): {
    readonly root: HTMLElement;
    readonly user: TextControl;
    readonly password: TextControl;
  } {
    const user = this.text("user", options.userLabel, {
      value: "",
      maxLength: 128,
      info: options.info,
    });
    const password = this.text("secret", "common.password", { value: "", maxLength: 256, secret: true });
    this.#secretInputs.push(user.input, password.input);
    this.drawnWithSecret(() => {
      user.input.placeholder = t(this.hasSecret ? "common.stored" : options.userPlaceholder);
      password.input.placeholder = t(this.hasSecret ? "common.stored" : "common.password");
    });
    this.addRemover("common.removeStoredLogin");
    return {
      root: el("div", { class: "form-row form-row--even form-row--fields" }, user.root, password.root),
      user,
      password,
    };
  }

  /**
   * Add the button that removes the stored secret. It is only there while one is stored.
   * @param label the text of the button
   */
  addRemover(label: MessageKey): void {
    const remove = async (): Promise<void> => {
      const problem = await this.#host.removeSecret();
      if (problem !== null) this.#controls.get("secret")?.setError(problem);
    };
    const remover = button(t(label), () => void remove(), { class: "btn-secondary" });
    this.drawnWithSecret(() => {
      remover.hidden = !this.hasSecret;
    });
    this.removers.push(remover);
  }

  /**
   * The line that warns when the secret would travel unencrypted to the typed address.
   * @param url the field of the address
   * @param secret the field of the secret
   * @param origin reads the typed address, null for one that cannot be used
   * @param text the warning
   * @returns the line
   */
  plainHttpHint(
    url: TextControl,
    secret: TextControl,
    origin: (typed: string) => string | null,
    text: MessageKey,
  ): HTMLElement {
    const line = el("p", { class: "form-status", attrs: { id: `${secret.input.id}-hint` } });
    const draw = (): void => {
      line.textContent = isPlainHttpToOtherHost(origin(url.input.value)) ? t(text) : "";
    };
    url.input.addEventListener("input", draw);
    draw();
    const described = secret.input.getAttribute("aria-describedby") ?? "";
    secret.input.setAttribute("aria-describedby", `${line.id} ${described}`.trim());
    return line;
  }

  /** What was typed as the secret was stored: forget it, and draw what depends on the secret. */
  secretStored(): void {
    for (const input of this.#secretInputs) input.value = "";
    this.secretChanged();
  }

  /** The colours of the app changed: move the sliders that show them. */
  appColorsChanged(): void {
    for (const draw of this.#appColorParts) draw();
  }

  /** A secret was stored or deleted: draw what depends on it. */
  secretChanged(): void {
    for (const draw of this.#secretParts) draw();
  }

  /**
   * Draw a part now and whenever a secret was stored or deleted.
   * @param draw draws it
   */
  drawnWithSecret(draw: () => void): void {
    this.#secretParts.push(draw);
    draw();
  }
}
