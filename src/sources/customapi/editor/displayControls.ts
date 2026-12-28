/** The controls for the look of a value: the dropdown and, below it, what only some looks have. */

import type { MessageKey } from "../../../shared/i18n/messages";
import { t } from "../../../shared/i18n/translate";
import type { DataValue } from "../answer";
import {
  BAR_MAX,
  BAR_MIN,
  CUSTOMAPI_KEY_MAX_LENGTH,
  CUSTOMAPI_MAX_COLORS,
  CUSTOMAPI_UNIT_MAX_LENGTH,
  DOT_COLORS,
  NUMBER_LOOKS,
} from "../constants";
import type { DotColor, NumberDisplay, ValueDisplay } from "../model";
import {
  button,
  dropdown,
  el,
  labelled,
  labelledDropdown,
  labelledText,
  newId,
  signButton,
  textField,
} from "./dom";
import type { Choice } from "./dom";
import type { MatchRunner } from "../pattern";
import {
  FORMATS,
  formatName,
  historyOf,
  limitUnit,
  noteLimits,
  patternOf,
  PRESENTATION_GROUPS,
  presentationOf,
  switchFormat,
  textsWithoutColor,
  typedNumber,
  withColor,
  withPresentation,
} from "./presentations";
import type { FormatMemory, FormatName, Presentation, TextColor } from "./presentations";

type ColorsDisplay = Extract<ValueDisplay, { kind: "colors" }>;

/** A display and how it is changed. */
export interface DisplayEditing {
  readonly display: ValueDisplay;
  /** @returns the display of now: typing changes it without drawing the controls anew */
  readonly latest: () => ValueDisplay;
  /** The value of the sample. */
  readonly value: DataValue | undefined;
  /** The values of all entries, for an attribute of a list. */
  readonly values?: readonly (DataValue | undefined)[];
  /**
   * Where the value stands: on a card, in the entries of a list (which have no graphs), or calculated from a list (it is
   * always a number). In and from a list, the ends of a bar follow its values.
   */
  readonly role: "single" | "column" | "calculated";
  /** The start of the keys that find a control again. */
  readonly focusKey: string;
  /** Runs the expressions. */
  readonly match: MatchRunner;
  /** What is remembered about the formats, and the key of this value in it. */
  readonly formats: FormatMemory;
  readonly formatKey: string;
  /**
   * Called with the new display.
   * @param redraw whether other controls belong to it now
   */
  readonly onChange: (display: ValueDisplay, redraw: boolean) => void;
}

/** What a bar without typed ends goes by. */
const BAR_INFOS = {
  single: "customapi.barInfo",
  column: "customapi.barInfoList",
  calculated: "customapi.barInfoNumber",
} as const;

const FORMAT_TEXTS: Readonly<Record<FormatName, MessageKey>> = {
  plain: "customapi.formatPlain",
  bytes: "customapi.formatBytes",
  kilobytes: "customapi.formatKilobytes",
  megabytes: "customapi.formatMegabytes",
  gigabytes: "customapi.formatGigabytes",
  bytesPerSecond: "customapi.formatBytesPerSecond",
  kilobytesPerSecond: "customapi.formatKilobytesPerSecond",
  megabytesPerSecond: "customapi.formatMegabytesPerSecond",
  gigabytesPerSecond: "customapi.formatGigabytesPerSecond",
  ms: "customapi.formatMs",
  s: "customapi.formatS",
  min: "customapi.formatMin",
  h: "customapi.formatH",
};

/**
 * Whether an entry of a list can have a look.
 * @param look the look
 * @returns false for a number that is drawn over time or as a ring
 */
const isInList = (look: Presentation): boolean =>
  !(look in NUMBER_LOOKS) || NUMBER_LOOKS[look as NumberDisplay["show"]].inList;

/**
 * The dropdown with the looks.
 * @param editing the display
 * @returns the dropdown
 */
export function lookControl(editing: DisplayEditing): HTMLSelectElement {
  const { role, display } = editing;
  const groups = PRESENTATION_GROUPS.filter(({ type }) => role !== "calculated" || type === "number").map(
    ({ type, looks }) => ({
      label: t(`customapi.type.${type}`),
      choices: looks
        .filter((look) => role !== "column" || isInList(look))
        .map((look) => ({ value: look, text: t(`customapi.look.${look}`) })),
    }),
  );
  return dropdown(
    t("customapi.look"),
    // A list in an entry can only be counted.
    display.kind === "count" ? [{ choices: [{ value: "count", text: t("customapi.look.count") }] }] : groups,
    presentationOf(editing.display),
    (look) => {
      const { value, values, match } = editing;
      editing.onChange(withPresentation(editing.latest(), look, value, match, values), true);
    },
    `${editing.focusKey}look`,
  );
}

/**
 * The controls of a number.
 * @param display the display
 * @param editing how it is changed
 * @returns the controls
 */
function numberControls(display: NumberDisplay, editing: DisplayEditing): HTMLElement[] {
  // The controls stay while the user types, so each change starts from the latest display.
  let latest = display;
  const change = (next: NumberDisplay, redraw = false): void => {
    latest = next;
    editing.onChange(next, redraw);
  };
  const numberField = (
    label: MessageKey,
    value: number | null,
    apply: (value: number | null) => boolean | void,
    more: {
      readonly placeholder?: string;
      readonly info?: readonly MessageKey[];
      /** The unit the number is typed in, when nothing else tells it. */
      readonly unit?: string;
    } = {},
  ): HTMLElement => {
    const { placeholder = "", info = [], unit = "" } = more;
    const name = unit === "" ? t(label) : `${t(label)} (${unit})`;
    const input = textField({
      label: name,
      value: value === null ? "" : String(value),
      maxLength: 20,
      placeholder,
      focusKey: `${editing.focusKey}${label}`,
      onInput: (text) => {
        const typed = typedNumber(text);
        return typed === undefined ? false : apply(typed);
      },
    });
    // Tells a number the user types from one that was there.
    input.dataset["number"] = input.value;
    return labelled(name, input, info);
  };
  // A limit that is typed now is meant in the unit of now.
  const changeLimit = (next: NumberDisplay): void => {
    editing.formats.limits.delete(editing.formatKey);
    change(next);
  };
  const pick = <T extends string>(
    label: MessageKey,
    choices: readonly Choice<T>[],
    value: T,
    apply: (value: T) => void,
  ): HTMLElement => labelledDropdown(t(label), [{ choices }], value, apply, `${editing.focusKey}${label}`);

  const { format, alert } = display;
  const unit = limitUnit(format);
  const controls = [
    pick(
      "customapi.format",
      FORMATS.map((name) => ({ value: name, text: t(FORMAT_TEXTS[name]) })),
      formatName(format),
      (name) => {
        const { formats, formatKey } = editing;
        const next = switchFormat(latest.format, name, formats.plain, formatKey);
        noteLimits(latest, next, formats.limits, formatKey);
        change({ ...latest, format: next }, true);
      },
    ),
  ];
  if (format.type === "plain") {
    const plain = (changes: Partial<typeof format>): void => {
      if (latest.format.type === "plain") change({ ...latest, format: { ...latest.format, ...changes } });
    };
    controls.push(
      labelledText({
        label: t("customapi.unit"),
        value: format.unit,
        maxLength: CUSTOMAPI_UNIT_MAX_LENGTH,
        placeholder: "kWh",
        focusKey: `${editing.focusKey}unit`,
        onInput: (text) => plain({ unit: text.trim() }),
      }),
      numberField(
        "customapi.factor",
        format.factor === 1 ? null : format.factor,
        (value) => plain({ factor: value ?? 1 }),
        { placeholder: "1", info: ["customapi.factorInfo"] },
      ),
      pick(
        "customapi.decimals",
        [
          { value: "", text: t("customapi.auto") },
          ...["0", "1", "2", "3", "4"].map((text) => ({ value: text, text })),
        ],
        format.decimals === null ? "" : String(format.decimals),
        (value) => plain({ decimals: value === "" ? null : Number(value) }),
      ),
    );
  }
  if (display.show !== "figure") {
    const isBar = NUMBER_LOOKS[display.show].filled;
    const auto = t("customapi.auto");
    const usual = editing.role === "single";
    controls.push(
      numberField(
        isBar ? "customapi.barEmpty" : "customapi.axisFrom",
        display.min,
        (min) => changeLimit({ ...latest, min }),
        {
          placeholder: isBar && usual ? String(BAR_MIN) : auto,
          info: isBar ? [BAR_INFOS[editing.role]] : [],
          unit,
        },
      ),
      numberField(
        isBar ? "customapi.barFull" : "customapi.axisTo",
        display.max,
        (max) => changeLimit({ ...latest, max }),
        { placeholder: isBar && usual ? String(BAR_MAX) : auto, unit },
      ),
    );
  }
  controls.push(
    pick(
      "customapi.alertWhen",
      [
        { value: "above", text: t("customapi.alertAbove") },
        { value: "below", text: t("customapi.alertBelow") },
      ],
      alert.when,
      (when) => change({ ...latest, alert: { ...latest.alert, when } }),
    ),
    numberField(
      "customapi.warn",
      alert.warn,
      (warn) => changeLimit({ ...latest, alert: { ...latest.alert, warn } }),
      { unit },
    ),
    numberField(
      "customapi.critical",
      alert.critical,
      (critical) => changeLimit({ ...latest, alert: { ...latest.alert, critical } }),
      { unit },
    ),
    numberField("customapi.unknown", display.unknown, (unknown) => change({ ...latest, unknown }), {
      info: ["customapi.unknownInfo"],
    }),
  );
  return controls;
}

/**
 * The choice whether a state is shown with its history.
 * @param editing the display
 * @returns the dropdown, none in a list, which has no history
 */
function historyControl(editing: DisplayEditing): HTMLElement[] {
  if (editing.role !== "single") return [];
  const choices = [
    { value: "off", text: t("customapi.historyOff") },
    { value: "on", text: t("customapi.historyOn") },
  ] as const;
  const now = historyOf(editing.display).history === true ? "on" : "off";
  const pick = (choice: "on" | "off"): void => {
    const latest = editing.latest();
    if (latest.kind !== "boolean" && latest.kind !== "status" && latest.kind !== "colors") return;
    editing.onChange({ ...latest, history: choice === "on" ? true : undefined }, true);
  };
  return [
    labelledDropdown(
      t("customapi.history"),
      [{ choices }],
      now,
      pick,
      `${editing.focusKey}customapi.history`,
    ),
  ];
}

/**
 * The texts and their colours.
 * @param display the display
 * @param editing how it is changed
 * @returns the list with a row for each text and one for all others, and whether the text is shown
 */
function colorControls(display: ColorsDisplay, editing: DisplayEditing): HTMLElement[] {
  const { focusKey, match } = editing;
  const change = (changes: (latest: ColorsDisplay) => Partial<ColorsDisplay>, redraw: boolean): void => {
    const latest = editing.latest();
    if (latest.kind === "colors") editing.onChange({ ...latest, ...changes(latest) }, redraw);
  };
  const missing = ({ colors, pattern }: ColorsDisplay): readonly string[] =>
    textsWithoutColor(colors, editing.values ?? [editing.value], pattern, match);
  const colorPicker = (name: string, color: DotColor, key: string, pick: (color: DotColor) => void) => [
    el("i", { class: "capi-dot", attrs: { "data-tone": color } }),
    dropdown(
      `${name}: ${t("customapi.color")}`,
      [{ choices: DOT_COLORS.map((each) => ({ value: each, text: t(`customapi.color.${each}`) })) }],
      color,
      pick,
      `${focusKey}${key} customapi.color`,
    ),
  ];
  const texts = el(
    "datalist",
    { attrs: { id: newId() } },
    ...missing(display).map((text) => el("option", { attrs: { value: text } })),
  );
  const rows = display.colors.map(({ text, color }, index) => {
    const update = (changes: Partial<TextColor>, redraw: boolean): void =>
      change(
        ({ colors }) => ({
          colors: colors.map((each, at) => (at === index ? { ...each, ...changes } : each)),
        }),
        redraw,
      );
    const label = t("customapi.colorText");
    const input = textField({
      label: `${label} ${index + 1}`,
      value: text,
      maxLength: CUSTOMAPI_KEY_MAX_LENGTH,
      placeholder: label,
      focusKey: `${focusKey}color${index} customapi.colorText`,
      onInput: (typed) => update({ text: typed }, false),
    });
    input.setAttribute("list", texts.id);
    return el(
      "li",
      { class: "capi-color" },
      input,
      ...colorPicker(text || label, color, `color${index}`, (picked) => update({ color: picked }, true)),
      signButton(
        "×",
        t("customapi.removeField", { name: text || label }),
        () => change(({ colors }) => ({ colors: colors.filter((_, at) => at !== index) }), true),
        `${focusKey}color${index} remove`,
      ),
    );
  });
  const others = t("customapi.colorOther");
  const list = el(
    "ul",
    { class: "capi-colors" },
    ...rows,
    el(
      "li",
      { class: "capi-color" },
      el("span", { class: "field-label", text: others }),
      ...colorPicker(others, display.other, "other", (other) => change(() => ({ other }), true)),
    ),
  );
  const add = button(
    t("customapi.colorAdd"),
    // The next text of the sample saves typing it.
    () => change((latest) => ({ colors: withColor(latest.colors, missing(latest)[0] ?? "") }), true),
    { class: "capi-add", attrs: { "data-focus": `${focusKey}addColor` } },
  );
  // Not hidden: the focus would be lost with it.
  add.disabled = display.colors.length >= CUSTOMAPI_MAX_COLORS;
  const shown = labelledDropdown(
    t("customapi.colorShow"),
    [
      {
        choices: [
          { value: "dot", text: t("customapi.colorDot") },
          { value: "text", text: t("customapi.colorDotText") },
        ],
      },
    ],
    display.withText === true ? "text" : "dot",
    (pick) => change(() => ({ withText: pick === "text" ? true : undefined }), true),
    `${focusKey}customapi.colorShow`,
  );
  return [el("div", { class: "capi-wide" }, list, add, texts), shown];
}

/**
 * The controls only some looks have.
 * @param editing the display
 * @returns the controls, none for a look without any
 */
export function detailControls(editing: DisplayEditing): HTMLElement[] {
  const { display } = editing;
  if (display.kind === "number") return numberControls(display, editing);
  if (display.kind === "boolean") return historyControl(editing);
  if (display.kind !== "text" && display.kind !== "status" && display.kind !== "colors") return [];
  const pattern = labelledText(
    {
      label: t("customapi.pattern"),
      value: patternOf(display).pattern ?? "",
      maxLength: CUSTOMAPI_KEY_MAX_LENGTH,
      focusKey: `${editing.focusKey}customapi.pattern`,
      onInput: (typed) => {
        const latest = editing.latest();
        if (latest.kind !== "text" && latest.kind !== "status" && latest.kind !== "colors") return;
        editing.onChange({ ...latest, pattern: typed === "" ? undefined : typed }, false);
      },
    },
    ["customapi.patternInfo"],
  );
  pattern.classList.add("capi-wide");
  if (display.kind === "text") return [pattern];
  if (display.kind === "colors")
    return [pattern, ...colorControls(display, editing), ...historyControl(editing)];
  return [
    pattern,
    labelledText({
      label: t("customapi.goodText"),
      value: display.good,
      maxLength: CUSTOMAPI_KEY_MAX_LENGTH,
      focusKey: `${editing.focusKey}customapi.goodText`,
      onInput: (good) => {
        const latest = editing.latest();
        editing.onChange({ kind: "status", good, ...patternOf(latest), ...historyOf(latest) }, false);
      },
    }),
    ...historyControl(editing),
  ];
}
