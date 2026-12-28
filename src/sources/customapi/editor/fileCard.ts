/**
 * The files of the editor: the buttons that load and save one, and the card below them. It holds what goes into a file, the
 * note of one that was loaded, or the text for an AI. Every text of a file is only ever written as text.
 */

import { t } from "../../../shared/i18n/translate";
import { saveTextFile } from "../../../sourcekit/form/saveFile";
import { CUSTOMAPI_ADDRESS_MAX_LENGTH } from "../connection";
import type { LoginKind } from "../connection";
import { CUSTOMAPI_NOTE_MAX_LENGTH } from "../constants";
import { divideAddress, fileAddress } from "../fileAddress";
import type { DividedAddress, FileAddress } from "../fileAddress";
import type { CustomapiSetup } from "../model";
import { readSourceFile, SOURCE_FILE_MAX_BYTES, sourceFileName, sourceFileText } from "../sourceFile";
import type { SourceFile } from "../sourceFile";
import { announce, button, el, labelled, markInvalid, newId, textField } from "./dom";
import { leftOutTexts, tellsPrivate } from "./fileTexts";

/** What the card works with. */
export interface FileCardDeps {
  /** @returns the version of Glimmer */
  readonly version: () => Promise<string>;
  /** @returns the note of the draft */
  readonly note: () => string;
  readonly changeNote: (note: string) => void;
  /** @returns the kind of the typed or the stored login, null while it is not known */
  readonly login: () => LoginKind | null;
  /** @returns what may be saved; null when something is wrong, which was said then */
  readonly checked: () => CustomapiSetup | null;
  /** @returns the text for an AI */
  readonly aiText: () => string;
  /** Take a file; it is not saved yet. */
  readonly take: (file: SourceFile) => void;
  /** Say that something went wrong. */
  readonly fail: (text: string) => void;
}

/** The buttons and the card. */
export interface FileCard {
  /** The buttons that load and save a file. */
  readonly buttons: HTMLElement;
  readonly card: HTMLElement;
  /** Show the text for an AI. */
  readonly showAi: () => void;
  readonly close: () => void;
}

/** The icons: an open folder and a disk. Arrows would be read as an upload and a download, which is wrong in the app. */
const FOLDER = [
  "M6 14l1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6A2 2 0 0 1 18.45 20H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2",
];
const DISK = ["M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z", "M17 21v-8H7v8", "M7 3v5h8"];

/**
 * A button with an icon.
 * @param paths the lines of the icon, in a box of 24 by 24
 * @param label what it does, for the tooltip and the screen reader
 * @param onClick what a click does
 * @returns the button
 */
function iconButton(paths: readonly string[], label: string, onClick: () => void): HTMLButtonElement {
  const space = "http://www.w3.org/2000/svg";
  const icon = document.createElementNS(space, "svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  for (const line of paths) {
    const path = document.createElementNS(space, "path");
    path.setAttribute("d", line);
    icon.append(path);
  }
  const node = button("", onClick, {
    class: "btn-secondary capi-icon",
    attrs: { "aria-label": label, title: label },
  });
  node.append(icon);
  return node;
}

/**
 * Build the buttons and the card.
 * @param deps what they work with
 * @returns both
 */
export function fileCard(deps: FileCardDeps): FileCard {
  const card = el("section", { class: "capi-file" });
  card.hidden = true;
  let isSaving = false;
  const close = (): void => {
    card.hidden = true;
    card.classList.remove("is-large");
    isSaving = false;
    // A typed address does not stay on the page.
    card.replaceChildren();
  };
  const show = (title: string, isLarge: boolean, ...nodes: (Node | null)[]): void => {
    // The values and the sections have no room beside a large one.
    card.classList.toggle("is-large", isLarge);
    card.setAttribute("aria-label", title);
    card.replaceChildren(
      el("p", { class: "field-label", text: title }),
      ...nodes.filter((node) => node !== null),
    );
    card.hidden = false;
    isSaving = false;
    card.scrollTop = 0;
  };
  const leave = (): HTMLButtonElement =>
    button(t("common.close"), () => {
      close();
      save.focus();
    });

  /** Show what goes into a file. */
  const showSave = (): void => {
    let divided: DividedAddress | null = null;
    let hidden = new Set<number>();
    const count = el("span", { class: "capi-about" });
    const warning = el("p", { class: "capi-hint", attrs: { "aria-live": "polite" } });
    const note = el("textarea", {
      attrs: {
        maxlength: String(CUSTOMAPI_NOTE_MAX_LENGTH),
        rows: "3",
        "aria-label": t("customapi.fileNote"),
      },
    });
    note.value = deps.note();
    const showNote = (): void => {
      count.textContent = t("customapi.fileNoteCount", {
        count: note.value.length,
        max: CUSTOMAPI_NOTE_MAX_LENGTH,
      });
      const isPrivate = tellsPrivate(note.value);
      announce(warning, isPrivate ? t("customapi.fileNotePrivate") : "");
      warning.hidden = !isPrivate;
    };
    note.addEventListener("input", () => {
      deps.changeNote(note.value);
      showNote();
    });

    const parts = el("div", { class: "capi-parts", attrs: { role: "group" } });
    const partsLabel = el("p", {
      class: "field-label",
      text: t("customapi.fileHide"),
      attrs: { id: newId() },
    });
    parts.setAttribute("aria-labelledby", partsLabel.id);
    const result = el("code", { class: "capi-result", attrs: { "aria-live": "polite" } });
    const resultLabel = el("p", { class: "field-label", text: t("customapi.fileResult") });
    const addressBox = el("div", { class: "capi-file-part" }, partsLabel, parts, resultLabel, result);
    const written = (): FileAddress | null => (divided === null ? null : fileAddress(divided, hidden));
    const showAddress = (): void => {
      addressBox.hidden = divided === null;
      announce(result, written()?.address ?? "");
    };
    const partBox = ({ name, text }: DividedAddress["parts"][number], at: number): HTMLElement => {
      const box = el("input", { attrs: { type: "checkbox" } });
      box.checked = hidden.has(at);
      box.addEventListener("change", () => {
        if (box.checked) hidden.add(at);
        else hidden.delete(at);
        showAddress();
      });
      const isNamed = name !== "host" && name !== "part" && name !== "value";
      return el("label", {}, box, el("span", { text: isNamed ? `${name}=${text}` : text }));
    };
    const address = textField({
      label: t("customapi.fileAddress"),
      value: "",
      maxLength: CUSTOMAPI_ADDRESS_MAX_LENGTH,
      focusKey: "",
      onInput: (text) => {
        divided = text.trim() === "" ? null : divideAddress(text, deps.login()?.type === "address");
        hidden = new Set(divided?.parts.flatMap(({ isPrivate }, at) => (isPrivate ? [at] : [])));
        parts.replaceChildren(...(divided?.parts.map(partBox) ?? []));
        showAddress();
      },
    });

    const kind = deps.login();
    const login =
      kind === null
        ? ""
        : t(`customapi.login.${kind.type}`) + (kind.type === "header" ? `, ${kind.name}` : "");
    const write = async (): Promise<void> => {
      if (address.value.trim() !== "" && divided === null) {
        markInvalid(address, true);
        address.focus();
        deps.fail(t("customapi.addressInvalid"));
        return;
      }
      const setup = deps.checked();
      if (setup === null) return;
      const content = { setup, address: written(), login: deps.login() };
      const version = await deps.version();
      const text = sourceFileText({ ...content, version });
      saveTextFile(sourceFileName(setup.title, version), text, "application/json");
      close();
      save.focus();
    };
    show(
      t("customapi.fileSaveTitle"),
      true,
      el("p", { class: "capi-about", text: t("customapi.fileReadable") }),
      el("div", { class: "capi-file-part" }, labelled(t("customapi.fileNote"), note), count, warning),
      labelled(t("customapi.fileAddress"), address, ["customapi.fileAddressInfo"]),
      addressBox,
      login === "" ? null : el("p", { class: "capi-about", text: t("customapi.fileLogin", { login }) }),
      el("p", { class: "capi-about", text: t("customapi.fileCheck") }),
      el(
        "div",
        { class: "capi-file-actions" },
        leave(),
        button(t("customapi.fileSaveNow"), () => void write(), { class: "btn-primary" }),
      ),
    );
    isSaving = true;
    showNote();
    showAddress();
    note.focus();
  };

  /**
   * Show the note of a file and what was left out of it.
   * @param file the file
   * @param version the version of Glimmer
   */
  const showLoaded = (file: SourceFile, version: string): void => {
    const missing = leftOutTexts(file, version);
    const { note = "" } = file.setup;
    if (missing === null && note === "") {
      close();
      return;
    }
    show(
      t("customapi.fileLoadedTitle"),
      false,
      note === "" ? null : el("p", { class: "capi-note", text: note }),
      missing === null
        ? null
        : el(
            "div",
            { class: "capi-left-out", attrs: { role: "status" } },
            el("p", { text: missing.reason }),
            el("ul", {}, ...missing.parts.map((text) => el("li", { text }))),
          ),
      el("div", { class: "capi-file-actions" }, leave()),
    );
  };

  const picker = el("input", { attrs: { type: "file", accept: ".json,application/json", tabindex: "-1" } });
  picker.hidden = true;
  const load = async (): Promise<void> => {
    const [picked] = picker.files ?? [];
    if (picked === undefined) return;
    // The same file can be picked again.
    const text = picked.size > SOURCE_FILE_MAX_BYTES ? null : await picked.text().catch(() => "");
    picker.value = "";
    const file = text === null ? "tooLarge" : readSourceFile(text);
    if (typeof file === "string") {
      deps.fail(t(`customapi.fileProblem.${file}`));
      return;
    }
    const version = await deps.version();
    deps.take(file);
    showLoaded(file, version);
  };
  picker.addEventListener("change", () => void load());

  const showAi = (): void => {
    const text = el("textarea", {
      attrs: { rows: "8", spellcheck: "false", "aria-label": t("customapi.aiTitle") },
    });
    text.value = deps.aiText();
    const state = el("span", { class: "capi-about", attrs: { role: "status" } });
    const copy = async (): Promise<void> => {
      text.select();
      // Without https there is no clipboard, only the old command.
      const isCopied = await navigator.clipboard.writeText(text.value).then(
        () => true,
        () => document.execCommand("copy"),
      );
      announce(state, t(isCopied ? "customapi.aiCopied" : "customapi.aiNotCopied"));
    };
    show(
      t("customapi.aiTitle"),
      true,
      el("p", { class: "capi-about", text: t("customapi.aiHow") }),
      el("p", { class: "capi-hint", text: t("customapi.aiWarning") }),
      text,
      el(
        "div",
        { class: "capi-file-actions" },
        state,
        leave(),
        button(t("customapi.aiCopy"), () => void copy(), { class: "btn-primary" }),
      ),
    );
    text.focus();
    text.setSelectionRange(0, 0);
    text.scrollTop = 0;
  };

  const open = iconButton(FOLDER, t("customapi.fileOpen"), () => picker.click());
  const save = iconButton(DISK, t("customapi.fileSave"), () => {
    if (isSaving) close();
    else showSave();
  });
  return { buttons: el("div", { class: "capi-files" }, picker, open, save), card, showAi, close };
}
