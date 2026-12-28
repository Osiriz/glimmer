/** The middle of the editor: the open card with its values and lists. */

import { t } from "../../../shared/i18n/translate";
import { CUSTOMAPI_MAX_FIELDS, CUSTOMAPI_NAME_MAX_LENGTH } from "../constants";
import type { Field, Path } from "../model";
import { valueAt } from "../paths";
import type { FieldView } from "../view";
import { detailControls, lookControl } from "./displayControls";
import type { DisplayEditing } from "./displayControls";
import { announce, button, el, labelledDropdown, labelledText } from "./dom";
import { changeCard, changeFields, duplicateField, fieldKey, moved } from "./draft";
import type { Draft } from "./draft";
import { sizeControl, widthControl } from "./layoutControls";
import { listLookControl, listPart } from "./listPane";
import type { ListEditing, ListPart } from "./listPane";
import type { Missing } from "./preview";
import { listChoices, pathText, stepText } from "./sampleTree";
import { valueRow, writeHint, writeValue } from "./valueRow";
import type { CardPaneDeps, Part } from "./valueRow";

/**
 * The dropdowns for the entries of the lists on the way to a value.
 * @param deps the editor
 * @param path the path
 * @param focusKey finds a dropdown again
 * @param onChange called with the new path
 * @returns one control per list
 */
function entryControls(
  deps: CardPaneDeps,
  path: Path,
  focusKey: string,
  onChange: (path: Path) => void,
): HTMLElement[] {
  return listChoices(path, deps.data()).map(({ at, steps }) => {
    const label = t("customapi.entry", { list: pathText(path.slice(0, at)) || t("customapi.answer") });
    const choices = steps.map((step) => ({
      value: JSON.stringify(step),
      text: step.step === "index" ? t("customapi.position", { number: step.index + 1 }) : stepText(step),
    }));
    const pick = (value: string): void => {
      const step = steps.find((each) => JSON.stringify(each) === value);
      if (step) onChange(path.with(at, step));
    };
    return labelledDropdown(label, [{ choices }], JSON.stringify(path[at]), pick, `${focusKey}entry${at}`);
  });
}

/**
 * The fields of the open card.
 * @param deps the editor
 * @returns the values and lists
 */
function fieldsOf(deps: CardPaneDeps): readonly Field[] {
  return deps.draft().cards[deps.active()]?.fields ?? [];
}

/** A row of a card and how it is written again. */
interface FieldRow {
  readonly row: HTMLElement;
  readonly show: (view: FieldView | undefined, missing: Missing | null, isRefused: boolean) => void;
  readonly check: () => void;
}

/**
 * Say what a list has no room for.
 * @param missing what is missing, null for nothing
 * @param inSample whether the list is longer than the sample, which is all the editor knows of it
 * @returns the text
 */
function missingText(missing: Missing | null, inSample: boolean): string {
  if (missing === null) return "";
  const { entries, columns } = missing;
  const names = columns.map((name) => name || "—").join(", ");
  return [
    ...(entries > 0
      ? [t(inSample ? "customapi.entriesHiddenSample" : "customapi.entriesHidden", { count: entries })]
      : []),
    ...(columns.length > 0 ? [t("customapi.columnsHidden", { names })] : []),
  ].join(" ");
}

/**
 * One value or list of a card.
 * @param deps the editor
 * @param field the field
 * @param index its place
 * @returns the row
 */
function fieldRow(deps: CardPaneDeps, field: Field, index: number): FieldRow {
  const fields = fieldsOf(deps);
  const key = fieldKey(fields, index);
  const focusKey = `field ${key} `;
  const active = deps.active();
  const formatKey = `${active} ${key}`;
  const { display } = field;
  const value = valueAt(deps.data(), field.path);
  const changed = (change: (field: Field) => Field): Draft =>
    changeFields(deps.draft(), active, (all) => all.map((each, at) => (at === index ? change(each) : each)));
  const update = (change: (field: Field) => Field, redraw: boolean): void =>
    deps.change(changed(change), redraw);

  let list: ListPart | null = null;
  let look: HTMLElement;
  let options: HTMLElement[];
  if (display.kind === "entries") {
    const editing: ListEditing = {
      deps,
      display,
      value,
      key,
      focusKey,
      latest: () => {
        const now = fieldsOf(deps)[index]?.display;
        return now?.kind === "entries" ? now : display;
      },
      onChange: (next, redraw) => update((each) => ({ ...each, display: next }), redraw),
      onRemove: (next, name) =>
        deps.remove(
          changed((each) => ({ ...each, display: next })),
          name,
        ),
    };
    look = listLookControl(editing);
    list = deps.expanded.has(key) ? listPart(editing) : null;
    options = list?.nodes ?? [];
    if (fields.length < CUSTOMAPI_MAX_FIELDS) {
      const again = button(
        t("customapi.duplicate"),
        () => {
          const next = duplicateField(deps.draft(), active, index);
          if (next !== null && !deps.mustStay(row)) deps.duplicated(next.draft, next.place);
        },
        { class: "capi-add", attrs: { "data-focus": `${focusKey}duplicate` } },
      );
      options = [...options, again];
    }
  } else {
    const editing: DisplayEditing = {
      display,
      latest: () => {
        const now = fieldsOf(deps)[index]?.display;
        return now === undefined || now.kind === "entries" ? display : now;
      },
      value,
      role: "single",
      focusKey,
      match: deps.patterns.match,
      formats: deps.formats,
      formatKey,
      onChange: (next, redraw) => update((each) => ({ ...each, display: next }), redraw),
    };
    look = lookControl(editing);
    options = detailControls(editing);
  }
  const size = sizeControl(
    field,
    (next) => update((each) => ({ ...each, size: next }), false),
    `${focusKey}size`,
  );
  const ways = entryControls(deps, field.path, focusKey, (path) => {
    // The new path is a new key, under which a number that cannot be used is not found again.
    if (deps.mustStay(row)) return deps.redraw();
    // The options stay open.
    deps.expanded.add(JSON.stringify(path));
    update((each) => ({ ...each, path }), true);
  });
  /**
   * Whether another place on the card would mix up the views of a list that is on it more than once: they are told apart
   * by their order. A number that cannot be used would be lost then.
   * @param isRemoved whether this one goes, with everything typed in it
   * @returns true when the change has to wait
   */
  const mixesUp = (isRemoved: boolean): boolean => {
    const views = [...(row.parentElement?.children ?? [])].filter(
      (_each, at) => JSON.stringify(fields[at]?.path) === JSON.stringify(field.path),
    );
    if (views.length < 2) return false;
    if (views.some((each) => !(isRemoved && each === row) && deps.mustStay(each))) return true;
    deps.formats.plain.clear();
    deps.formats.limits.clear();
    return false;
  };
  const { row, now, hint } = valueRow({
    deps,
    key,
    focusKey,
    label: field.label,
    path: pathText(field.path) || t("customapi.answer"),
    look,
    options: [...options, ...ways, ...(size === null ? [] : [size.node])],
    notes: size === null ? [] : [size.note],
    index,
    last: fields.length - 1,
    group: "field",
    onName: (label) => update((each) => ({ ...each, label }), false),
    onMove: (from, to) => {
      if (mixesUp(false)) return;
      deps.change(
        changeFields(deps.draft(), active, (all) => moved(all, from, to)),
        true,
      );
    },
    onRemove: (name) => {
      if (mixesUp(true)) return;
      deps.remove(
        changeFields(deps.draft(), active, (all) => all.filter((_, at) => at !== index)),
        name,
      );
    },
  });
  if (display.kind === "entries") row.classList.add("is-list");
  return {
    row,
    show: (view, missing, isRefused) => {
      size?.show(isRefused);
      const inSample = display.kind === "entries" && deps.wholeOf(value, display.form) !== null;
      if (view?.entries) {
        const { total } = view.entries;
        // Of a longer list only the sample was counted: the answer has at least as many.
        now.textContent = inSample ? `${total}+` : String(total);
        now.title = t(inSample ? "customapi.entryCountSample" : "customapi.entryCount", { count: total });
      } else writeValue(now, view);
      if (display.kind !== "entries") return;
      const text = missingText(missing, inSample);
      announce(hint, text);
      hint.hidden = text === "";
      list?.show(view);
    },
    check: () => {
      // The row stays while the user types, so its field comes from the draft of now.
      const latest = fieldsOf(deps)[index];
      if (latest === undefined || latest.display.kind === "entries") return list?.check();
      const hasOldLimits = deps.formats.limits.has(formatKey);
      const { patterns } = deps;
      writeHint({ hint, controls: row, hasOldLimits, patterns }, latest.display, [
        valueAt(deps.data(), latest.path),
      ]);
    },
  };
}

/**
 * Draw the open card.
 * @param deps the editor
 * @returns the nodes and how the current values are written
 */
export function cardPane(deps: CardPaneDeps): Part {
  const active = deps.active();
  const card = deps.draft().cards[active] as Draft["cards"][number];
  const title = labelledText({
    label: t("customapi.cardName"),
    value: card.title,
    maxLength: CUSTOMAPI_NAME_MAX_LENGTH,
    focusKey: `card ${active} name`,
    onInput: (text) =>
      deps.change(
        changeCard(deps.draft(), active, (each) => ({ ...each, title: text.trim() })),
        false,
      ),
  });
  // Alone it has the whole width anyway.
  const width =
    deps.draft().cards.length > 1
      ? widthControl(
          card.wide === true,
          (wide) =>
            deps.change(
              changeCard(deps.draft(), active, (each) => ({ ...each, wide })),
              false,
            ),
          `card ${active} width`,
        )
      : null;
  const head =
    width === null ? [title] : [el("div", { class: "capi-card-head" }, title, width.node), width.note];
  if (card.fields.length === 0) {
    const text = t(deps.hasSample() ? "customapi.emptyCard" : "customapi.emptyCardNoSample");
    const nodes = [...head, el("p", { class: "capi-empty", text })];
    return { nodes, show: () => undefined, check: () => undefined };
  }
  const rows = card.fields.map((field, index) => fieldRow(deps, field, index));
  return {
    nodes: [...head, el("ul", { class: "capi-fields" }, ...rows.map(({ row }) => row))],
    show: ({ fields, missing, refused }) => {
      width?.show(refused.wide);
      rows.forEach(({ show }, index) =>
        show(fields[index], missing[index] ?? null, refused.sizes[index] === true),
      );
    },
    check: () => rows.forEach(({ check }) => check()),
  };
}
