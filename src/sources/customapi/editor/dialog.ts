/**
 * The dialog that sets the source up, for the window of the app and for the configuration page alike: the address and
 * the login at the top, below them the values of the sample, the cards, and the picture of the display.
 *
 * Thin DOM code: what the dialog remembers and decides is in dialogLogic.ts, which builds on draft.ts, sampleTree.ts,
 * preview.ts and connectionForm.ts (all tested). Its parts are in connectionFields.ts, sampleList.ts, cardTabs.ts and
 * cardPane.ts. Values of the API are only ever written as text. Nothing is stored before "Save & show".
 */

import { t } from "../../../shared/i18n/translate";
import { CUSTOMAPI_MAX_CARDS, CUSTOMAPI_MAX_FIELDS, CUSTOMAPI_NAME_MAX_LENGTH } from "../model";
import type { CustomapiSetup } from "../model";
import type { SampleAnswer } from "../sample";
import { cardPane } from "./cardPane";
import { drawCardTabs } from "./cardTabs";
import { connectionFields } from "./connectionFields";
import { EditorSession, fitOf, intervalChoices, intervalText } from "./dialogLogic";
import type { SaveResult } from "./dialogLogic";
import { announce, button, dropdown, el, labelled, newId, redraw, textField } from "./dom";
import type { Draft } from "./draft";
import type { PlainFormat } from "./presentations";
import { previewOf } from "./preview";
import type { CardPreview, DisplaySize } from "./preview";
import { sampleList } from "./sampleList";
import type { TreeRow } from "./sampleTree";

/** What the two variants do differently. */
export interface EditorHost {
  /** Whether the machine Glimmer runs on may be asked. */
  readonly allowLoopback: boolean;
  /** @returns the saved setup, null when there is none */
  readonly saved: () => CustomapiSetup | null;
  /** @returns whether an address is stored */
  readonly hasConnection: () => boolean;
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
  /** @returns what went wrong, null when the address, the login and the cards are deleted */
  readonly remove: () => Promise<string | null>;
  /** @returns the size of the display */
  readonly displaySize: () => DisplaySize;
  /**
   * Show the picture of the display.
   * @param place where it goes
   * @returns ends it
   */
  readonly mountPicture: (place: HTMLElement) => () => void;
  /**
   * Called when the dialog opens: until it is closed, the content of the display stays.
   * @param close closes it; unsaved changes are there again the next time
   */
  readonly onOpen: (close: () => void) => void;
  readonly onClose: () => void;
}

/** The numbers the texts of the problems name. */
const LIMITS = { full: CUSTOMAPI_MAX_FIELDS, cardsFull: CUSTOMAPI_MAX_CARDS } as const;

/** The current values are written again at this pace (they hold times such as "3 h ago"). */
const TICK_MS = 20_000;

/**
 * Open the dialog.
 * @param host what the variant does
 */
export function openCustomapiEditor(host: EditorHost): void {
  if (document.querySelector(".capi-dialog") !== null) return;
  const session = new EditorSession(host.saved());
  let saving = false;
  const expanded = new Set<string>();
  const formats = new Map<string, PlainFormat>();

  // ---- the parts ----
  const title = el("h2", { text: t("customapi.title"), attrs: { tabindex: "-1" } });
  title.id = newId();
  const dialog = el("dialog", {
    class: "capi-dialog",
    attrs: { "aria-labelledby": title.id, closedby: "none" },
  });
  const state = el("p", { class: "capi-state", attrs: { role: "status", id: newId() } });
  const tabs = el("div", {
    class: "capi-tabs",
    attrs: { role: "group", "aria-label": t("customapi.cards") },
  });
  const pane = el("div", { class: "capi-card" });
  const picture = el("div", { class: "capi-picture" });
  const fits = el("p", { class: "capi-fits", attrs: { role: "status" } });
  const footer = el("div", { class: "capi-footer" });
  const message = el("p", { class: "form-status", attrs: { role: "status" } });

  const undo = button(t("customapi.undo"), () => {
    const before = session.undo();
    if (before === null) return;
    change(before, true);
    pane.querySelector("input")?.focus();
  });
  const say = (text: string, failed = false): void => {
    announce(message, text);
    message.classList.toggle("form-status-error", failed);
    session.forgetUndo();
    undo.hidden = true;
  };
  // About the address or the sample: right below the address, where it is seen on a phone as well.
  const tell = (text: string, failed = false): void => {
    announce(state, text);
    state.classList.toggle("form-status-error", failed);
  };
  const tellSample = (): void => {
    const { sample } = session;
    tell(
      sample === null
        ? ""
        : [
            t("customapi.detected", { format: sample.format.toUpperCase() }),
            sample.host,
            ...(sample.cut ? [t("customapi.cut")] : []),
          ].join(" · "),
    );
  };
  // A number of the open card that cannot be used.
  const wrongNumber = (part: ParentNode = pane): HTMLElement | null =>
    part.querySelector<HTMLElement>("[data-unusable]");
  // Such a number would be lost with another card: the open one stays, and the field gets the focus.
  const mustStay = (part?: ParentNode): boolean => {
    const wrong = wrongNumber(part);
    if (wrong === null) return false;
    wrong.focus();
    say(t("customapi.numberInvalid"), true);
    return true;
  };
  const isDirty = (): boolean => session.isDirty(connection.address(), wrongNumber() !== null);

  // ---- the address and the login ----
  const connection = connectionFields({
    input: () => {
      if (state.classList.contains("form-status-error")) tellSample();
      showConnection();
      showDirty();
    },
    login: () => showConnection(),
    problem: (text) => {
      tell(text, true);
      return state.id;
    },
  });
  const intervals = intervalChoices(session.draft.intervalS);
  const interval = dropdown(
    t("customapi.interval"),
    [{ choices: intervals.map((each) => ({ value: String(each), text: intervalText(each) })) }],
    String(session.draft.intervalS),
    (value) => change({ ...session.draft, intervalS: Number(value) }, false),
    "",
  );
  const load = button(t("customapi.loadSample"), () => void loadSample());

  const showConnection = (): void => connection.show(host.hasConnection(), session.storedHost);
  const readTyped = (): string | null | undefined =>
    connection.read(host.hasConnection(), host.allowLoopback);

  /** Ask the API and list what it answers. */
  const loadSample = async (): Promise<void> => {
    const text = readTyped();
    if (text === undefined || saving || session.isLoading) return;
    const request = session.ask(text);
    lockButtons();
    tell(t("customapi.loading"));
    const answer = await host.loadSample(text);
    if (!dialog.open || !session.arrived(request)) return;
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
    showConnection();
    drawTree();
    drawCard();
  };

  // ---- the values of the sample ----
  let marks = "";
  const values = sampleList(
    () => ({
      sample: session.sample,
      isStored: host.hasConnection(),
      used: session.usedRows(),
      takesValues: session.draft.cards[session.active]?.type === "values",
    }),
    {
      list: (row) => putList(row),
      toggle: (row) => toggle(row),
    },
  );

  /** Draw the list of the values. */
  const drawTree = (): void => {
    marks = session.marks();
    values.draw();
  };

  /**
   * Put a value on the open card or take it off.
   * @param row the value
   */
  const toggle = (row: TreeRow): void => {
    const result = session.toggled(row);
    if (result === null) return;
    if ("problem" in result) say(t(`customapi.${result.problem}`, { max: LIMITS.full }), true);
    else if ("removed" in result) takeAway(result.removed, result.name);
    else change(result.added, true);
  };

  /**
   * Put a list on a card of its own.
   * @param row the list
   */
  const putList = (row: TreeRow): void => {
    if (session.sample === null || mustStay()) return;
    const result = session.withList(row);
    if (result === "full") say(t("customapi.cardsFull", { max: LIMITS.cardsFull }), true);
    else if (result !== null) change(result.draft, true, result.active);
  };

  // ---- the cards ----
  let openPane: ReturnType<typeof cardPane> | null = null;

  /** Draw the tabs and the open card. */
  const drawCard = (): void => {
    openPane = cardPane({
      draft: () => session.draft,
      active: () => session.active,
      data: () => session.sample?.data ?? null,
      hasSample: () => session.sample !== null,
      change,
      remove: takeAway,
      mustStay,
      formats,
      expanded,
      redraw: drawCard,
    });
    redraw(pane, openPane.nodes);
    showPreview();
  };

  /**
   * Open another card.
   * @param index its place
   */
  const openCard = (index: number): void => {
    if (mustStay()) return;
    session.openCard(index);
    drawTree();
    drawCard();
  };

  /**
   * Draw the tabs.
   * @param previews what the cards would show
   */
  const drawTabs = (previews: readonly CardPreview[]): void => {
    drawCardTabs(
      tabs,
      { draft: session.draft, active: session.active, previews },
      {
        open: openCard,
        add: () => {
          if (mustStay()) return;
          const added = session.addedCard();
          change(added.draft, true, added.active);
        },
        move: (step) => {
          const next = session.movedCard(step);
          if (next !== null) change(next.draft, true, next.active);
        },
        remove: (name) => {
          const next = session.removedCard();
          takeAway(next.draft, name, next.active);
        },
      },
    );
  };

  /** Write the current values and whether everything fits. */
  const showPreview = (): void => {
    const { sample, draft } = session;
    const previews = sample === null ? [] : previewOf(draft, sample.data, host.displaySize(), Date.now());
    drawTabs(previews);
    const open = previews[session.active];
    if (open) openPane?.show(open);
    openPane?.check();
    const { hidden, filled } = fitOf(previews);
    const text = hidden === 0 ? t("customapi.fits") : t("customapi.fitsNot", { count: hidden });
    announce(fits, filled ? text : "");
    fits.classList.toggle("capi-fits-not", hidden > 0);
    showDirty();
  };

  const change = (next: Draft, again: boolean, open = session.active): void => {
    session.change(next, open);
    // What was said before is about an older draft.
    say("");
    if (!again) return showPreview();
    // A long list takes a moment, and most changes do not concern it.
    if (marks !== session.marks()) drawTree();
    drawCard();
  };

  /**
   * Take a draft in which something is missing now, and offer to undo it.
   * @param next the draft
   * @param name what was removed
   * @param open the card to show
   */
  const takeAway = (next: Draft, name: string, open = session.active): void => {
    const last = session.snapshot();
    change(next, true, open);
    say(t("customapi.removed", { name }));
    session.offerUndo(last);
    undo.hidden = false;
  };

  // ---- the picture of the display ----
  const heading = labelled(
    t("customapi.heading"),
    textField({
      label: t("customapi.heading"),
      value: session.draft.title,
      maxLength: CUSTOMAPI_NAME_MAX_LENGTH,
      focusKey: "",
      onInput: (text) => change({ ...session.draft, title: text.trim() }, false),
    }),
  );
  const unsaved = el("p", { class: "capi-fits", text: t("customapi.unsaved") });
  const showDirty = (): void => {
    unsaved.hidden = !isDirty();
  };

  // ---- the buttons ----
  const save = button(t("customapi.save"), () => void saveAll(), { class: "btn-primary" });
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

  /** Save the setup and show it. */
  const saveAll = async (): Promise<void> => {
    if (saving || mustStay()) return;
    const sent = session.draft;
    const result = session.check();
    if ("contradiction" in result) {
      const { card, path, problem } = result.contradiction;
      // Go to the value whose options contradict each other.
      if (path !== null) expanded.add(JSON.stringify(path));
      openCard(card);
      pane.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      say(t(problem.text, problem.values), true);
      return;
    }
    if ("problem" in result) {
      say(t(`customapi.${result.problem}`), true);
      return;
    }
    const text = readTyped();
    if (text === undefined) return;
    saving = true;
    lockButtons();
    say("");
    const { saved, problem } = await host.save(result.setup, text);
    if (!dialog.open) return;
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
    connection.clear();
    showErase();
    showConnection();
    drawTree();
    change(session.draft, true);
    if (problem === null) say(t("customapi.savedAndShown"));
    else say(t("customapi.savedNotShown", { reason: problem }), true);
    // The values listed until now were those of another address.
    if (isNew) await loadSample();
  };

  /** Takes the question back while one is shown. */
  let goOn: (() => void) | null = null;

  /**
   * Ask before something is lost, in place of the buttons.
   * @param question the question
   * @param yes the button that does it
   * @param action what it does
   */
  const ask = (question: string, yes: string, action: () => void): void => {
    goOn = () => {
      showButtons();
      save.focus();
    };
    const no = button(t("customapi.goOn"), goOn);
    footer.replaceChildren(
      el("p", { class: "capi-question", text: question, attrs: { role: "alert" } }),
      no,
      button(yes, action, { class: "btn-secondary capi-danger" }),
    );
    no.focus();
  };

  /** Close, or ask first when something is not saved. */
  const close = (): void => {
    if (!isDirty()) {
      dialog.close();
      return;
    }
    ask(t("customapi.askDiscard"), t("customapi.discard"), () => {
      session.discard();
      dialog.close();
    });
  };

  /** Delete the address, the login and the cards. */
  const remove = async (): Promise<void> => {
    showButtons();
    const problem = await host.remove();
    if (problem !== null) {
      say(problem, true);
      return;
    }
    session.discard();
    dialog.close();
  };

  const erase = button(t("customapi.remove"), () =>
    ask(t("customapi.askRemove"), t("customapi.remove"), () => void remove()),
  );
  const showErase = (): void => {
    erase.hidden = !host.hasConnection() && host.saved() === null;
  };

  /** Show the buttons at the bottom. */
  const showButtons = (): void => {
    goOn = null;
    showErase();
    footer.replaceChildren(erase, message, undo, button(t("common.close"), close), save);
  };

  // ---- together ----
  // Enter in the address or the login loads the sample.
  const top = el(
    "form",
    { class: "capi-source", attrs: { novalidate: "" } },
    ...connection.boxes,
    labelled(t("customapi.interval"), interval),
    load,
    connection.note,
  );
  load.type = "submit";
  top.addEventListener("submit", (event) => event.preventDefault());
  dialog.append(
    title,
    top,
    state,
    el(
      "div",
      { class: "capi-columns" },
      el(
        "section",
        { class: "capi-pane capi-pane-tree", attrs: { "aria-label": t("customapi.values") } },
        ...values.nodes,
      ),
      el("section", { class: "capi-pane", attrs: { "aria-label": t("customapi.cards") } }, tabs, pane),
      el(
        "section",
        { class: "capi-pane capi-pane-display", attrs: { "aria-label": t("customapi.onDisplay") } },
        heading,
        el("p", { class: "field-label", text: t("customapi.onDisplay") }),
        picture,
        fits,
        unsaved,
      ),
    ),
    footer,
  );
  document.body.append(dialog);
  const endPicture = host.mountPicture(picture);
  const ticker = setInterval(showPreview, TICK_MS);
  // Esc asks like the button. An open info text closes by itself first. Heard on the page, because nothing in the
  // dialog may have the focus.
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== "Escape" || dialog.querySelector(":popover-open") !== null) return;
    // Another dialog on top (the login of the server page) has the key for itself.
    if ([...document.querySelectorAll("dialog:modal")].at(-1) !== dialog) return;
    event.preventDefault();
    if (goOn === null) close();
    else goOn();
  };
  document.addEventListener("keydown", onKey);
  dialog.addEventListener("cancel", (event) => event.preventDefault());
  dialog.addEventListener("close", () => {
    clearInterval(ticker);
    document.removeEventListener("keydown", onKey);
    endPicture();
    session.close();
    dialog.remove();
    host.onClose();
  });
  say("");
  showButtons();
  showConnection();
  drawTree();
  drawCard();
  dialog.showModal();
  host.onOpen(() => dialog.close());
  if (host.hasConnection()) void loadSample();
  else connection.focus();
}
