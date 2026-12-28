/** The options of a list: which entries, and what is shown of each or calculated from all of them. */

import type { MessageKey } from "../../../shared/i18n/messages";
import { t } from "../../../shared/i18n/translate";
import type { DataValue } from "../answer";
import { calculate, entriesIn, selected } from "../entries";
import { CALCULATIONS, CUSTOMAPI_KEY_MAX_LENGTH, CUSTOMAPI_MAX_FILTERS } from "../constants";
import type { Column, EntriesDisplay, Filter, Path, ValueDisplay } from "../model";
import { valueAt } from "../paths";
import type { FieldView } from "../view";
import { detailControls, lookControl } from "./displayControls";
import type { DisplayEditing } from "./displayControls";
import {
  announce,
  button,
  dropdown,
  el,
  labelled,
  labelledDropdown,
  newId,
  signButton,
  textField,
} from "./dom";
import type { Choice } from "./dom";
import { columnKey, moved } from "./draft";
import {
  attributeAt,
  attributeName,
  attributesOf,
  columnOf,
  filterOf,
  formChoices,
  numericAttributes,
  opChoices,
  operandHint,
  operandOf,
  pathChoices,
  suggestionsFor,
  unusedAttributes,
  withAttributes,
  withCalculation,
  withFilterAttribute,
  withFilterOp,
  withForm,
  withNumber,
} from "./listSetup";
import type { Attribute } from "./listSetup";
import { LIST_LOOKS, typedNumber } from "./presentations";
import { hintLine, valueRow, writeHint, writeValue } from "./valueRow";
import type { CardPaneDeps } from "./valueRow";

/** How a name can be written: as it is, or as a time. */
const NAME_LOOKS = ["text", "relative", "clock", "date"] as const;

/** A list and how it is changed. */
export interface ListEditing {
  readonly deps: CardPaneDeps;
  readonly display: EntriesDisplay;
  /** The list in the sample. */
  readonly value: DataValue | undefined;
  /** The key of the field, and the start of the keys that find a control again. */
  readonly key: string;
  readonly focusKey: string;
  /** @returns the display of now: the controls stay while the user types */
  readonly latest: () => EntriesDisplay;
  readonly onChange: (display: EntriesDisplay, redraw: boolean) => void;
  /** Take a display in which something is missing now, and offer to undo it. */
  readonly onRemove: (display: EntriesDisplay, name: string) => void;
}

/** The options of a list and how they are written again. */
export interface ListPart {
  readonly nodes: HTMLElement[];
  readonly show: (view: FieldView | undefined) => void;
  readonly check: () => void;
}

/** What the parts of the options have in common. */
interface ListContext extends ListEditing {
  readonly entries: readonly DataValue[];
  readonly attributes: readonly Attribute[];
}

/**
 * Whether a field with a number that cannot be used has to stay as it is; the dropdown then shows its old entry again.
 * @param deps the editor
 * @param control a control of the field
 * @returns true when the change has to wait
 */
function mustStayWith(deps: CardPaneDeps, control: HTMLElement): boolean {
  if (!deps.mustStay(control.closest(".capi-field") ?? control)) return false;
  deps.redraw();
  return true;
}

/**
 * What an attribute is called in the editor.
 * @param path its path
 * @param form what the entries are made of
 * @returns the name, words for the whole entry
 */
const shownName = (path: Path, form: EntriesDisplay["form"]): string =>
  attributeName(path, form) || t("customapi.wholeEntry");

/**
 * The attribute a dropdown has picked.
 * @param attributes the attributes
 * @param picked the value of its entry
 * @returns the attribute, undefined for an entry without one
 */
const pickedAttribute = (attributes: readonly Attribute[], picked: string): Attribute | undefined =>
  attributes.find(({ path }) => JSON.stringify(path) === picked);

/**
 * The dropdown with the looks of a list. The attributes are picked with the first look that needs them.
 * @param editing the list
 * @returns the dropdown
 */
export function listLookControl(editing: ListEditing): HTMLSelectElement {
  const control = dropdown(
    t("customapi.look"),
    [{ choices: LIST_LOOKS.map((look) => ({ value: look, text: t(`customapi.look.${look}`) })) }],
    editing.display.show,
    (show) => {
      // The options of the other look go, and with them a number that cannot be used.
      if (mustStayWith(editing.deps, control)) return;
      const next = { ...editing.latest(), show };
      const entries = entriesIn(editing.value, next.form) ?? [];
      editing.onChange(show === "single" ? next : withNumber(withAttributes(next, entries), entries), true);
    },
    `${editing.focusKey}look`,
  );
  return control;
}

/**
 * The dropdown for what an entry is.
 * @param context the list
 * @returns the control, null when there is only one way to read the list
 */
function formControl(context: ListContext): HTMLElement | null {
  const { deps, value, display, focusKey, latest, onChange } = context;
  const forms = formChoices(value, deps.format(), display.form);
  if (forms.length < 2) return null;
  const label = t("customapi.entryForm");
  const control = dropdown(
    label,
    [{ choices: forms.map((form) => ({ value: form, text: t(`customapi.form.${form}`) })) }],
    display.form,
    (picked) => {
      if (!mustStayWith(deps, control)) onChange(withForm(latest(), picked, value), true);
    },
    `${focusKey}form`,
  );
  return labelled(label, control);
}

/**
 * A group of options with a heading.
 * @param title the heading
 * @param nodes the options
 * @returns the group
 */
function group(title: MessageKey, ...nodes: (HTMLElement | null)[]): HTMLElement {
  const heading = el("h3", { class: "capi-part-title", text: t(title), attrs: { id: newId() } });
  return el(
    "section",
    { class: "capi-part", attrs: { role: "group", "aria-labelledby": heading.id } },
    heading,
    ...nodes,
  );
}

/**
 * The entries of a dropdown for an attribute.
 * @param context the list
 * @param attributes the attributes that suit it
 * @param path the picked one, null for none
 * @returns the entries
 */
function choicesOf(context: ListContext, attributes: readonly Attribute[], path: Path | null): Choice[] {
  return pathChoices(attributes, path).map((each) => ({
    value: JSON.stringify(each),
    text: shownName(each, context.display.form),
  }));
}

/**
 * One condition.
 * @param context the list
 * @param filter the condition
 * @param index its place
 * @returns the row
 */
function filterRow(context: ListContext, filter: Filter, index: number): HTMLElement {
  const { focusKey, latest, onChange, onRemove, deps } = context;
  const own = `${focusKey}filter${index} `;
  const attribute = attributeAt(context.attributes, filter.path);
  const name = shownName(filter.path, context.display.form);
  const update = (changes: Partial<Filter>, redraw: boolean): void => {
    const now = latest();
    const filters = now.filters.map((each, at) => (at === index ? { ...each, ...changes } : each));
    onChange({ ...now, filters }, redraw);
  };
  // A number that cannot be used goes with the condition it was typed for.
  const forget = (): void => row.querySelector("[data-unusable]")?.removeAttribute("data-unusable");
  const operand = operandOf(filter.op);
  const hint = hintLine();
  /**
   * Say what there is to say about the value.
   * @param text the typed value
   * @returns whether it can be used
   */
  const judge = (text: string): boolean => {
    const found = operandHint(operand, text);
    announce(hint, found === null ? "" : t(found.text, found.values));
    hint.hidden = found === null;
    hint.classList.toggle("is-error", found?.isWrong === true);
    return found?.isWrong !== true;
  };
  judge(filter.value);
  let value: HTMLElement = el("span");
  if (operand !== null) {
    const label = t(operand === "hours" ? "customapi.filterHours" : "customapi.filterValue");
    const input = textField({
      label: `${name}: ${label}`,
      value: filter.value,
      maxLength: operand === "text" ? CUSTOMAPI_KEY_MAX_LENGTH : 20,
      placeholder: label,
      focusKey: `${own}value`,
      onInput: (text) => {
        if (!judge(text)) return false;
        update({ value: operand === "text" ? text : String(typedNumber(text) ?? "") }, false);
        return true;
      },
    });
    input.setAttribute("aria-describedby", hint.id);
    if (operand !== "hours") {
      const id = newId();
      input.setAttribute("list", id);
      const options = suggestionsFor(context.entries, filter.path).map((text) =>
        el("option", { attrs: { value: text } }),
      );
      value = el("span", {}, input, el("datalist", { attrs: { id } }, ...options));
    } else value = input;
  }
  const row = el(
    "li",
    { class: "capi-filter" },
    dropdown(
      t("customapi.filterAttribute"),
      [{ choices: choicesOf(context, context.attributes, filter.path) }],
      JSON.stringify(filter.path),
      (picked) => {
        const next = pickedAttribute(context.attributes, picked);
        if (next === undefined) return;
        forget();
        // The condition stays when it suits the new attribute as well.
        update(withFilterAttribute(filter, next), true);
      },
      `${own}path`,
    ),
    dropdown(
      `${name}: ${t("customapi.filterOp")}`,
      [
        {
          choices: opChoices(attribute, filter.op).map((op) => ({
            value: op,
            text: t(`customapi.op.${op}`),
          })),
        },
      ],
      filter.op,
      (op) => {
        if (operandOf(op) !== operand) forget();
        // The value may have been typed since the row was drawn.
        update(withFilterOp(latest().filters[index] ?? filter, op), true);
      },
      `${own}op`,
    ),
    value,
    signButton(
      "×",
      t("customapi.removeFilter", { name }),
      () => {
        forget();
        // The others are found again by their place, so none of them may have an unusable number.
        if (deps.mustStay(row.parentElement ?? row)) return;
        const now = latest();
        onRemove({ ...now, filters: now.filters.filter((_, at) => at !== index) }, name);
      },
      `${own}remove`,
    ),
    hint,
  );
  return row;
}

/**
 * Which entries are shown and in which order.
 * @param context the list
 * @param counted where the number of the entries goes
 * @returns the group
 */
function entriesGroup(context: ListContext, counted: HTMLElement): HTMLElement {
  const { display, attributes, focusKey, latest, onChange } = context;
  const { filters, sort } = display;
  const [first] = attributes;
  const add =
    first === undefined || filters.length >= CUSTOMAPI_MAX_FILTERS
      ? null
      : button(
          t("customapi.addFilter"),
          () => {
            const now = latest();
            onChange({ ...now, filters: [...now.filters, filterOf(first)] }, true);
          },
          { class: "capi-add", attrs: { "data-focus": `${focusKey}addFilter` } },
        );
  const sortable = attributes.filter(({ type }) => type !== "list");
  const order =
    display.show === "single" || (first === undefined && sort === null)
      ? null
      : el(
          "div",
          { class: "capi-details" },
          labelledDropdown(
            t("customapi.sort"),
            [
              { choices: [{ value: "", text: t("customapi.sortNone") }] },
              { choices: choicesOf(context, sortable, sort?.path ?? null) },
            ],
            sort === null ? "" : JSON.stringify(sort.path),
            (picked) => {
              const now = latest();
              const path = pickedAttribute(attributes, picked)?.path;
              const next = path === undefined ? null : { path, descending: now.sort?.descending ?? false };
              onChange({ ...now, sort: next }, true);
            },
            `${focusKey}sort`,
          ),
          sort &&
            labelledDropdown(
              t("customapi.direction"),
              [
                {
                  choices: [
                    { value: "up", text: t("customapi.ascending") },
                    { value: "down", text: t("customapi.descending") },
                  ],
                },
              ],
              sort.descending ? "down" : "up",
              (picked) =>
                onChange({ ...latest(), sort: { path: sort.path, descending: picked === "down" } }, false),
              `${focusKey}direction`,
            ),
        );
  const rows = filters.map((filter, index) => filterRow(context, filter, index));
  return group(
    "customapi.whichEntries",
    formControl(context),
    rows.length === 0 ? null : el("ul", { class: "capi-filters" }, ...rows),
    el("div", { class: "capi-add-row" }, add, counted),
    order,
  );
}

/** The controls for the name of an entry, and the places that are written again. */
interface NameControls {
  readonly controls: HTMLElement;
  /** The name of the first entry. */
  readonly now: HTMLElement;
  readonly hint: HTMLElement;
}

/**
 * How the name of an entry is picked.
 * @param context the list
 * @returns the controls
 */
function nameControls(context: ListContext): NameControls {
  const { deps, display, attributes, key, focusKey, latest, onChange } = context;
  const { name } = display;
  const single = attributes.filter(({ type }) => type !== "list");
  const isTime = name.display.kind === "time" || attributeAt(attributes, name.path)?.type === "time";
  const look = name.display.kind === "time" ? name.display.show : "text";
  const editing: DisplayEditing = {
    display: name.display,
    latest: () => latest().name.display,
    value: attributeAt(attributes, name.path)?.value,
    role: "column",
    focusKey: `${focusKey}entryName `,
    match: deps.patterns.match,
    formats: deps.formats,
    formatKey: `${deps.active()} ${key} name`,
    onChange: (next, redraw) => onChange({ ...latest(), name: { ...latest().name, display: next } }, redraw),
  };
  const now = el("span", { class: "capi-now capi-name-now" });
  const controls = el(
    "div",
    { class: "capi-details" },
    labelledDropdown(
      t("customapi.rowName"),
      [{ choices: choicesOf(context, single, name.path) }],
      JSON.stringify(name.path),
      (picked) => {
        const attribute = pickedAttribute(single, picked);
        if (attribute === undefined) return;
        const own: ValueDisplay = attribute.type === "time" ? columnOf(attribute).display : { kind: "text" };
        onChange({ ...latest(), name: { path: attribute.path, display: own } }, true);
      },
      `${focusKey}entryName`,
    ),
    isTime
      ? labelledDropdown(
          t("customapi.look"),
          [{ choices: NAME_LOOKS.map((each) => ({ value: each, text: t(`customapi.look.${each}`) })) }],
          look,
          (show) => {
            const next: ValueDisplay = show === "text" ? { kind: "text" } : { kind: "time", show };
            // Only a text has an expression.
            onChange({ ...latest(), name: { path: name.path, display: next } }, true);
          },
          `${focusKey}entryNameLook`,
        )
      : null,
    ...detailControls(editing),
    now,
  );
  return { controls, now, hint: hintLine() };
}

/**
 * What is shown of each entry.
 * @param context the list
 * @returns the group and how its values are written
 */
function columnsGroup(context: ListContext): ListPart {
  const { deps, display, attributes, entries, key, focusKey, latest, onChange, onRemove } = context;
  const { columns, form } = display;
  const update = (index: number, changes: Partial<Column>, redraw: boolean): void => {
    const now = latest();
    const next = now.columns.map((each, at) => (at === index ? { ...each, ...changes } : each));
    onChange({ ...now, columns: next }, redraw);
  };
  /**
   * The key of an attribute in the memory of the formats.
   * @param column the attribute
   * @returns the key
   */
  const formatKey = (column: Column): string => `${deps.active()} ${columnKey(key, column)}`;
  const rows = columns.map((column, index) => {
    const own = columnKey(key, column);
    const editing: DisplayEditing = {
      display: column.display,
      latest: () => latest().columns[index]?.display ?? column.display,
      value: attributeAt(attributes, column.path)?.value,
      values: entries.map((entry) => valueAt(entry, column.path)),
      role: "column",
      focusKey: `field ${own} `,
      match: deps.patterns.match,
      formats: deps.formats,
      formatKey: formatKey(column),
      onChange: (next, redraw) => update(index, { display: next }, redraw),
    };
    return valueRow({
      deps,
      key: own,
      focusKey: editing.focusKey,
      label: column.label,
      path: shownName(column.path, form),
      look: lookControl(editing),
      options: detailControls(editing),
      index,
      last: columns.length - 1,
      group: `column ${key}`,
      onName: (label) => update(index, { label }, false),
      onMove: (from, to) => onChange({ ...latest(), columns: [...moved(latest().columns, from, to)] }, true),
      onRemove: (name) =>
        onRemove({ ...latest(), columns: latest().columns.filter((_, at) => at !== index) }, name),
    });
  });
  const more = unusedAttributes(attributes, display).map((attribute) => {
    const name = shownName(attribute.path, form);
    const example = Array.isArray(attribute.value) ? "" : String(attribute.value ?? "");
    const type = attribute.type === "none" ? "" : t(`customapi.type.${attribute.type}`);
    return button(
      `+ ${name}`,
      () => onChange({ ...latest(), columns: [...latest().columns, columnOf(attribute)] }, true),
      {
        class: "capi-add",
        attrs: {
          title: [type, example].filter((part) => part !== "").join(": "),
          "aria-label": t("customapi.addField", { name }),
          "data-focus": `${focusKey}column ${JSON.stringify(attribute.path)}`,
        },
      },
    );
  });
  const naming = entries.length === 0 && columns.length === 0 ? null : nameControls(context);
  const empty = deps.hasSample() ? "customapi.noEntries" : "customapi.noEntriesSample";
  return {
    nodes: [
      group(
        "customapi.perEntry",
        entries.length === 0 ? el("p", { class: "capi-hint", text: t(empty) }) : null,
        naming?.controls ?? null,
        naming?.hint ?? null,
        display.show === "chart" ? el("p", { class: "capi-about", text: t("customapi.chartInfo") }) : null,
        rows.length === 0 ? null : el("ul", { class: "capi-fields" }, ...rows.map(({ row }) => row)),
        more.length === 0 ? null : el("div", { class: "capi-add-row capi-attributes" }, ...more),
      ),
    ],
    show: (view) => {
      const first = view?.entries?.rows[0];
      if (naming) naming.now.textContent = first?.name ?? "";
      rows.forEach(({ now }, index) => writeValue(now, first?.cells[index]));
    },
    check: () => {
      const { name, columns: now } = latest();
      const { patterns } = deps;
      if (naming) {
        const names = entries.map((entry) => valueAt(entry, name.path));
        const place = { hint: naming.hint, controls: naming.controls, hasOldLimits: false, patterns };
        writeHint(place, name.display, names, true);
      }
      rows.forEach(({ row, hint }, index) => {
        const column = now[index];
        const values = column === undefined ? [] : entries.map((entry) => valueAt(entry, column.path));
        const hasOldLimits = column !== undefined && deps.formats.limits.has(formatKey(column));
        writeHint({ hint, controls: row, hasOldLimits, patterns }, column?.display, values, true);
      });
    },
  };
}

/**
 * The number that is calculated from the entries.
 * @param context the list
 * @returns the group and how its hint is written
 */
function numberGroup(context: ListContext): ListPart {
  const { deps, display, attributes, entries, key, focusKey, latest, onChange } = context;
  const numeric = numericAttributes(attributes);
  const offered = CALCULATIONS.filter((fn) => fn === "count" || fn === display.fn || numeric.length > 0);
  const editing: DisplayEditing = {
    display: display.number,
    latest: () => latest().number,
    value: attributeAt(attributes, display.of)?.value,
    role: "calculated",
    focusKey: `${focusKey}number `,
    match: deps.patterns.match,
    formats: deps.formats,
    formatKey: `${deps.active()} ${key} number`,
    onChange: (next, redraw) => {
      if (next.kind === "number") onChange({ ...latest(), number: next }, redraw);
    },
  };
  const hint = hintLine();
  const controls = el(
    "div",
    { class: "capi-details" },
    labelledDropdown(
      t("customapi.calculation"),
      [{ choices: offered.map((fn) => ({ value: fn, text: t(`customapi.fn.${fn}`) })) }],
      display.fn,
      (fn) => onChange(withCalculation(latest(), fn, attributes), true),
      `${focusKey}fn`,
    ),
    display.fn === "count"
      ? null
      : labelledDropdown(
          t("customapi.calculatedFrom"),
          [{ choices: choicesOf(context, numeric, display.of) }],
          JSON.stringify(display.of),
          (picked) =>
            onChange({ ...latest(), of: pickedAttribute(attributes, picked)?.path ?? display.of }, true),
          `${focusKey}of`,
        ),
    labelled(t("customapi.look"), lookControl(editing)),
    ...detailControls(editing),
  );
  return {
    nodes: [group("customapi.whichNumber", hint, controls)],
    show: () => undefined,
    check: () => {
      const now = latest();
      const { number } = calculate(context.value, now, Date.now());
      const made = now.fn === "count" ? [] : entries.map((entry) => valueAt(entry, now.of));
      const hasOldLimits = deps.formats.limits.has(editing.formatKey);
      writeHint({ hint, controls, hasOldLimits, patterns: deps.patterns }, now.number, [number], true, made);
    },
  };
}

/**
 * The options of a list.
 * @param editing the list
 * @returns the options and how they are written again
 */
export function listPart(editing: ListEditing): ListPart {
  const entries = entriesIn(editing.value, editing.display.form) ?? [];
  const context: ListContext = { ...editing, entries, attributes: attributesOf(entries) };
  const counted = el("span", { class: "capi-counted", attrs: { role: "status" } });
  const part = editing.display.show === "single" ? numberGroup(context) : columnsGroup(context);
  return {
    nodes: [entriesGroup(context, counted), ...part.nodes],
    show: (view) => {
      const shown = selected(entries, editing.latest(), Date.now()).length;
      const counts = { shown, total: entries.length };
      const whole = editing.deps.wholeOf(editing.value, editing.display.form);
      announce(
        counted,
        whole === null
          ? t("customapi.entriesOf", counts)
          : t("customapi.entriesOfSample", { ...counts, whole }),
      );
      part.show(view);
    },
    check: part.check,
  };
}
