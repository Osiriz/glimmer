/**
 * What the form of a source is built with, in the app window and on the page of the server: the fields, their lines for
 * errors and what belongs to a stored secret. A form puts the parts together by hand and adds what only it needs. A part
 * comes in here only when at least two sources need it, and never gets an option for a single one.
 */

import type { MessageKey } from "../../shared/i18n/messages";
import { t } from "../../shared/i18n/translate";
import { isPlainHttpToOtherHost } from "../plainHttp";
import type { FormCheck } from "./check";
import { type Control, type TextControl, textInput } from "./controls";
import { button, el } from "./dom";
import type { InfoSpec } from "./info";

/** Everything in which the app window and the page of the server differ for a form. */
export interface FormHost {
  /** Whether a secret of the source is stored now. */
  readonly hasSecret: () => boolean;
  /** Delete the stored secret; answers with the text to show at its field, null when there is none. */
  readonly removeSecret: () => Promise<string | null>;
  /** Whether secrets are kept on the PC the user sits at. */
  readonly storesOnThisPc: boolean;
}

/** The form of a source. */
export interface SourceForm {
  /** The fields, in order. */
  readonly nodes: readonly HTMLElement[];
  /** Check what was entered and work out what to save. */
  readonly check: () => FormCheck;
}

/** The parts of one form on the screen. */
export class FormParts {
  /** The buttons that remove a stored secret (they stand next to the button that loads the form). */
  readonly removers: HTMLButtonElement[] = [];
  /** Whether the user entered something. */
  changed = false;
  readonly #host: FormHost;
  readonly #controls = new Map<string, Control>();
  /** The fields of the secret. */
  readonly #secretInputs: HTMLInputElement[] = [];
  /** Draws what depends on whether a secret is stored. */
  readonly #secretParts: (() => void)[] = [];

  /** @param host what the page does for the form */
  constructor(host: FormHost) {
    this.#host = host;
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
   * The field of the source's secret, with the button that removes a stored one. A stored secret is never shown.
   * @param label the label
   * @param options the text of the button, the placeholder while none is stored, the limit and the text behind the "i"
   *   button, with a paragraph that is true only where the secret is kept on the PC of the user
   * @returns the control
   */
  secret(
    label: MessageKey,
    options: {
      removeLabel: MessageKey;
      placeholder?: MessageKey;
      maxLength?: number;
      info?: InfoSpec;
      thisPcInfo?: MessageKey;
    },
  ): TextControl {
    const { info, placeholder } = options;
    const control = this.text("secret", label, {
      value: "",
      maxLength: options.maxLength ?? 4096,
      secret: true,
      ...(info === undefined ? {} : { info: this.#secretInfo(info, options.thisPcInfo) }),
    });
    this.#secretInputs.push(control.input);
    this.#drawnWithSecret(() => {
      const key = this.hasSecret ? "common.storedKeepEmpty" : placeholder;
      control.input.placeholder = key === undefined ? "" : t(key);
    });
    this.addRemover(options.removeLabel);
    return control;
  }

  /**
   * The user name and the password of a login that is optional, side by side, with the button that removes a stored one.
   * The names of their errors are "user" and "secret" (as in `checkLogin`).
   * @param options the texts, with a paragraph that is true only where the login is kept on the PC of the user
   * @returns the row and its two fields
   */
  login(options: {
    userLabel: MessageKey;
    userPlaceholder: MessageKey;
    info: InfoSpec;
    thisPcInfo: MessageKey;
  }): { readonly root: HTMLElement; readonly user: TextControl; readonly password: TextControl } {
    const user = this.text("user", options.userLabel, {
      value: "",
      maxLength: 128,
      info: this.#secretInfo(options.info, options.thisPcInfo),
    });
    const password = this.text("secret", "common.password", { value: "", maxLength: 256, secret: true });
    this.#secretInputs.push(user.input, password.input);
    this.#drawnWithSecret(() => {
      user.input.placeholder = t(this.hasSecret ? "common.stored" : options.userPlaceholder);
      password.input.placeholder = t(this.hasSecret ? "common.stored" : "common.password");
    });
    this.addRemover("common.removeStoredLogin");
    return {
      root: el("div", { class: "form-row form-row--even" }, user.root, password.root),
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
    this.#drawnWithSecret(() => {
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

  /** Forget what was typed as the secret. */
  clearSecret(): void {
    for (const input of this.#secretInputs) input.value = "";
  }

  /** A secret was stored or deleted: draw what depends on it. */
  secretChanged(): void {
    for (const draw of this.#secretParts) draw();
  }

  /**
   * The text behind the "i" button of a secret.
   * @param info the text
   * @param thisPcInfo a paragraph that is true only where the secret is kept on the PC of the user
   * @returns the text for this page
   */
  #secretInfo(info: InfoSpec, thisPcInfo?: MessageKey): InfoSpec {
    if (thisPcInfo === undefined || !this.#host.storesOnThisPc) return info;
    return { ...info, texts: [...info.texts, thisPcInfo] };
  }

  /**
   * Draw a part now and whenever a secret was stored or deleted.
   * @param draw draws it
   */
  #drawnWithSecret(draw: () => void): void {
    this.#secretParts.push(draw);
    draw();
  }
}
