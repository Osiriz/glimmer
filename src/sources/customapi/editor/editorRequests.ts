/** What the editor asks the host for: a sample of the API, and to save the setup. */

import { t } from "../../../shared/i18n/translate";
import type { CustomapiSetup } from "../model";
import type { SampleAnswer } from "../sample";
import type { EditorSession, SaveCheck, SaveResult } from "./dialogLogic";

/** What the two variants do differently when something is asked for. */
export interface RequestHost {
  /**
   * Ask the API once.
   * @param connection the typed address and login, null for the stored ones
   * @param patterns the expressions to try on it
   * @returns the sample or why there is none; a text when the call itself failed
   */
  readonly loadSample: (
    connection: string | null,
    patterns: readonly string[],
  ) => Promise<SampleAnswer | string>;
  /**
   * Save the setup and put it on the display.
   * @param setup the setup
   * @param connection the typed address and login, null to keep the stored ones
   * @returns whether it is saved, and what went wrong
   */
  readonly save: (setup: CustomapiSetup, connection: string | null) => Promise<SaveResult>;
  /** @returns the names of the other cards, none of which can be taken */
  readonly otherNames: () => readonly string[];
}

/** The parts of the dialog the requests work with. */
export interface RequestParts {
  readonly host: RequestHost;
  readonly session: EditorSession;
  readonly buttons: {
    readonly load: HTMLButtonElement;
    readonly save: HTMLButtonElement;
    readonly remove: HTMLButtonElement;
  };
  /** @returns what is typed for the address and the login, to tell whether it changed */
  readonly typedStamp: () => string;
  readonly isOpen: () => boolean;
  /** @returns the text to send, null for the stored connection, undefined when something typed is wrong */
  readonly readTyped: () => string | null | undefined;
  /** Whether a number that cannot be used keeps the card open. */
  readonly mustStay: () => boolean;
  /** Go to the name of the card. */
  readonly focusName: () => void;
  /** Say something at the bottom. */
  readonly say: (text: string, failed?: boolean) => void;
  /** Say something about the address or the sample. */
  readonly tell: (text: string, failed?: boolean) => void;
  /** Say where the sample is from. */
  readonly tellSample: () => void;
  /** Go to the value whose options contradict each other. */
  readonly showContradiction: (
    found: Extract<SaveCheck, { contradiction: unknown }>["contradiction"],
  ) => void;
  /** A new sample is there. */
  readonly loaded: () => void;
  /**
   * The setup is saved.
   * @param dropped whether empty cards were left out
   * @param typedSince whether something was typed for the address or the login while it was saved
   */
  readonly saved: (dropped: boolean, typedSince: boolean) => void;
}

/** The requests of the editor. */
export interface EditorRequests {
  /** Ask the API and list what it answers. */
  readonly loadSample: () => Promise<void>;
  /**
   * Check the draft and go to what is wrong.
   * @returns the setup, null when it cannot be saved
   */
  readonly checked: () => CustomapiSetup | null;
  /** Save the setup and show it. */
  readonly saveAll: () => Promise<void>;
  /** Nobody waits for the sample on its way any more: its buttons are free again. */
  readonly release: () => void;
  /** @returns whether everything that is there is being saved right now: closing loses nothing */
  readonly isAllSent: () => boolean;
}

/**
 * Build the requests.
 * @param parts what they work with
 * @returns the requests
 */
export function editorRequests(parts: RequestParts): EditorRequests {
  const { host, session, say, tell, tellSample } = parts;
  const { load, save, remove } = parts.buttons;
  let saving = false;
  // What is being saved.
  let sending: { readonly draft: EditorSession["draft"]; readonly typed: string } | null = null;
  let pressed: HTMLButtonElement | null = null;

  /** Lock the buttons that have to wait. Saving does not wait for a sample: an address that does not answer takes long. */
  const lockButtons = (): void => {
    // A button that is disabled loses the focus: it gets it back, unless the user went on elsewhere.
    pressed = [load, save].find((each) => each === document.activeElement) ?? pressed;
    load.disabled = saving || session.isLoading;
    save.disabled = saving;
    // Deleting and saving must not run side by side.
    remove.disabled = saving;
    if (pressed === null || pressed.disabled) return;
    if ([document.body, load, save].some((each) => each === document.activeElement)) pressed.focus();
    pressed = null;
  };

  const loadSample = async (): Promise<void> => {
    const text = parts.readTyped();
    if (text === undefined || saving || session.isLoading) return;
    const request = session.ask(text);
    lockButtons();
    tell(t("customapi.loading"));
    const answer = await host.loadSample(text, request.patterns);
    if (!parts.isOpen() || !session.arrived(request)) return;
    lockButtons();
    if (typeof answer !== "string") session.toldLogin(answer.login);
    if (typeof answer === "string" || !answer.ok) {
      const problem =
        typeof answer === "string"
          ? answer
          : t(`customapi.problem.${answer.problem}`, { status: answer.status });
      tell(problem, true);
      return;
    }
    session.loaded(answer, request);
    tellSample();
    parts.loaded();
  };

  const checked = (): CustomapiSetup | null => {
    if (parts.mustStay()) return null;
    const result = session.check(host.otherNames());
    if ("setup" in result) return result.setup;
    if ("contradiction" in result) {
      parts.showContradiction(result.contradiction);
      return null;
    }
    say(t(`customapi.${result.problem}`), true);
    if (result.problem === "nameMissing" || result.problem === "nameTaken") parts.focusName();
    return null;
  };

  const saveAll = async (): Promise<void> => {
    if (saving) return;
    const sent = session.draft;
    const setup = checked();
    if (setup === null) return;
    const text = parts.readTyped();
    if (text === undefined) return;
    saving = true;
    const typed = parts.typedStamp();
    sending = { draft: sent, typed };
    lockButtons();
    say("");
    const { saved, problem } = await host.save(setup, text);
    if (!parts.isOpen()) {
      if (saved) session.savedClosed(sent);
      return;
    }
    saving = false;
    sending = null;
    if (!saved) {
      lockButtons();
      say(problem, true);
      return;
    }
    const wasLoading = session.isLoading;
    const isNew = session.saved(setup, sent, text);
    const typedSince = parts.typedStamp() !== typed;
    lockButtons();
    // Nobody waits for that sample any more.
    if (wasLoading && !session.isLoading) tellSample();
    const dropped = setup.cards.length < sent.cards.length;
    parts.saved(dropped, typedSince);
    if (problem === null) say(t(dropped ? "customapi.savedWithoutEmpty" : "customapi.savedAndShown"));
    else say(t("customapi.savedNotShown", { reason: problem }), true);
    // The values listed until now were those of another address.
    // Not while the next address is typed: loading would mark it as unfinished.
    if (isNew && !typedSince) await loadSample();
  };

  const isAllSent = (): boolean =>
    sending !== null && sending.draft === session.draft && sending.typed === parts.typedStamp();

  return { loadSample, checked, saveAll, release: lockButtons, isAllSent };
}
