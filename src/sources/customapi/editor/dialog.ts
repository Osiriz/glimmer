/**
 * The dialog that sets the source up, for the window of the app and for the configuration page alike: the address and
 * the login at the top, below them the values of the sample, the cards, and the picture of the display.
 *
 * Thin DOM code: what the dialog remembers and decides is in dialogLogic.ts, which builds on draft.ts, sampleTree.ts,
 * listSetup.ts, preview.ts and connectionForm.ts (all tested). Its parts are in connectionFields.ts, sampleList.ts,
 * cardTabs.ts, editorFooter.ts and cardPane.ts, which draws its rows with valueRow.ts and listPane.ts; what it asks the
 * host for is in editorRequests.ts. Values of the API are only ever written as text. Nothing is stored before "Save and show".
 */

import { formatInterval } from "../../../shared/content/refreshRate";
import { t } from "../../../shared/i18n/translate";
import { CUSTOMAPI_MAX_FIELDS, CUSTOMAPI_NAME_MAX_LENGTH } from "../constants";
import type { CustomapiSetup, EntriesDisplay } from "../model";
import type { DataValue } from "../answer";
import type { SourceFile } from "../sourceFile";
import { wholeEntries } from "../sample";
import { aiText } from "./aiText";
import { cardPane } from "./cardPane";
import { drawCardTabs } from "./cardTabs";
import { connectionFields } from "./connectionFields";
import { EditorSession, fitOf, hidesInSample, intervalChoices } from "./dialogLogic";
import type { SaveCheck } from "./dialogLogic";
import { announce, el, iconButton, labelled, labelledDropdown, newId, redraw, textField } from "./dom";
import type { Draft } from "./draft";
import { editorFooter } from "./editorFooter";
import { editorRequests } from "./editorRequests";
import { fileCard } from "./fileCard";
import type { RequestHost } from "./editorRequests";
import { columnsControl } from "./layoutControls";
import type { FormatMemory } from "./presentations";
import { previewOf } from "./preview";
import type { CardPreview, DisplaySize } from "./preview";
import { sampleList } from "./sampleList";
import type { TreeRow } from "./sampleTree";

/** What the two variants do differently. */
export interface EditorHost extends RequestHost {
  /**
   * @returns what the dialog is about: changes that were closed unsaved are there again for the same one. It changes
   * when a new one is saved.
   */
  readonly draftKey: () => string;
  /** Whether the machine Glimmer runs on may be asked. */
  readonly allowLoopback: boolean;
  /** @returns the saved setup, null when there is none */
  readonly saved: () => CustomapiSetup | null;
  /** @returns whether an address is stored */
  readonly hasConnection: () => boolean;
  /** @returns the version of Glimmer */
  readonly version: () => Promise<string>;
  /** @returns what went wrong, null when the card, its address and its login are deleted */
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

/** The current values are written again at this pace (they hold times such as "3 h ago"). */
const TICK_MS = 20_000;

/**
 * Open the dialog.
 * @param host what the variant does
 */
export function openCustomapiEditor(host: EditorHost): void {
  if (document.querySelector(".capi-dialog") !== null) return;
  const session = new EditorSession(host.draftKey(), host.saved());
  const expanded = new Set<string>();
  // By the places of the cards: forgotten when these change.
  const formats: FormatMemory = { plain: new Map(), limits: new Map() };
  const forgetFormats = (): void => {
    formats.plain.clear();
    formats.limits.clear();
  };
  // When other sections take the places of these: nothing typed in them may move over to the next drawing.
  const forgetRows = (): void => pane.replaceChildren();

  // ---- the parts ----
  const title = el("h2", {
    text: t(host.saved() === null ? "customapi.title" : "customapi.titleEdit"),
    attrs: { tabindex: "-1" },
  });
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

  const footer = editorFooter({
    undo: () => {
      const { sample } = session;
      const before = session.undo();
      if (before === null) return;
      forgetFormats();
      forgetRows();
      if (session.sample !== sample) tellSample();
      // What a file brought goes with it, unless the user went on with it.
      if (filled !== null && connection.stamp() === filled) connection.clear();
      if (filled !== null) files.close();
      filled = null;
      showConnection();
      drawTree();
      change(before, true);
      drawTop();
      pane.querySelector("input")?.focus();
    },
    close: () => close(),
    save: () => void requests.saveAll(),
    remove: () => void remove(),
    canRemove: () => host.hasConnection() || host.saved() !== null,
    said: () => session.forgetUndo(),
  });
  const { say } = footer;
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
    files.close();
    wrong.focus();
    say(t("customapi.numberInvalid"), true);
    return true;
  };
  const isDirty = (): boolean => session.isDirty(connection.address(), wrongNumber() !== null);

  /** The address and the login right after a file was loaded, null without one to undo. */
  let filled: string | null = null;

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
  const intervalControl = (): HTMLElement => {
    const intervals = intervalChoices(session.draft.intervalS);
    return labelledDropdown(
      t("customapi.interval"),
      [{ choices: intervals.map((each) => ({ value: String(each), text: formatInterval(each * 1000) })) }],
      String(session.draft.intervalS),
      (value) => change({ ...session.draft, intervalS: Number(value) }, false),
      "",
    );
  };
  const boardControl = (): ReturnType<typeof columnsControl> =>
    columnsControl(session.draft.columns, (next) => change({ ...session.draft, columns: next }, false));
  let interval = intervalControl();
  let columns = boardControl();
  /** Write what stands outside of the cards anew: a file brings all of it. */
  const drawTop = (): void => {
    nameField.value = session.draft.title;
    const others = { interval: intervalControl(), columns: boardControl() };
    interval.replaceWith(others.interval);
    columns.node.replaceWith(others.columns.node);
    columns.note.replaceWith(others.columns.note);
    ({ interval, columns } = others);
    showPreview();
  };
  const load = iconButton("refresh", t("customapi.loadSample"), () => void requests.loadSample());
  const forAi = iconButton("sparkles", t("customapi.aiOpen"), () => files.showAi());

  const showConnection = (): void => connection.show(host.hasConnection(), session.storedHost);
  const readTyped = (): string | null | undefined =>
    connection.read(host.hasConnection(), host.allowLoopback);

  // ---- the values of the sample ----
  let marks = "";
  const values = sampleList(
    () => ({
      sample: session.sample,
      isStored: host.hasConnection(),
      used: session.usedRows(),
    }),
    {
      toggle: (row) => toggle(row),
    },
  );

  /** Draw the list of the values. Only with values there is something to copy for an AI. */
  const drawTree = (): void => {
    marks = session.marks();
    values.draw();
    forAi.disabled = session.sample === null;
  };

  /**
   * Put a value on the open card or take it off.
   * @param row the value
   */
  const toggle = (row: TreeRow): void => {
    const result = session.toggled(row);
    if (result === null) return;
    if ("problem" in result) say(t(`customapi.${result.problem}`, { max: CUSTOMAPI_MAX_FIELDS }), true);
    else if ("removed" in result) takeAway(result.removed, result.name);
    else {
      if (result.open !== null) expanded.add(result.open);
      change(result.added, true);
    }
  };

  // ---- the cards ----
  let openPane: ReturnType<typeof cardPane> | null = null;

  const wholeOf = (value: DataValue | undefined, form: EntriesDisplay["form"]): number | null =>
    session.sample === null ? null : wholeEntries(session.sample, value, form);

  /** Draw the tabs and the open card. */
  const drawCard = (): void => {
    openPane = cardPane({
      draft: () => session.draft,
      active: () => session.active,
      data: () => session.sample?.data ?? null,
      hasSample: () => session.sample !== null,
      format: () => session.sample?.format ?? "json",
      wholeOf,
      change,
      remove: takeAway,
      duplicated: (next, place) => {
        takeWithUndo(next, t("customapi.duplicated"));
        // The copy looks the same and can be out of sight.
        pane.querySelector(".capi-fields")?.children[place]?.scrollIntoView({ block: "nearest" });
      },
      mustStay,
      patterns: session.patterns,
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
          if (next === null) return;
          forgetFormats();
          change(next.draft, true, next.active);
        },
        remove: (name) => {
          const next = session.removedCard();
          forgetFormats();
          forgetRows();
          takeAway(next.draft, name, next.active);
        },
      },
    );
  };

  /** Write the current values and whether everything fits. */
  const showPreview = (): void => {
    const { sample, draft } = session;
    const previews =
      sample === null
        ? []
        : previewOf(draft, sample.data, host.displaySize(), Date.now(), session.patterns.match);
    drawTabs(previews);
    const open = previews[session.active];
    if (open) openPane?.show(open);
    openPane?.check();
    // A single section has nothing to stand beside.
    columns.node.hidden = draft.cards.length < 2;
    columns.show(previews.some(({ refused }) => refused.columns));
    const { hidden, filled: hasValues } = fitOf(previews);
    const tooMany = hidesInSample(previews, draft, sample) ? "customapi.fitsNotSample" : "customapi.fitsNot";
    const text = hidden === 0 ? t("customapi.fits") : t(tooMany, { count: hidden });
    announce(fits, hasValues ? text : "");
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
   * Take a draft, say what is different, and offer to undo it.
   * @param next the draft
   * @param text what is said
   * @param open the card to show
   */
  const takeWithUndo = (next: Draft, text: string, open = session.active): void => {
    const last = session.snapshot();
    change(next, true, open);
    say(text);
    session.offerUndo(last);
    footer.offerUndo();
  };
  const takeAway = (next: Draft, name: string, open?: number): void =>
    takeWithUndo(next, t("customapi.removed", { name }), open);

  // ---- the name and the picture of the display ----
  const nameField = textField({
    label: t("customapi.name"),
    value: session.draft.title,
    maxLength: CUSTOMAPI_NAME_MAX_LENGTH,
    focusKey: "",
    onInput: (text) => change({ ...session.draft, title: text.trim() }, false),
  });
  // Enter in the name is not meant to load a sample.
  nameField.addEventListener("keydown", (event) => {
    if (event.key === "Enter") event.preventDefault();
  });
  const unsaved = el("p", { class: "capi-fits", text: t("customapi.unsaved") });
  const showDirty = (): void => {
    unsaved.hidden = !isDirty();
  };

  // ---- the files ----
  const showContradiction = ({
    card,
    open,
    problem,
  }: Extract<SaveCheck, { contradiction: unknown }>["contradiction"]): void => {
    files.close();
    for (const key of open) expanded.add(key);
    openCard(card);
    pane.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    say(t(problem.text, problem.values), true);
  };
  /**
   * Take what a file brings. Nothing is asked or saved, and an address with its login stays.
   * @param file the file
   */
  const takeFile = (file: SourceFile): void => {
    const { draft, before } = session.takeFile(file.setup, host.otherNames());
    requests.release();
    const keepsAddress = host.hasConnection() || connection.address().trim() !== "";
    if (!keepsAddress) connection.fill(file.address, file.login);
    filled = connection.stamp();
    forgetFormats();
    forgetRows();
    expanded.clear();
    tellSample();
    showConnection();
    drawTree();
    change(draft, true, 0);
    drawTop();
    say(t(keepsAddress ? "customapi.fileLoadedKept" : "customapi.fileLoaded"));
    session.offerUndo(before);
    footer.offerUndo();
  };
  const files = fileCard({
    version: host.version,
    note: () => session.draft.note ?? "",
    changeNote: (text) => {
      const note = text.trim();
      change({ ...session.draft, note: note === "" ? undefined : note }, false);
    },
    login: () => connection.kind() ?? session.storedLogin,
    checked: () => requests.checked(),
    aiText: () => (session.sample === null ? "" : aiText(session.sample, host.displaySize())),
    take: takeFile,
    fail: (text) => say(text, true),
  });

  // ---- the requests and the buttons ----
  const requests = editorRequests({
    host,
    session,
    buttons: { load, save: footer.save, remove: footer.erase },
    typedStamp: () => connection.stamp(),
    isOpen: () => dialog.open,
    readTyped,
    mustStay: () => mustStay(),
    say,
    tell,
    tellSample,
    focusName: () => nameField.focus(),
    showContradiction,
    loaded: () => {
      connection.trust();
      showConnection();
      drawTree();
      drawCard();
    },
    saved: (dropped, typedSince) => {
      // The cards after a dropped one got other places.
      if (dropped) {
        forgetFormats();
        forgetRows();
      }
      // Saved with the hint in sight: the limits are meant as they are.
      formats.limits.clear();
      // What was typed for the next save stays.
      if (!typedSince) connection.clear();
      footer.showErase();
      showConnection();
      drawTree();
      change(session.draft, true);
    },
  });

  /** Close, or ask first when something is not saved. */
  const close = (): void => {
    // While everything is being saved there is nothing to give up; the save goes on.
    if (!isDirty() || (wrongNumber() === null && requests.isAllSent())) {
      dialog.close();
      return;
    }
    footer.ask(t("customapi.askDiscard"), t("customapi.discard"), () => {
      session.discard();
      dialog.close();
    });
  };

  /** Delete the card. */
  const remove = async (): Promise<void> => {
    footer.showButtons();
    const problem = await host.remove();
    if (problem !== null) {
      say(problem, true);
      return;
    }
    session.discard();
    dialog.close();
  };

  // ---- together ----
  // Enter in the address or the login loads the sample.
  const top = el(
    "form",
    { class: "capi-source", attrs: { novalidate: "" } },
    labelled(t("customapi.name"), nameField),
    ...connection.boxes,
    interval,
    connection.offer,
    connection.origin,
    connection.note,
    el("div", { class: "capi-load" }, el("div", { class: "capi-buttons" }, load, forAi), files.buttons),
  );
  load.type = "submit";
  top.addEventListener("submit", (event) => event.preventDefault());
  // Such a number does not change the draft, so nothing else writes the hint about it.
  pane.addEventListener("input", (event) => {
    if (event.target instanceof HTMLElement && event.target.hasAttribute("data-unusable")) openPane?.check();
  });
  dialog.append(
    title,
    top,
    state,
    files.card,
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
        el("p", { class: "field-label", text: t("customapi.onDisplay") }),
        picture,
        fits,
        unsaved,
        columns.node,
        columns.note,
      ),
    ),
    footer.node,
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
    if (!footer.takeBack()) close();
  };
  document.addEventListener("keydown", onKey);
  dialog.addEventListener("cancel", (event) => event.preventDefault());
  dialog.addEventListener("close", () => {
    clearInterval(ticker);
    document.removeEventListener("keydown", onKey);
    endPicture();
    session.close(host.draftKey());
    dialog.remove();
    host.onClose();
  });
  say("");
  footer.showButtons();
  showConnection();
  drawTree();
  drawCard();
  dialog.showModal();
  host.onOpen(() => dialog.close());
  if (host.hasConnection()) void requests.loadSample();
  else nameField.focus();
}
