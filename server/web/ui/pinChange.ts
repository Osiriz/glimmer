/**
 * Changing the PIN, in the settings dialog. Thin DOM code: the form is in `index.html`, its rules are in `../login.ts`.
 */

import { t } from "../../../src/shared/i18n/translate";
import { digitsOf, loginProblemText, pinChangeProblem } from "../login";
import type { LoginApi } from "../login";
import { PIN_MAX_DIGITS } from "../../src/auth/pinRules";
import { byId } from "./dom";

/**
 * Scroll to a part of the dialog. Its footer covers its lower edge, so the nearest place would not be enough.
 * @param element the part
 */
function reveal(element: HTMLElement): void {
  element.scrollIntoView({ block: "center" });
}

/**
 * Wire the form.
 * @param api the requests of the login
 * @param onChanged called after a change: the page has a new login then
 */
export function mountPinChange(api: LoginApi, onChanged: () => void): void {
  const open = byId<HTMLButtonElement>("pin-change-open");
  const form = byId<HTMLFormElement>("pin-change");
  const status = byId("pin-status");
  const inputs = ["pin-current", "pin-new", "pin-repeat"].map((id) => byId<HTMLInputElement>(id));
  const [current, wanted, repeated] = inputs as [HTMLInputElement, HTMLInputElement, HTMLInputElement];

  const say = (text: string, failed: boolean): void => {
    status.textContent = text;
    status.classList.toggle("form-status-error", failed);
    if (text !== "") reveal(status);
  };
  const show = (shown: boolean): void => {
    form.hidden = !shown;
    open.setAttribute("aria-expanded", String(shown));
    for (const input of inputs) input.value = "";
  };
  open.addEventListener("click", () => {
    say("", false);
    show(form.hidden !== false);
    if (form.hidden) return;
    current.focus({ preventScroll: true });
    reveal(form);
  });
  for (const input of inputs) {
    input.addEventListener("input", () => {
      const digits = digitsOf(input.value, PIN_MAX_DIGITS);
      if (digits !== input.value) input.value = digits;
    });
  }
  // What was typed must not wait in a closed dialog.
  byId("settings-dialog").addEventListener("close", () => {
    say("", false);
    show(false);
  });

  let running = false;
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (running) return;
    const problem = pinChangeProblem(current.value, wanted.value, repeated.value);
    if (problem !== null) {
      say(t(problem), true);
      return;
    }
    running = true;
    void api.change(current.value, wanted.value).then((result) => {
      running = false;
      if (result.kind === "ok") {
        show(false);
        say(t("web.pin.changed"), false);
        onChanged();
        return;
      }
      const why = loginProblemText(result);
      current.value = "";
      current.focus({ preventScroll: true });
      say(t(why.key, why.params), true);
    });
  });
}
