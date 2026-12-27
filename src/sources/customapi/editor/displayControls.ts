/** The controls for the look of a value: the dropdown and, below it, what only some looks have. */

import type { MessageKey } from "../../../shared/i18n/messages";
import { t } from "../../../shared/i18n/translate";
import type { DataValue } from "../answer";
import { BAR_MAX, BAR_MIN, CUSTOMAPI_KEY_MAX_LENGTH, CUSTOMAPI_UNIT_MAX_LENGTH } from "../model";
import type { NumberDisplay, ValueDisplay } from "../model";
import { limitUnit, noteLimits } from "./checks";
import { dropdown, labelled, textField } from "./dom";
import {
  FORMATS,
  formatName,
  patternOf,
  PRESENTATION_GROUPS,
  presentationOf,
  switchFormat,
  typedNumber,
  withPresentation,
} from "./presentations";
import type { FormatMemory, FormatName, Presentation } from "./presentations";

/** A display and how it is changed. */
export interface DisplayEditing {
  readonly display: ValueDisplay;
  /** @returns the display of now: typing changes it without drawing the controls anew */
  readonly latest: () => ValueDisplay;
  /** The value of the sample. */
  readonly value: DataValue | undefined;
  /**
   * Where the value stands: on a card, in the entries of a list (which have no graphs), or calculated from a list (it is
   * always a number). In and from a list, the ends of a bar follow its values.
   */
  readonly role: "single" | "column" | "calculated";
  /** The start of the keys that find a control again. */
  readonly focusKey: string;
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
        .filter((look) => role !== "column" || look !== "graph")
        .map((look) => ({ value: look, text: t(`customapi.look.${look}`) })),
    }),
  );
  return dropdown(
    t("customapi.look"),
    // A list in an entry can only be counted.
    display.kind === "count" ? [{ choices: [{ value: "count", text: t("customapi.look.count") }] }] : groups,
    presentationOf(editing.display),
    (look) => editing.onChange(withPresentation(editing.latest(), look as Presentation, editing.value), true),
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
    placeholder = "",
    info: readonly MessageKey[] = [],
    unit = "",
  ): HTMLElement => {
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
  const pick = (
    label: MessageKey,
    choices: readonly { value: string; text: string }[],
    value: string,
    apply: (value: string) => void,
  ): HTMLElement =>
    labelled(t(label), dropdown(t(label), [{ choices }], value, apply, `${editing.focusKey}${label}`));

  const { format, alert } = display;
  const limitsIn = limitUnit(format);
  const controls = [
    pick(
      "customapi.format",
      FORMATS.map((name) => ({ value: name, text: t(FORMAT_TEXTS[name]) })),
      formatName(format),
      (name) => {
        const { formats, formatKey } = editing;
        const next = switchFormat(latest.format, name as FormatName, formats.plain, formatKey);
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
      labelled(
        t("customapi.unit"),
        textField({
          label: t("customapi.unit"),
          value: format.unit,
          maxLength: CUSTOMAPI_UNIT_MAX_LENGTH,
          placeholder: "kWh",
          focusKey: `${editing.focusKey}unit`,
          onInput: (unit) => plain({ unit: unit.trim() }),
        }),
      ),
      numberField(
        "customapi.factor",
        format.factor === 1 ? null : format.factor,
        (value) => plain({ factor: value ?? 1 }),
        "1",
        ["customapi.factorInfo"],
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
    const isBar = display.show === "bar";
    const auto = t("customapi.auto");
    const usual = editing.role === "single";
    controls.push(
      numberField(
        isBar ? "customapi.barEmpty" : "customapi.axisFrom",
        display.min,
        (min) => changeLimit({ ...latest, min }),
        isBar && usual ? String(BAR_MIN) : auto,
        isBar ? [BAR_INFOS[editing.role]] : [],
        limitsIn,
      ),
      numberField(
        isBar ? "customapi.barFull" : "customapi.axisTo",
        display.max,
        (max) => changeLimit({ ...latest, max }),
        isBar && usual ? String(BAR_MAX) : auto,
        [],
        limitsIn,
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
      (when) => change({ ...latest, alert: { ...latest.alert, when: when === "below" ? "below" : "above" } }),
    ),
    numberField(
      "customapi.warn",
      alert.warn,
      (warn) => changeLimit({ ...latest, alert: { ...latest.alert, warn } }),
      "",
      [],
      limitsIn,
    ),
    numberField(
      "customapi.critical",
      alert.critical,
      (critical) => changeLimit({ ...latest, alert: { ...latest.alert, critical } }),
      "",
      [],
      limitsIn,
    ),
    numberField("customapi.unknown", display.unknown, (unknown) => change({ ...latest, unknown }), "", [
      "customapi.unknownInfo",
    ]),
  );
  return controls;
}

/**
 * The controls only some looks have.
 * @param editing the display
 * @returns the controls, none for a look without any
 */
export function detailControls(editing: DisplayEditing): HTMLElement[] {
  const { display } = editing;
  if (display.kind === "number") return numberControls(display, editing);
  if (display.kind !== "text" && display.kind !== "status") return [];
  const pattern = labelled(
    t("customapi.pattern"),
    textField({
      label: t("customapi.pattern"),
      value: patternOf(display).pattern ?? "",
      maxLength: CUSTOMAPI_KEY_MAX_LENGTH,
      focusKey: `${editing.focusKey}customapi.pattern`,
      onInput: (typed) => {
        const latest = editing.latest();
        if (latest.kind !== "text" && latest.kind !== "status") return;
        editing.onChange({ ...latest, pattern: typed === "" ? undefined : typed }, false);
      },
    }),
    ["customapi.patternInfo"],
  );
  pattern.classList.add("capi-wide");
  if (display.kind === "text") return [pattern];
  return [
    pattern,
    labelled(
      t("customapi.goodText"),
      textField({
        label: t("customapi.goodText"),
        value: display.good,
        maxLength: CUSTOMAPI_KEY_MAX_LENGTH,
        focusKey: `${editing.focusKey}customapi.goodText`,
        onInput: (good) => editing.onChange({ kind: "status", good, ...patternOf(editing.latest()) }, false),
      }),
    ),
  ];
}
