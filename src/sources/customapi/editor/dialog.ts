/**
 * The dialog that sets the source up, for the window of the app and for the configuration page alike: the address and
 * the login at the top, below them the values of the sample, the cards, and the picture of the display.
 *
 * Thin DOM code: what a click makes of the draft is in draft.ts, sampleTree.ts and presentations.ts, what the cards
 * would show in preview.ts, the check of the address in connectionForm.ts (all tested). Values of the API are only
 * ever written as text. Nothing is stored before "Save & show".
 */

import type { MessageKey } from "../../../shared/i18n/messages";
import { t } from "../../../shared/i18n/translate";
import { CUSTOMAPI_ADDRESS_MAX_LENGTH, CUSTOMAPI_TOKEN_MAX_LENGTH } from "../connection";
import { CUSTOMAPI_MAX_CARDS, CUSTOMAPI_MAX_FIELDS, CUSTOMAPI_NAME_MAX_LENGTH } from "../model";
import type { CustomapiSetup } from "../model";
import type { Sample, SampleAnswer } from "../sample";
import { cardPane } from "./cardPane";
import { firstProblem } from "./checks";
import { checkConnection, LOGIN_FIELDS, LOGIN_TYPES } from "./connectionForm";
import type { ConnectionField, LoginType, TypedConnection } from "./connectionForm";
import {
  announce,
  button,
  dropdown,
  el,
  labelled,
  markInvalid,
  newId,
  redraw,
  signButton,
  textField,
} from "./dom";
import {
  addCard,
  addList,
  hasRoomForCard,
  moved,
  NEW_DRAFT,
  removeCard,
  setupOf,
  toggleField,
  usedRows,
} from "./draft";
import type { Draft } from "./draft";
import { previewOf } from "./preview";
import type { CardPreview, DisplaySize } from "./preview";
import { fieldOf, listOf, pathText, treeRows } from "./sampleTree";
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
   * @returns what went wrong, null when it is saved and shown
   */
  readonly save: (setup: CustomapiSetup, connection: string | null) => Promise<string | null>;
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

/** The fields of all kinds of login. */
const ALL_LOGIN_FIELDS = LOGIN_TYPES.flatMap((type) => LOGIN_FIELDS[type]);

/** The numbers the texts of the problems name. */
const LIMITS = { full: CUSTOMAPI_MAX_FIELDS, cardsFull: CUSTOMAPI_MAX_CARDS } as const;

/** The intervals of the dropdown, in seconds. */
const INTERVALS = [10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];

/** The current values are written again at this pace (they hold times such as "3 h ago"). */
const TICK_MS = 20_000;

/** The changes of a dialog that was closed without a decision (the browser can force that): they are not lost. */
let kept: { readonly draft: Draft; readonly saved: string } | null = null;

/**
 * An interval as the dropdown says it.
 * @param seconds the interval
 * @returns for example "30 s" or "5 min"
 */
function intervalText(seconds: number): string {
  return seconds < 60 || seconds % 60 !== 0 ? `${seconds} s` : `${seconds / 60} min`;
}

/**
 * Open the dialog.
 * @param host what the variant does
 */
export function openCustomapiEditor(host: EditorHost): void {
  if (document.querySelector(".capi-dialog") !== null) return;
  const stored = host.saved();
  let savedText = JSON.stringify(stored ?? NEW_DRAFT);
  let draft: Draft = kept?.saved === savedText ? kept.draft : (stored ?? NEW_DRAFT);
  kept = null;
  let active = 0;
  let sample: Sample | null = null;
  // The connection the sample came from (null: the stored one), and the host of the stored one once it is known.
  let sampleFrom: string | null = null;
  let storedHost: string | null = null;
  let search = "";
  let busy = false;
  let discarded = false;
  const toggled = new Map<string, boolean>();
  const expanded = new Set<string>();

  // ---- the parts ----
  const title = el("h2", { text: t("customapi.title"), attrs: { tabindex: "-1" } });
  title.id = newId();
  const dialog = el("dialog", {
    class: "capi-dialog",
    attrs: { "aria-labelledby": title.id, closedby: "none" },
  });
  const state = el("p", { class: "capi-state", attrs: { role: "status", id: newId() } });
  const tree = el("ul", { class: "capi-tree", attrs: { "aria-label": t("customapi.values") } });
  const tabs = el("div", {
    class: "capi-tabs",
    attrs: { role: "group", "aria-label": t("customapi.cards") },
  });
  const pane = el("div", { class: "capi-card" });
  const picture = el("div", { class: "capi-picture" });
  const fits = el("p", { class: "capi-fits", attrs: { role: "status" } });
  const footer = el("div", { class: "capi-footer" });
  const message = el("p", { class: "form-status", attrs: { role: "status" } });

  /** What the draft was before something was removed. */
  let before: { readonly draft: Draft; readonly active: number } | null = null;
  const undo = button(t("customapi.undo"), () => {
    if (before === null) return;
    ({ active } = before);
    change(before.draft, true);
    pane.querySelector("input")?.focus();
  });
  const say = (text: string, failed = false): void => {
    announce(message, text);
    message.classList.toggle("form-status-error", failed);
    before = null;
    undo.hidden = true;
  };
  // About the address or the sample: right below the address, where it is seen on a phone as well.
  const tell = (text: string, failed = false): void => {
    announce(state, text);
    state.classList.toggle("form-status-error", failed);
  };
  const tellSample = (): void =>
    tell(
      sample === null
        ? ""
        : [
            t("customapi.detected", { format: sample.format.toUpperCase() }),
            sample.host,
            ...(sample.cut ? [t("customapi.cut")] : []),
          ].join(" · "),
    );
  // A number of the open card that cannot be used.
  const wrongNumber = (): HTMLElement | null => pane.querySelector<HTMLElement>("[data-unusable]");
  // Such a number would be lost with another card: the open one stays, and the field gets the focus.
  const mustStay = (): boolean => {
    const wrong = wrongNumber();
    if (wrong === null) return false;
    wrong.focus();
    say(t("customapi.numberInvalid"), true);
    return true;
  };
  const isDirty = (): boolean =>
    JSON.stringify(draft) !== savedText || typed("address").trim() !== "" || wrongNumber() !== null;

  // ---- the address and the login ----
  const typed = (name: ConnectionField): string => connection[name].value;
  const connectionField = (
    label: string,
    maxLength: number,
    more: { placeholder?: string; type?: "password" } = {},
  ): HTMLInputElement =>
    textField({
      ...more,
      label,
      value: "",
      maxLength,
      focusKey: "",
      onInput: () => {
        if (state.classList.contains("form-status-error")) tellSample();
        showConnection();
        showDirty();
      },
    });
  const login = dropdown(
    t("customapi.login"),
    [{ choices: LOGIN_TYPES.map((type) => ({ value: type, text: t(`customapi.login.${type}`) })) }],
    "none",
    () => showConnection(),
    "",
  );
  const connection: Readonly<Record<ConnectionField, HTMLInputElement | HTMLSelectElement>> = {
    address: connectionField(t("customapi.address"), CUSTOMAPI_ADDRESS_MAX_LENGTH, {
      placeholder: "http://192.168.1.10/api/status",
    }),
    login,
    user: connectionField(t("common.userName"), 128),
    password: connectionField(t("common.password"), 256, { type: "password" }),
    header: connectionField(t("customapi.header"), 64, { placeholder: "X-API-Key" }),
    token: connectionField(t("customapi.token"), CUSTOMAPI_TOKEN_MAX_LENGTH, { type: "password" }),
  };
  const boxes: Readonly<Record<ConnectionField, HTMLElement>> = {
    address: labelled(t("customapi.address"), connection.address, [
      "customapi.addressInfo1",
      "customapi.addressInfo2",
    ]),
    login: labelled(t("customapi.login"), login, ["customapi.loginStored"]),
    user: labelled(t("common.userName"), connection.user),
    password: labelled(t("common.password"), connection.password),
    header: labelled(t("customapi.header"), connection.header, ["customapi.headerInfo"]),
    token: labelled(t("customapi.token"), connection.token),
  };
  boxes.address.classList.add("capi-address");
  const intervals = INTERVALS.includes(draft.intervalS)
    ? INTERVALS
    : [...INTERVALS, draft.intervalS].toSorted((a, b) => a - b);
  const interval = dropdown(
    t("customapi.interval"),
    [{ choices: intervals.map((each) => ({ value: String(each), text: intervalText(each) })) }],
    String(draft.intervalS),
    (value) => change({ ...draft, intervalS: Number(value) }, false),
    "",
  );
  const load = button(t("customapi.loadSample"), () => void loadSample());

  /** Show the fields of the login; one belongs to an address, so it needs a typed one. */
  const showConnection = (): void => {
    const hasAddress = typed("address").trim() !== "";
    const isStored = host.hasConnection();
    login.disabled = !hasAddress;
    // The first entry is "None", but a stored login is not none.
    const [none] = login.options;
    if (none) none.textContent = t(`customapi.login.${isStored && !hasAddress ? "unchanged" : "none"}`);
    const shown = hasAddress ? LOGIN_FIELDS[login.value as LoginType] : [];
    for (const name of ALL_LOGIN_FIELDS) boxes[name].hidden = !shown.includes(name);
    const { address } = connection;
    if (address instanceof HTMLInputElement && isStored) {
      const known = storedHost === null ? "" : `${storedHost} · `;
      address.placeholder = known + t("customapi.addressStored");
    }
  };

  /**
   * Read the address and the login.
   * @returns the text to store, null to use the stored one, undefined when something is wrong (it is marked)
   */
  const readTyped = (): string | null | undefined => {
    const fields = Object.keys(connection) as ConnectionField[];
    for (const name of fields) {
      markInvalid(connection[name], false);
      connection[name].removeAttribute("aria-describedby");
    }
    if (typed("address").trim() === "" && host.hasConnection()) return null;
    const values: TypedConnection = {
      address: typed("address"),
      login: login.value as LoginType,
      user: typed("user"),
      password: typed("password"),
      header: typed("header"),
      token: typed("token"),
    };
    const checked = checkConnection(values, host.allowLoopback);
    if (checked.ok) return checked.text;
    const wrong = fields.filter((name) => checked.errors[name] !== undefined);
    for (const name of wrong) markInvalid(connection[name], true);
    const [first] = wrong;
    if (first !== undefined) {
      tell(t(checked.errors[first] as MessageKey), true);
      connection[first].setAttribute("aria-describedby", state.id);
      connection[first].focus();
    }
    return undefined;
  };

  /** Ask the API and list what it answers. */
  const loadSample = async (): Promise<void> => {
    const text = readTyped();
    if (text === undefined || busy) return;
    setBusy(true);
    tell(t("customapi.loading"));
    const answer = await host.loadSample(text);
    if (!dialog.open) return;
    setBusy(false);
    if (typeof answer === "string" || !answer.ok) {
      const problem =
        typeof answer === "string"
          ? answer
          : t(`customapi.problem.${answer.problem}`, { status: answer.status });
      tell(problem, true);
      return;
    }
    sample = answer;
    sampleFrom = text;
    if (text === null) storedHost = answer.host;
    tellSample();
    showConnection();
    drawTree();
    drawCard();
  };

  // ---- the values of the sample ----
  // What the list shows of the open card: its type and the rows that are on it.
  const marksOf = (): string => {
    const card = draft.cards[active];
    return JSON.stringify([card?.type, ...usedRows(card, sample?.data ?? null)]);
  };
  let marks = "";

  /** Draw the list of the values. */
  const drawTree = (): void => {
    marks = marksOf();
    if (sample === null) {
      const text = t(host.hasConnection() ? "customapi.noSampleStored" : "customapi.noSample");
      redraw(tree, [el("li", { class: "capi-empty", text })]);
      return;
    }
    const used = usedRows(draft.cards[active], sample.data);
    const rows = treeRows(sample.data, toggled, search);
    redraw(
      tree,
      rows.length === 0
        ? [el("li", { class: "capi-empty", text: t("customapi.nothingFound") })]
        : rows.map((row) => treeRow(row, used.has(row.key))),
    );
  };

  /**
   * One row of the sample.
   * @param row the row
   * @param isUsed whether it is on the open card
   * @returns the row
   */
  const treeRow = (row: TreeRow, isUsed: boolean): HTMLElement => {
    // The buttons name the whole path: many rows have the same name.
    const name = pathText(row.path) || t("customapi.answer");
    const node = el("li", { class: "capi-row", attrs: { title: name } });
    node.style.setProperty("--depth", String(row.depth));
    node.classList.toggle("is-used", isUsed);
    const { open } = row;
    node.append(
      open === null
        ? el("span", { class: "capi-fold" })
        : signButton(
            open ? "▾" : "▸",
            t("customapi.expand", { name }),
            () => {
              toggled.set(row.key, !open);
              drawTree();
            },
            `fold ${row.key}`,
            open,
          ),
      el("span", { class: "capi-name", text: row.name || name }),
    );
    if (row.type !== "none")
      node.append(el("span", { class: "capi-chip", text: t(`customapi.type.${row.type}`) }));
    node.append(el("span", { class: "capi-value", text: row.text }));
    if (row.type === "list") {
      node.append(signButton("☰", t("customapi.addList", { name }), () => putList(row), `list ${row.key}`));
    }
    if (row.type !== "object") {
      const isField = isUsed && draft.cards[active]?.type === "values";
      const add = row.type === "list" ? "customapi.addCount" : "customapi.addField";
      node.append(
        signButton(
          isField ? "✓" : "+",
          t(isField ? "customapi.takeOff" : add, { name }),
          () => toggle(row),
          `add ${row.key}`,
        ),
      );
    }
    return node;
  };

  /**
   * Put a value on the open card or take it off.
   * @param row the value
   */
  const toggle = (row: TreeRow): void => {
    const field = fieldOf(row);
    if (field === null || sample === null) return;
    const wasUsed = usedRows(draft.cards[active], sample.data).has(row.key);
    const result = toggleField(draft, active, field, sample.data);
    if ("problem" in result) say(t(`customapi.${result.problem}`, { max: LIMITS.full }), true);
    else if (wasUsed) takeAway(result.draft, field.label);
    else change(result.draft, true);
  };

  /**
   * Put a list on a card of its own.
   * @param row the list
   */
  const putList = (row: TreeRow): void => {
    if (sample === null || mustStay()) return;
    const result = addList(draft, active, listOf(row.path, sample.data));
    if (result === null) {
      say(t("customapi.cardsFull", { max: LIMITS.cardsFull }), true);
      return;
    }
    active = result.index;
    change(result.draft, true);
  };

  // ---- the cards ----
  let openPane: ReturnType<typeof cardPane> | null = null;

  /** Draw the tabs and the open card. */
  const drawCard = (): void => {
    openPane = cardPane({
      draft: () => draft,
      active: () => active,
      data: () => sample?.data ?? null,
      hasSample: () => sample !== null,
      change,
      remove: takeAway,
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
    active = index;
    drawTree();
    drawCard();
  };

  /**
   * Draw the tabs.
   * @param previews what the cards would show
   */
  const drawTabs = (previews: readonly CardPreview[]): void => {
    const move = (step: number): void => {
      const cards = moved(draft.cards, active, active + step);
      if (cards === draft.cards) return;
      active += step;
      change({ ...draft, cards }, true);
    };
    const nodes: HTMLElement[] = draft.cards.map((card, index) => {
      const name = card.title || t("customapi.cardNumber", { number: index + 1 });
      const hidden = previews[index]?.hidden ?? 0;
      const tab = button(name, () => openCard(index), {
        class: "capi-tab",
        text: hidden > 0 ? `${name} +${hidden}` : name,
        attrs: { "aria-pressed": String(index === active), "data-focus": `tab ${index}` },
      });
      if (hidden > 0) tab.title = t("customapi.tabHidden", { count: hidden });
      return tab;
    });
    if (hasRoomForCard(draft)) {
      nodes.push(
        button(
          `+ ${t("customapi.card")}`,
          () => {
            if (mustStay()) return;
            active = draft.cards.length;
            change(addCard(draft), true);
          },
          { class: "capi-tab capi-tab-new", attrs: { "data-focus": "tab new" } },
        ),
      );
    }
    const tools = el("span", { class: "capi-tools" });
    if (draft.cards.length > 1) {
      tools.append(
        signButton("◂", t("customapi.cardLeft"), () => move(-1), "card left"),
        signButton("▸", t("customapi.cardRight"), () => move(1), "card right"),
      );
    }
    tools.append(
      signButton(
        "×",
        t("customapi.removeCard"),
        () => {
          const next = removeCard(draft, active);
          const name = draft.cards[active]?.title || t("customapi.cardNumber", { number: active + 1 });
          takeAway(next, name, Math.min(active, next.cards.length - 1));
        },
        "card remove",
      ),
    );
    redraw(tabs, [...nodes, tools]);
  };

  /** Write the current values and whether everything fits. */
  const showPreview = (): void => {
    const previews = sample === null ? [] : previewOf(draft, sample.data, host.displaySize(), Date.now());
    drawTabs(previews);
    const open = previews[active];
    if (open) openPane?.show(open);
    openPane?.check();
    const hidden = previews.reduce((sum, each) => sum + each.hidden, 0);
    const filled = previews.some(({ fields }) => fields.length > 0);
    const text = hidden === 0 ? t("customapi.fits") : t("customapi.fitsNot", { count: hidden });
    announce(fits, filled ? text : "");
    fits.classList.toggle("capi-fits-not", hidden > 0);
    showDirty();
  };

  const change = (next: Draft, again: boolean): void => {
    draft = next;
    // What was said before is about an older draft.
    say("");
    if (!again) return showPreview();
    // A long list takes a moment, and most changes do not concern it.
    if (marks !== marksOf()) drawTree();
    drawCard();
  };

  /**
   * Take a draft in which something is missing now, and offer to undo it.
   * @param next the draft
   * @param name what was removed
   * @param open the card to show
   */
  const takeAway = (next: Draft, name: string, open = active): void => {
    const last = { draft, active };
    active = open;
    change(next, true);
    say(t("customapi.removed", { name }));
    before = last;
    undo.hidden = false;
  };

  // ---- the picture of the display ----
  const heading = labelled(
    t("customapi.heading"),
    textField({
      label: t("customapi.heading"),
      value: draft.title,
      maxLength: CUSTOMAPI_NAME_MAX_LENGTH,
      focusKey: "",
      onInput: (text) => change({ ...draft, title: text.trim() }, false),
    }),
  );
  const unsaved = el("p", { class: "capi-fits", text: t("customapi.unsaved") });
  const showDirty = (): void => {
    unsaved.hidden = !isDirty();
  };

  // ---- the buttons ----
  const save = button(t("customapi.save"), () => void saveAll(), { class: "btn-primary" });
  let pressed: Element | null = null;
  const setBusy = (now: boolean): void => {
    busy = now;
    // A button that is disabled loses the focus: it gets it back, unless the user went on elsewhere.
    if (now) pressed = document.activeElement;
    load.disabled = save.disabled = now;
    if (!now && document.activeElement === document.body && pressed instanceof HTMLElement) pressed.focus();
  };

  /**
   * Go to the first value whose options contradict each other.
   * @returns false when there is none
   */
  const showContradiction = (): boolean => {
    const found = firstProblem(draft);
    if (found === null) return false;
    if (found.path !== null) expanded.add(JSON.stringify(found.path));
    openCard(found.card);
    pane.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    say(t(found.problem.text, found.problem.values), true);
    return true;
  };

  /** Save the setup and show it. */
  const saveAll = async (): Promise<void> => {
    if (busy || mustStay() || showContradiction()) return;
    const sent = draft;
    const result = setupOf(sent);
    if ("problem" in result) {
      say(t(`customapi.${result.problem}`), true);
      return;
    }
    const text = readTyped();
    if (text === undefined) return;
    setBusy(true);
    say("");
    const problem = await host.save(result.setup, text);
    if (!dialog.open) return;
    setBusy(false);
    if (problem !== null) {
      say(problem, true);
      return;
    }
    savedText = JSON.stringify(result.setup);
    // What was changed while it was saved stays, as an unsaved change.
    if (draft === sent) {
      draft = result.setup;
      active = Math.min(active, draft.cards.length - 1);
    }
    connection.address.value = "";
    for (const name of ALL_LOGIN_FIELDS) connection[name].value = "";
    login.value = "none";
    const isNew = text !== null && text !== sampleFrom;
    if (text !== null) storedHost = isNew ? null : (sample?.host ?? null);
    if (isNew) sample = null;
    showErase();
    showConnection();
    drawTree();
    change(draft, true);
    say(t("customapi.savedAndShown"));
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
      discarded = true;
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
    discarded = true;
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
  const find = textField({
    label: t("customapi.search"),
    value: "",
    maxLength: 100,
    placeholder: t("customapi.search"),
    focusKey: "",
    onInput: (text) => {
      search = text;
      drawTree();
    },
  });
  // Enter in the address or the login loads the sample.
  const top = el(
    "form",
    { class: "capi-source", attrs: { novalidate: "" } },
    boxes.address,
    boxes.login,
    ...ALL_LOGIN_FIELDS.map((name) => boxes[name]),
    labelled(t("customapi.interval"), interval),
    load,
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
        find,
        tree,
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
    if (!discarded && JSON.stringify(draft) !== savedText) kept = { draft, saved: savedText };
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
  else connection.address.focus();
}
