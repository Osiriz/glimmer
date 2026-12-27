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
   * @returns the sample or why there is none; a text when the call itself failed
   */
  readonly loadSample: (connection: string | null) => Promise<SampleAnswer | string>;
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
  readonly buttons: { readonly load: HTMLButtonElement; readonly save: HTMLButtonElement };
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
   */
  readonly saved: (dropped: boolean) => void;
}

/** The requests of the editor. */
export interface EditorRequests {
  /** Ask the API and list what it answers. */
  readonly loadSample: () => Promise<void>;
  /** Save the setup and show it. */
  readonly saveAll: () => Promise<void>;
}

/**
 * Build the requests.
 * @param parts what they work with
 * @returns the requests
 */
export function editorRequests(parts: RequestParts): EditorRequests {
  const { host, session, say, tell, tellSample } = parts;
  const { load, save } = parts.buttons;
  let saving = false;
  let pressed: HTMLButtonElement | null = null;

  /** Lock the buttons that have to wait. Saving does not wait for a sample: an address that does not answer takes long. */
  const lockButtons = (): void => {
    // A button that is disabled loses the focus: it gets it back, unless the user went on elsewhere.
    pressed = [load, save].find((each) => each === document.activeElement) ?? pressed;
    load.disabled = saving || session.isLoading;
    save.disabled = saving;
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
    const answer = await host.loadSample(text);
    if (!parts.isOpen() || !session.arrived(request)) return;
    lockButtons();
    if (typeof answer === "string" || !answer.ok) {
      const problem =
        typeof answer === "string"
          ? answer
          : t(`customapi.problem.${answer.problem}`, { status: answer.status });
      tell(problem, true);
      return;
    }
    session.loaded(answer, text);
    tellSample();
    parts.loaded();
  };

  const saveAll = async (): Promise<void> => {
    if (saving || parts.mustStay()) return;
    const sent = session.draft;
    const result = session.check(host.otherNames());
    if ("contradiction" in result) {
      parts.showContradiction(result.contradiction);
      return;
    }
    if ("problem" in result) {
      say(t(`customapi.${result.problem}`), true);
      if (result.problem === "nameMissing" || result.problem === "nameTaken") parts.focusName();
      return;
    }
    const text = parts.readTyped();
    if (text === undefined) return;
    saving = true;
    lockButtons();
    say("");
    const { saved, problem } = await host.save(result.setup, text);
    if (!parts.isOpen()) return;
    saving = false;
    if (!saved) {
      lockButtons();
      say(problem, true);
      return;
    }
    const wasLoading = session.isLoading;
    const isNew = session.saved(result.setup, sent, text);
    lockButtons();
    // Nobody waits for that sample any more.
    if (wasLoading && !session.isLoading) tellSample();
    const dropped = result.setup.cards.length < sent.cards.length;
    parts.saved(dropped);
    if (problem === null) say(t(dropped ? "customapi.savedWithoutEmpty" : "customapi.savedAndShown"));
    else say(t("customapi.savedNotShown", { reason: problem }), true);
    // The values listed until now were those of another address.
    if (isNew) await loadSample();
  };

  return { loadSample, saveAll };
}
