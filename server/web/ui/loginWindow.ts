/**
 * The login window: one hidden number field over drawn cells, as many as the PIN has digits, and without a PIN the two
 * steps to set one up (the code on the display, then the PIN twice). Thin DOM code; what an answer means and which
 * inputs count is in `../login.ts`. It fills the page of its own (`login.html`) and the window that covers the
 * configuration page when a login ended (`loginOverlay.ts`).
 */

import { setRichText } from "../../../src/renderer/i18n";
import { t } from "../../../src/shared/i18n/translate";
import type { MessageKey } from "../../../src/shared/i18n/messages";
import { CODE_DIGITS, PIN_DEFAULT_DIGITS, PIN_MAX_DIGITS, PIN_MIN_DIGITS } from "../../src/auth/pinRules";
import { digitsOf, formatRemaining, isTyped, loginProblemText } from "../login";
import type { LoginApi, LoginResult } from "../login";
import { button, el, uid } from "../../../src/sourcekit/form/dom";

/** The time until the window tries to reach the server again. */
const RETRY_MS = 3000;

/** What the window needs. */
export interface LoginWindowOptions {
  readonly api: LoginApi;
  /** Whether a login ended while the page was open (another line above the field). */
  readonly ended: boolean;
  /** Called when somebody is logged in. */
  readonly onDone: () => void;
}

/** A row of cells for digits. */
interface DigitField {
  readonly root: HTMLElement;
  readonly input: HTMLInputElement;
  value(): string;
  clear(): void;
  /** Keep digits out while the server is asked or nothing is accepted. */
  lock(locked: boolean): void;
}

/**
 * Create an element of a drawing.
 * @param tag the tag name
 * @param attrs its attributes
 * @param children its children
 * @returns the element
 */
function make(tag: string, attrs: Readonly<Record<string, string>>, ...children: Node[]): SVGElement {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

/**
 * The icon of the app.
 * @returns the drawing
 */
function logo(): SVGElement {
  const id = uid("login-logo");
  const paint = `url(#${id})`;
  return make(
    "svg",
    { class: "login-logo", viewBox: "0 0 256 256", fill: "none", "aria-hidden": "true" },
    make(
      "linearGradient",
      { id, x1: "36", y1: "20", x2: "220", y2: "236", gradientUnits: "userSpaceOnUse" },
      make("stop", { class: "logo-stop-start", offset: "0" }),
      make("stop", { class: "logo-stop-end", offset: "1" }),
    ),
    make("rect", {
      x: "44",
      y: "20",
      width: "168",
      height: "216",
      rx: "36",
      fill: "#0b0f1a",
      stroke: paint,
      "stroke-width": "16",
    }),
    make("path", {
      d: "M118 78h20v20h20v20h20v20h-20v20h-20v20h-20v-20H98v-20H78v-20h20V98h20V78Z",
      fill: paint,
    }),
  );
}

/**
 * Make a field for digits.
 * @param digits how many it takes
 * @param label the accessible name
 * @param autocomplete what the browser may fill in: a saved PIN, a new one, or a code (which is shown as digits)
 * @param onFull called when the last digit was entered, with whether somebody typed or pasted it
 * @returns the field
 */
function digitField(
  digits: number,
  label: string,
  autocomplete: "current-password" | "new-password" | "one-time-code",
  onFull: (typed: boolean) => void,
): DigitField {
  const secret = autocomplete !== "one-time-code";
  const input = el("input", {
    class: "pin-input",
    attrs: {
      type: secret ? "password" : "text",
      inputmode: "numeric",
      autocomplete,
      spellcheck: "false",
      "aria-label": label,
    },
  });
  const cells = Array.from({ length: digits }, () => el("span", { class: "pin-cell" }));
  const root = el(
    "div",
    { class: "pin-field" },
    el("div", { class: "pin-cells", attrs: { "aria-hidden": "true" } }, ...cells),
    input,
  );
  const draw = (): void => {
    for (const [index, cell] of cells.entries()) {
      const digit = input.value[index];
      cell.classList.toggle("full", digit !== undefined);
      cell.classList.toggle("now", index === input.value.length);
      cell.textContent = secret ? "" : (digit ?? "");
    }
  };
  // The drawn cells know no caret, so it always stays at the end.
  const caretToEnd = (): void => input.setSelectionRange(input.value.length, input.value.length);
  input.addEventListener("focus", caretToEnd);
  input.addEventListener("click", caretToEnd);
  input.addEventListener("input", (event) => {
    input.value = digitsOf(input.value, digits);
    draw();
    if (input.value.length === digits) onFull(isTyped((event as InputEvent).inputType));
  });
  draw();
  return {
    root,
    input,
    value: () => input.value,
    clear: () => {
      input.value = "";
      draw();
    },
    lock: (locked) => {
      input.readOnly = locked;
      root.classList.toggle("off", locked);
    },
  };
}

/**
 * Put the login window into the page.
 * @param host where it goes
 * @param options the requests and what follows
 */
export function mountLoginWindow(host: HTMLElement, options: LoginWindowOptions): void {
  const { api, onDone } = options;
  const title = el("h1", { attrs: { id: uid("login-title"), tabindex: "-1" } });
  const text = el("p", { class: "login-text" });
  const body = el("div");
  const message = el("p", { class: "login-message", attrs: { role: "status" } });
  const foot = el("div", { class: "login-foot" });
  const box = el(
    "section",
    { class: "login-box", attrs: { "aria-labelledby": title.id } },
    logo(),
    title,
    text,
    body,
    message,
    foot,
  );
  host.replaceChildren(box);
  let timer: ReturnType<typeof setInterval> | undefined;

  const say = (words: string, failed = false): void => {
    message.textContent = words;
    message.classList.toggle("failed", failed);
  };
  const sayKey = (key: MessageKey): void => say(t(key), true);

  /**
   * Count down.
   * @param ms the time
   * @param show writes the remaining time
   * @param over called at the end
   */
  const countDown = (ms: number, show: (time: string) => void, over: () => void): void => {
    clearInterval(timer);
    const end = performance.now() + ms;
    const step = (): void => {
      const left = end - performance.now();
      if (left > 0) {
        show(formatRemaining(left));
        return;
      }
      clearInterval(timer);
      over();
    };
    timer = setInterval(step, 250);
    step();
  };

  const draw = (heading: string, words: string, ...content: Node[]): void => {
    clearInterval(timer);
    title.textContent = heading;
    text.textContent = words;
    body.replaceChildren(...content);
    foot.replaceChildren();
    say("");
  };

  /**
   * Shake the field and say what was wrong.
   * @param field the field
   * @param result the answer
   */
  const wrong = (field: DigitField, result: Exclude<LoginResult<unknown>, { kind: "ok" }>): void => {
    const problem = loginProblemText(result);
    say(t(problem.key, problem.params), true);
    field.clear();
    field.root.classList.remove("shake");
    // Reading the layout starts the animation again.
    void field.root.offsetWidth;
    field.root.classList.add("shake");
    field.input.focus();
  };

  /**
   * Say how long nothing is accepted, and go on afterwards.
   * @param field the field
   * @param ms the time
   * @param over called at its end
   */
  const waitForLock = (field: DigitField, ms: number, over: () => void): void => {
    field.clear();
    field.lock(true);
    countDown(
      ms,
      (time) => say(t("web.login.locked", { time }), true),
      () => {
        field.lock(false);
        say("");
        over();
      },
    );
  };

  /** Ask the server what to show: the login, or the setup when there is no PIN. */
  const start = async (): Promise<void> => {
    const status = await api.status();
    if (status.kind !== "ok") {
      draw("Glimmer", "");
      const problem = loginProblemText(status);
      say(t(problem.key, problem.params), true);
      setTimeout(() => void start(), RETRY_MS);
      return;
    }
    if (status.value.digits === null) await askForCode();
    else askForPin(status.value.digits, status.value.lockedMs);
  };

  const askForPin = (digits: number, lockedMs: number): void => {
    const send = async (): Promise<void> => {
      if (field.input.readOnly || field.value().length !== digits) return;
      field.lock(true);
      const result = await api.logIn(field.value());
      field.lock(false);
      if (result.kind === "ok") onDone();
      else if (result.kind === "locked") waitForLock(field, result.retryMs, () => field.input.focus());
      else if (result.why === "noPin") void start();
      else {
        submit.hidden = true;
        wrong(field, result);
      }
    };
    // Typed digits are sent by themselves; a PIN the browser filled in waits for the button.
    const field = digitField(digits, t("web.login.pinLabel", { digits }), "current-password", (typed) => {
      submit.hidden = typed;
      if (typed) void send();
    });
    const submit = el("button", {
      class: "btn-primary login-submit",
      text: t("web.login.logIn"),
      attrs: { type: "submit" },
    });
    submit.hidden = true;
    const form = el("form", { attrs: { novalidate: "" } }, field.root, submit);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void send();
    });
    field.input.addEventListener("input", () => {
      if (field.value().length < digits) say(t("web.login.digits", { digits }));
    });
    draw("Glimmer", t(options.ended ? "web.login.sessionEnded" : "web.login.enterPin"), form);
    say(t("web.login.digits", { digits }));
    const help = el("p");
    setRichText(help, t("web.login.forgotHelp"));
    foot.append(el("details", {}, el("summary", { text: t("web.login.forgot") }), help));
    if (lockedMs > 0) waitForLock(field, lockedMs, () => field.input.focus());
    else field.input.focus();
  };

  const askForCode = async (): Promise<void> => {
    const send = async (): Promise<void> => {
      if (field.input.readOnly) return;
      field.lock(true);
      const result = await api.enterCode(field.value());
      field.lock(false);
      if (result.kind === "ok") askForNewPin(result.value);
      else if (result.kind === "locked") waitForLock(field, result.retryMs, () => void askForCode());
      else if (result.why === "pinExists") void start();
      else if (result.why === "codeExpired") expired();
      else wrong(field, result);
    };
    const field = digitField(
      CODE_DIGITS,
      t("web.login.codeLabel", { digits: CODE_DIGITS }),
      "one-time-code",
      () => void send(),
    );
    const again = button(t("web.login.showCode"), () => void askForCode(), {
      class: "btn-primary login-submit",
    });
    again.hidden = true;
    const expired = (): void => {
      clearInterval(timer);
      field.clear();
      field.lock(true);
      sayKey("web.login.codeExpired");
      again.hidden = false;
    };
    const valid = el("p", { class: "login-valid" });
    draw(t("web.login.welcome"), t("web.login.enterCode"), field.root, valid, again);
    foot.append(el("p", { text: t("web.login.noCode") }));
    const shown = await api.showCode();
    if (shown.kind === "locked") {
      waitForLock(field, shown.retryMs, () => void askForCode());
    } else if (shown.kind === "failed") {
      if (shown.why === "pinExists") {
        void start();
        return;
      }
      field.lock(true);
      const problem = loginProblemText(shown);
      say(t(problem.key, problem.params), true);
      again.hidden = false;
    } else {
      countDown(
        shown.value,
        (time) => (valid.textContent = t("web.login.codeValid", { time })),
        () => {
          valid.textContent = "";
          expired();
        },
      );
      field.input.focus();
    }
  };

  const askForNewPin = (ticket: string): void => {
    let first!: DigitField;
    let second!: DigitField;
    const fields = el("div");
    const drawFields = (digits: number): void => {
      first = digitField(
        digits,
        `${t("web.login.newPin")}, ${t("web.login.digits", { digits })}`,
        "new-password",
        (typed) => {
          if (typed) second.input.focus();
        },
      );
      second = digitField(
        digits,
        `${t("web.login.repeatPin")}, ${t("web.login.digits", { digits })}`,
        "new-password",
        () => undefined,
      );
      fields.replaceChildren(
        el("p", { class: "login-label", text: t("web.login.newPin") }),
        first.root,
        el("p", { class: "login-label", text: t("web.login.repeatPin") }),
        second.root,
      );
    };
    const lengths = el("fieldset", { class: "pin-lengths" });
    lengths.append(el("legend", { text: t("web.login.length") }));
    const group = uid("pin-length");
    for (let digits = PIN_MIN_DIGITS; digits <= PIN_MAX_DIGITS; digits++) {
      const choice = el("input", { attrs: { type: "radio", name: group, value: String(digits) } });
      choice.checked = digits === PIN_DEFAULT_DIGITS;
      choice.addEventListener("change", () => {
        drawFields(digits);
        say("");
      });
      lengths.append(el("label", {}, choice, el("span", { text: String(digits) })));
    }
    const save = el("button", {
      class: "btn-primary login-submit",
      text: t("web.login.savePin"),
      attrs: { type: "submit" },
    });
    const form = el("form", { attrs: { novalidate: "" } }, lengths, fields, save);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void send();
    });
    const send = async (): Promise<void> => {
      if (save.disabled) return;
      const pin = first.value();
      const short = [first, second].find(
        (field) => field.value().length < field.root.querySelectorAll(".pin-cell").length,
      );
      if (short !== undefined) {
        short.input.focus();
        return;
      }
      if (second.value() !== pin) {
        sayKey("web.login.repeatDiffers");
        second.clear();
        second.input.focus();
        return;
      }
      save.disabled = true;
      const result = await api.create(ticket, pin);
      save.disabled = false;
      if (result.kind === "ok") {
        onDone();
        return;
      }
      if (result.kind === "failed" && (result.why === "codeExpired" || result.why === "pinExists")) {
        void start();
        return;
      }
      const problem = loginProblemText(result);
      say(t(problem.key, problem.params), true);
    };
    drawFields(PIN_DEFAULT_DIGITS);
    draw(t("web.login.newPinTitle"), t("web.login.newPinText"), form);
    foot.append(el("p", { text: t("web.login.avoid") }));
    first.input.focus();
  };

  void start();
}
