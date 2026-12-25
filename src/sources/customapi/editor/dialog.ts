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
import { CUSTOMAPI_NAME_MAX_LENGTH } from "../model";
import type { CustomapiSetup } from "../model";
import type { Sample, SampleAnswer } from "../sample";
import { cardPane } from "./cardPane";
import { checkConnection, LOGIN_TYPES } from "./connectionForm";
import type { ConnectionField, LoginType, TypedConnection } from "./connectionForm";
import { button, dropdown, el, labelled, markInvalid, newId, redraw, signButton, textField } from "./dom";
import {
  addCard,
  addList,
  hasRoomForCard,
  moved,
  NEW_DRAFT,
  removeCard,
  samePath,
  setupOf,
  toggleField,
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
  /** Called when the dialog opens (true) and when it is closed (false): the content of the display stays meanwhile. */
  readonly onOpen: (open: boolean) => void;
}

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
  const state = el("p", { class: "capi-state", attrs: { role: "status" } });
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

  const say = (text: string, failed = false): void => {
    message.textContent = text;
    message.classList.toggle("form-status-error", failed);
  };
  const isDirty = (): boolean =>
    JSON.stringify(draft) !== savedText || connection.address.value.trim() !== "";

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
  const boxes = {
    address: labelled(t("customapi.address"), connection.address, [
      "customapi.addressInfo1",
      "customapi.addressInfo2",
    ]),
    login: labelled(t("customapi.login"), login),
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
    const type: string = hasAddress ? login.value : "none";
    login.disabled = !hasAddress;
    login.title = hasAddress || !host.hasConnection() ? "" : t("customapi.loginStored");
    boxes.user.hidden = boxes.password.hidden = type !== "basic";
    boxes.header.hidden = boxes.token.hidden = type !== "header";
    const { address } = connection;
    if (address instanceof HTMLInputElement && host.hasConnection()) {
      address.placeholder =
        sample === null ? t("customapi.addressStored") : `${sample.host} · ${t("customapi.addressStored")}`;
    }
  };

  /**
   * Read the address and the login.
   * @returns the text to store, null to use the stored one, undefined when something is wrong (it is marked)
   */
  const readTyped = (): string | null | undefined => {
    const fields = Object.keys(connection) as ConnectionField[];
    for (const name of fields) markInvalid(connection[name], false);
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
      connection[first].focus();
      say(t(checked.errors[first] as MessageKey), true);
    }
    return undefined;
  };

  /** Ask the API and list what it answers. */
  const loadSample = async (): Promise<void> => {
    const text = readTyped();
    if (text === undefined || busy) return;
    say("");
    setBusy(true);
    state.textContent = t("customapi.loading");
    const answer = await host.loadSample(text);
    if (!dialog.open) return;
    setBusy(false);
    if (typeof answer === "string") {
      state.textContent = "";
      say(answer, true);
      return;
    }
    if (!answer.ok) {
      state.textContent = "";
      say(t(`customapi.problem.${answer.problem}`, { status: answer.status }), true);
      return;
    }
    sample = answer;
    const { format, host: name, cut } = answer;
    state.textContent = [
      t("customapi.detected", { format: format.toUpperCase() }),
      name,
      ...(cut ? [t("customapi.cut")] : []),
    ].join(" · ");
    showConnection();
    drawTree();
    drawCard();
  };

  // ---- the values of the sample ----
  /** Draw the list of the values. */
  const drawTree = (): void => {
    if (sample === null) {
      redraw(tree, [el("li", { class: "capi-empty", text: t("customapi.noSample") })]);
      return;
    }
    const card = draft.cards[active];
    const used = (row: TreeRow): boolean =>
      card?.type === "list"
        ? row.type === "list" && samePath(card.path, row.path)
        : card?.fields.some(({ path }) => samePath(path, row.path)) === true;
    const rows = treeRows(sample.data, toggled, search);
    redraw(
      tree,
      rows.length === 0
        ? [el("li", { class: "capi-empty", text: t("customapi.nothingFound") })]
        : rows.map((row) => treeRow(row, used(row))),
    );
  };

  /**
   * One row of the sample.
   * @param row the row
   * @param isUsed whether it is on the open card
   * @returns the row
   */
  const treeRow = (row: TreeRow, isUsed: boolean): HTMLElement => {
    const name = row.name || t("customapi.answer");
    const node = el("li", { class: "capi-row", attrs: { title: pathText(row.path) } });
    node.style.setProperty("--depth", String(row.depth));
    node.classList.toggle("is-used", isUsed);
    const { open } = row;
    node.append(
      open === null
        ? el("span", { class: "capi-fold" })
        : signButton(
            open ? "▾" : "▸",
            t(open ? "customapi.collapse" : "customapi.expand", { name }),
            () => {
              toggled.set(row.key, !open);
              drawTree();
            },
            `fold ${row.key}`,
          ),
      el("span", { class: "capi-name", text: name }),
    );
    if (row.type !== "none")
      node.append(el("span", { class: "capi-chip", text: t(`customapi.type.${row.type}`) }));
    node.append(el("span", { class: "capi-value", text: row.text }));
    if (row.type === "list") {
      node.append(signButton("☰", t("customapi.addList", { name }), () => putList(row), `list ${row.key}`));
    }
    if (row.type !== "object") {
      node.append(
        signButton(
          isUsed && draft.cards[active]?.type === "values" ? "✓" : "+",
          t(isUsed ? "customapi.takeOff" : "customapi.addField", { name }),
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
    if (field === null) return;
    const result = toggleField(draft, active, field);
    if ("problem" in result) say(t(`customapi.${result.problem}`), true);
    else {
      say("");
      change(result.draft, true);
    }
  };

  /**
   * Put a list on a card of its own.
   * @param row the list
   */
  const putList = (row: TreeRow): void => {
    if (sample === null) return;
    const result = addList(draft, active, listOf(row.path, sample.data));
    if (result === null) {
      say(t("customapi.cardsFull"), true);
      return;
    }
    say("");
    active = result.index;
    change(result.draft, true);
  };

  // ---- the cards ----
  let showValues: ((preview: CardPreview) => void) | null = null;

  /** Draw the tabs and the open card. */
  const drawCard = (): void => {
    const drawn = cardPane({
      draft: () => draft,
      active: () => active,
      data: () => sample?.data ?? null,
      hasSample: () => sample !== null,
      change,
      expanded,
      redraw: drawCard,
    });
    showValues = drawn.show;
    redraw(pane, drawn.nodes);
    showPreview();
  };

  /**
   * Open another card.
   * @param index its place
   */
  const openCard = (index: number): void => {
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
          active = Math.min(active, next.cards.length - 1);
          change(next, true);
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
    if (open) showValues?.(open);
    const hidden = previews.reduce((sum, each) => sum + each.hidden, 0);
    const filled = previews.some(({ fields }) => fields.length > 0);
    fits.textContent = !filled
      ? ""
      : hidden === 0
        ? t("customapi.fits")
        : t("customapi.fitsNot", { count: hidden });
    fits.classList.toggle("capi-fits-not", hidden > 0);
    showDirty();
  };

  const change = (next: Draft, again: boolean): void => {
    draft = next;
    if (!again) return showPreview();
    drawTree();
    drawCard();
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

  /** Save the setup and show it. */
  const saveAll = async (): Promise<void> => {
    if (busy) return;
    const wrong = [...pane.querySelectorAll<HTMLElement>('[aria-invalid="true"]')][0];
    if (wrong) {
      wrong.focus();
      say(t("customapi.numberInvalid"), true);
      return;
    }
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
    for (const name of ["address", "user", "password", "header", "token"] as const)
      connection[name].value = "";
    login.value = "none";
    showConnection();
    change(draft, true);
    say(t("customapi.savedAndShown"));
  };

  /**
   * Ask before something is lost, in place of the buttons.
   * @param question the question
   * @param yes the button that does it
   * @param action what it does
   */
  const ask = (question: string, yes: string, action: () => void): void => {
    const no = button(t("customapi.goOn"), () => {
      showButtons();
      save.focus();
    });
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

  /** Show the buttons at the bottom. */
  const showButtons = (): void => {
    const erase = button(t("customapi.remove"), () =>
      ask(t("customapi.askRemove"), t("customapi.remove"), () => void remove()),
    );
    erase.hidden = !host.hasConnection() && host.saved() === null;
    footer.replaceChildren(erase, message, button(t("common.close"), close), save);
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
    boxes.user,
    boxes.password,
    boxes.header,
    boxes.token,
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
      el("section", { class: "capi-pane capi-pane-tree" }, find, tree),
      el("section", { class: "capi-pane capi-pane-card" }, tabs, pane),
      el(
        "section",
        { class: "capi-pane capi-pane-display" },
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
    event.preventDefault();
    close();
  };
  document.addEventListener("keydown", onKey);
  dialog.addEventListener("cancel", (event) => event.preventDefault());
  dialog.addEventListener("close", () => {
    clearInterval(ticker);
    document.removeEventListener("keydown", onKey);
    endPicture();
    if (!discarded && JSON.stringify(draft) !== savedText) kept = { draft, saved: savedText };
    dialog.remove();
    host.onOpen(false);
  });
  showButtons();
  showConnection();
  drawTree();
  drawCard();
  dialog.showModal();
  host.onOpen(true);
  if (host.hasConnection()) void loadSample();
  else connection.address.focus();
}
