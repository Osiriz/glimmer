/** Makes the content of the card from the answer, the setup and the history of the graphs. */

import { clampPercent, formatInteger, PLACEHOLDER } from "../../sourcekit/format";
import type { DataValue } from "./answer";
import { BAR_MAX, BAR_MIN, CUSTOMAPI_MAX_ROWS, CUSTOMAPI_TEXT_MAX_LENGTH, isFilledLook } from "./constants";
import type {
  CustomapiData,
  CustomapiSetup,
  Display,
  DotTone,
  EntriesDisplay,
  EntriesReading,
  Field,
  HistoryTrack,
  NumberDisplay,
  Path,
  Reading,
  ValueDisplay,
  ValueReading,
} from "./model";
import { calculate, endsOf, entriesIn, goesByTime, isListAnswer, selected } from "./entries";
import type { BarEnds } from "./entries";
import { axisOf, durationText, figureOf, levelOf, scaled } from "./numbers";
import { entriesOf, scalarText, valueAt } from "./paths";
import { extracted, plainMatch } from "./pattern";
import type { MatchRunner } from "./pattern";
import { booleanOf, numberOf, timeOf } from "./values";
import type { CustomapiHistory, HistoryPoint } from "./history";

/** A larger number is taken for unknown: with it, the axis of a graph could leave the range of numbers. */
const LARGEST = 1e300;

/**
 * A text of the answer in one line.
 * @param value the value
 * @param pattern the expression that takes a part out of it, undefined for the whole text
 * @param match runs the expression
 * @returns the text, cut at the limit of the card; the placeholder when there is none
 */
export function lineOf(
  value: DataValue | undefined,
  pattern: string | undefined = undefined,
  match: MatchRunner = plainMatch,
): string {
  const text = extracted(scalarText(value) ?? "", pattern, match)
    .slice(0, CUSTOMAPI_TEXT_MAX_LENGTH * 4)
    .replace(/[\s\p{Cc}]+/gu, " ")
    .trim()
    .slice(0, CUSTOMAPI_TEXT_MAX_LENGTH);
  // A cut must not leave half a character (an emoji) at the end.
  return text.replace(/[\ud800-\udbff]$/, "") || PLACEHOLDER;
}

/**
 * A number of the answer in the unit of its limits.
 * @param value the value; the one that stands for "not known" is none
 * @param display how it is shown
 * @returns the number, null when it is none
 */
function scaledNumber(value: DataValue | undefined, display: NumberDisplay): number | null {
  const number = numberOf(value);
  const result = number === null || number === display.unknown ? null : scaled(number, display.format);
  return result !== null && Math.abs(result) <= LARGEST ? result : null;
}

/**
 * A place in a graph.
 * @param share the place as a share of the width or the height
 * @returns the place in thousandths, inside the graph
 */
function thousandths(share: number): number {
  return Math.round(Math.min(1, Math.max(0, share)) * 1000);
}

/** What a graph is made of. */
interface GraphSource {
  readonly history: CustomapiHistory;
  /** The value or list, whose key finds its numbers in the history. */
  readonly field: Field;
  readonly now: number;
}

/**
 * How full a bar is.
 * @param number the number, null when it is not known
 * @param from the number of an empty bar
 * @param to the number of a full one
 * @returns the percentage; with limits that leave nothing between them the bar is empty or full
 */
function barFill(number: number | null, from: number, to: number): number {
  if (number === null) return 0;
  if (to <= from) return number > from ? 100 : 0;
  return Math.round(clampPercent(((number - from) / (to - from)) * 100) * 10) / 10;
}

/**
 * Whether all values lie beyond the same end of their bar or axis, which then shows nothing whatever they do.
 * @param values the values of the answer: one, or those of the entries of a list
 * @param display how they are shown
 * @param inList whether an end that is not typed follows the values
 * @returns the end they are beyond and the number of that end; null otherwise, and without a number, a bar or an axis
 */
export function beyondEnds(
  values: readonly (DataValue | undefined)[],
  display: Display,
  inList = false,
): { readonly end: "low" | "high"; readonly limit: number } | null {
  if (display.kind !== "number" || display.show === "figure") return null;
  const numbers = values.map((value) => scaledNumber(value, display)).filter((number) => number !== null);
  if (numbers.length === 0) return null;
  const isFixed = isFilledLook(display.show) && !inList;
  const from = display.min ?? (isFixed ? BAR_MIN : -Infinity);
  const to = display.max ?? (isFixed ? BAR_MAX : Infinity);
  if (numbers.every((number) => number < from)) return { end: "low", limit: from };
  return numbers.every((number) => number > to) ? { end: "high", limit: to } : null;
}

/**
 * The lower end of the axis of bars and areas, which start at 0: from anywhere else, small differences would look large.
 * @param numbers the known numbers
 * @param display how they are shown
 * @returns the number, null when the axis has to follow the values, because one of them is below 0
 */
function filledFrom(numbers: readonly number[], display: NumberDisplay): number | null {
  const { min, max } = display;
  if (min !== null) return min;
  return numbers.some((number) => number < 0) || (max !== null && max <= 0) ? null : 0;
}

/**
 * A graph on the card.
 * @param display how it is shown
 * @param figure the current number and its unit
 * @param graph where its history is
 * @returns the reading
 */
function graphReading(
  display: NumberDisplay,
  figure: Pick<Extract<ValueReading, { kind: "graph" }>, "text" | "unit" | "level">,
  graph: GraphSource,
): ValueReading {
  const { history, field, now } = graph;
  // Points that are older than the graph (nothing was asked since) would be drawn on its left edge.
  const oldest = now - history.spanMs;
  const runs = history
    .runs(seriesKey(field))
    .map((run) =>
      run.flatMap((point) => {
        const height = point.at < oldest ? null : scaledNumber(point.value, display);
        return height === null ? [] : [{ at: point.at, value: height }];
      }),
    )
    .filter((run) => run.length > 0);
  const filled = display.show === "area";
  const numbers = runs.flat().map((point) => point.value);
  const from = filled ? filledFrom(numbers, display) : display.min;
  const axis = axisOf(numbers, display.format, from, display.max);
  return {
    kind: "graph",
    ...figure,
    runs: runs.map((run) =>
      run.map(({ at, value: height }) => [
        thousandths(1 - (now - at) / history.spanMs),
        thousandths((height - axis.bottom) / (axis.top - axis.bottom)),
      ]),
    ),
    filled,
    axis: axis.labels,
    span: durationText(history.spanMs / 1000),
  };
}

/**
 * What was read of a value within the time that is shown.
 * @param graph where the history is
 * @returns the points, oldest first
 */
const pointsOf = (graph: GraphSource): readonly HistoryPoint[] =>
  graph.history.points(seriesKey(graph.field)).filter(({ at }) => at >= graph.now - graph.history.spanMs);

/**
 * The history of a value for its strip.
 * @param graph where the history is
 * @param pointOf the height and the mark of a value
 * @returns the history as the card carries it
 */
function trackOf(
  graph: GraphSource,
  pointOf: (value: HistoryPoint["value"]) => readonly [number | null, HistoryTrack["points"][number][2]],
): HistoryTrack {
  const points = pointsOf(graph).map(({ at, value }): HistoryTrack["points"][number] => [
    at,
    ...pointOf(value),
  ]);
  return { points, end: graph.now, spanMs: graph.history.spanMs };
}

/**
 * A number with a bar for each part of the time.
 * @param display how it is shown
 * @param figure the current number and its unit
 * @param graph where its history is
 * @returns the reading
 */
function historyReading(
  display: NumberDisplay,
  figure: Pick<Extract<ValueReading, { kind: "history" }>, "text" | "unit" | "level">,
  graph: GraphSource,
): ValueReading {
  const numbers = pointsOf(graph)
    .map(({ value }) => scaledNumber(value, display))
    .filter((number) => number !== null);
  const axis = axisOf(numbers, display.format, filledFrom(numbers, display), display.max);
  const track = trackOf(graph, (value) => {
    const number = scaledNumber(value, display);
    if (number === null) return [null, "unknown"];
    return [thousandths((number - axis.bottom) / (axis.top - axis.bottom)), levelOf(number, display.alert)];
  });
  return { kind: "history", ...figure, track, axis: axis.labels, span: durationText(track.spanMs / 1000) };
}

/**
 * Whether a number is drawn over time.
 * @param display how it is shown
 * @returns true for a look that needs a history
 */
const isOverTime = (display: NumberDisplay): boolean =>
  display.show !== "figure" && !isFilledLook(display.show);

/**
 * A number on the card.
 * @param value the value of the answer
 * @param display how it is shown
 * @param ends the ends of a bar without limits of its own
 * @param graph where its history is; null in a list, which has no graphs
 * @returns the reading
 */
function numberReading(
  value: DataValue | undefined,
  display: NumberDisplay,
  ends: BarEnds,
  graph: GraphSource | null,
): ValueReading {
  const { format, min, max, alert } = display;
  const number = scaledNumber(value, display);
  const figure = { ...figureOf(number, format), level: levelOf(number, alert) };
  if (display.show === "figure") return { kind: "figure", ...figure };
  if (isOverTime(display) && graph !== null) {
    return display.show === "history"
      ? historyReading(display, figure, graph)
      : graphReading(display, figure, graph);
  }
  // A list has no history and no room for rings: a bar is the nearest to both.
  const fill = barFill(number, min ?? ends.from, max ?? ends.to);
  const isRing = display.show === "ring" && graph !== null;
  return {
    kind: "bar",
    ...figure,
    fill,
    look: isRing ? "ring" : display.show === "segments" ? "segments" : "bar",
  };
}

/** A value that is a state: a yes or no, or a text with a dot or as one. */
type StateDisplay = Extract<ValueDisplay, { kind: "boolean" | "status" | "colors" }>;

/**
 * The state of a value.
 * @param value the value of the answer
 * @param display how it is shown
 * @param match runs the expressions of texts
 * @returns the colour of its dot and its text, empty for a dot alone
 */
function stateOf(
  value: DataValue | undefined,
  display: StateDisplay,
  match: MatchRunner,
): { readonly tone: DotTone; readonly text: string } {
  if (display.kind === "boolean") {
    const state = booleanOf(value);
    if (state === null) return { tone: "unknown", text: "" };
    if (display.meaning === "neutral") return { tone: state ? "on" : "off", text: "" };
    return { tone: state === (display.meaning === "good") ? "good" : "bad", text: "" };
  }
  const text = lineOf(value, display.pattern, match);
  const isNamed = display.kind === "status" || display.withText === true;
  if (text === PLACEHOLDER) return { tone: "unknown", text: isNamed ? text : "" };
  // Cleaned like the text of the answer, or two spaces in it could never match.
  const isText = (wanted: string): boolean => text.toLowerCase() === lineOf(wanted).toLowerCase();
  if (display.kind === "colors") {
    const tone = display.colors.find((each) => isText(each.text))?.color ?? display.other;
    return { tone, text: isNamed ? text : "" };
  }
  return { tone: isText(display.good) ? "good" : "bad", text };
}

/**
 * A single value on the card.
 * @param value the value of the answer, undefined when it has none
 * @param display how it is shown
 * @param ends the ends of a bar without limits of its own
 * @param graph where the history of a graph is, null in a list
 * @param match runs the expressions of texts
 * @returns the reading; a value that does not fit the display is shown as unknown
 */
function valueReading(
  value: DataValue | undefined,
  display: ValueDisplay,
  ends: BarEnds,
  graph: GraphSource | null,
  match: MatchRunner,
): ValueReading {
  switch (display.kind) {
    case "number":
      return numberReading(value, display, ends, graph);
    case "boolean":
    case "status":
    case "colors": {
      const state = stateOf(value, display, match);
      if (display.history !== true || graph === null) return { kind: "dot", ...state };
      // Only states are stored below the key of a state.
      const track = trackOf(graph, (before) => [null, before as DotTone]);
      return { kind: "states", ...state, track, span: durationText(track.spanMs / 1000) };
    }
    case "time":
      return { kind: "time", show: display.show, at: timeOf(value) };
    case "count": {
      const count = entriesOf(value)?.length;
      return {
        kind: "figure",
        text: count === undefined ? PLACEHOLDER : formatInteger(count),
        unit: "",
        level: "normal",
      };
    }
    case "text":
      return { kind: "text", text: lineOf(value, display.pattern, match) };
  }
}

/** The ends of a bar beside which there is no other. */
const USUAL_ENDS: BarEnds = { from: BAR_MIN, to: BAR_MAX };

/**
 * Whether a number is a percentage.
 * @param format how it is written
 * @returns true for a plain number with the unit %
 */
const isPercent = (format: NumberDisplay["format"]): boolean =>
  format.type === "plain" && format.unit.trim() === "%";

/**
 * The automatic ends of a bar of a list. A percentage ends at 100 at least: the largest value must not look like all.
 * @param ends the ends that follow the values, in the unit of the figure
 * @param format how the number is written
 * @returns the ends
 */
function listEnds(ends: BarEnds, format: NumberDisplay["format"]): BarEnds {
  if (!isPercent(format)) return ends;
  return { from: ends.from, to: Math.max(100, ends.to) };
}

/** The columns of a list: which attribute they show, and how high each of them is. */
interface Chart {
  readonly cell: number;
  readonly axis: readonly [string, string, string];
  readonly fillOf: (value: DataValue | undefined) => number;
}

/**
 * The columns of a list. Their axis follows the entries that are shown, because its labels tell what it goes by.
 * @param entries the entries that are shown
 * @param display how the list is shown
 * @returns the columns, null for another look and without an attribute that is a number
 */
function chartOf(entries: readonly DataValue[], display: EntriesDisplay): Chart | null {
  const cell = display.columns.findIndex((column) => column.display.kind === "number");
  const column = display.columns[cell];
  if (display.show !== "chart" || column?.display.kind !== "number") return null;
  const { path, display: shown } = column;
  const numbers = entries
    .map((entry) => scaledNumber(valueAt(entry, path), shown))
    .filter((number) => number !== null);
  const isPart = isPercent(shown.format) && numbers.every((number) => number <= 100);
  const axis = axisOf(numbers, shown.format, filledFrom(numbers, shown), shown.max ?? (isPart ? 100 : null));
  return {
    cell,
    axis: axis.labels,
    fillOf: (value) => barFill(scaledNumber(value, shown), axis.bottom, axis.top),
  };
}

/**
 * A list on the card: a name and some attributes per entry.
 * @param value the list
 * @param display how it is shown
 * @param show as a table, as boxes or as columns
 * @param now the present
 * @param match runs the expressions of texts
 * @returns the reading
 */
function entriesReading(
  value: DataValue | undefined,
  display: EntriesDisplay,
  show: EntriesReading["show"],
  now: number,
  match: MatchRunner,
): EntriesReading {
  const all = entriesIn(value, display.form);
  const every = all ?? [];
  const entries = selected(every, display, now);
  const columns = display.columns.map(({ label, path, display: shown }) => {
    // Measured by every entry, so that a bar does not change its length with the conditions.
    const numbers =
      shown.kind === "number" && shown.show !== "figure"
        ? every.map((entry) => scaledNumber(valueAt(entry, path), shown))
        : [];
    const measured = endsOf(numbers.filter((number) => number !== null));
    return {
      label,
      path,
      shown,
      ends: shown.kind === "number" ? listEnds(measured, shown.format) : measured,
    };
  });
  const { name } = display;
  // An entry needs a name to be told apart.
  const naming: ValueDisplay =
    name.display.kind === "colors" ? { ...name.display, withText: true } : name.display;
  const carried = entries.slice(0, CUSTOMAPI_MAX_ROWS);
  const chart = chartOf(carried, display);
  return {
    kind: "entries",
    show,
    chart: chart && { cell: chart.cell, axis: [...chart.axis] },
    labels: columns.map(({ label }) => label),
    total: all === null ? null : entries.length,
    rows: carried.map((entry) => ({
      name: valueReading(valueAt(entry, name.path), naming, USUAL_ENDS, null, match),
      cells: columns.map(({ path, shown, ends }, index): ValueReading => {
        const own = valueAt(entry, path);
        const reading = valueReading(own, shown, ends, null, match);
        if (chart?.cell !== index || !("level" in reading)) return reading;
        const { text, unit, level } = reading;
        return { kind: "bar", text, unit, level, fill: chart.fillOf(own), look: "bar" };
      }),
    })),
  };
}

/**
 * Whether a value is shown as a state.
 * @param display how it is shown
 * @returns true for a yes or no and for a text with a dot or as one
 */
const isState = (display: Display): display is StateDisplay =>
  display.kind === "boolean" || display.kind === "status" || display.kind === "colors";

/**
 * The key of a graph in the history: what its values are, not how they are drawn.
 * @param field the value
 * @returns the key
 */
function seriesKey(field: Field): string {
  const { path, display } = field;
  // A state is stored as it was understood, so it starts anew when that changes.
  if (isState(display)) return JSON.stringify([path, display]);
  if (display.kind !== "entries") return JSON.stringify(path);
  const { form, filters, fn, of, number, columns } = display;
  // A number that stands for "not known" is left out of the calculation.
  const unknown = columns.map((column) => [
    column.path,
    column.display.kind === "number" && column.display.unknown,
  ]);
  return JSON.stringify([path, form, filters, fn, of, number.unknown, unknown]);
}

/**
 * What a graph gets from an answer.
 * @param field the value
 * @param data the answer
 * @param at when it was read
 * @param match runs the expressions of texts
 * @returns the number, null when it is missing, or the state
 */
function seriesValue(field: Field, data: DataValue, at: number, match: MatchRunner): HistoryPoint["value"] {
  const { path, display } = field;
  const value = valueAt(data, path);
  if (isState(display)) return stateOf(value, display, match).tone;
  return display.kind === "entries" ? calculate(value, display, at).number : numberOf(value);
}

/**
 * A field on the card.
 * @param field the field
 * @param data the answer
 * @param history the history of the graphs
 * @param now the right end of the graphs
 * @param match runs the expressions of texts
 * @returns the reading
 */
function readingOf(
  field: Field,
  data: DataValue,
  history: CustomapiHistory,
  now: number,
  match: MatchRunner,
): Reading {
  const { path, display } = field;
  const value = valueAt(data, path);
  const graph: GraphSource = { history, field, now };
  if (display.kind !== "entries") return valueReading(value, display, USUAL_ENDS, graph, match);
  if (display.show !== "single") return entriesReading(value, display, display.show, now, match);
  const { number, ends } = calculate(value, display, now);
  // What stands for "not known" is so in an entry: the result can be that number.
  const shown: NumberDisplay = { ...display.number, unknown: null };
  // A negative factor turns the ends round.
  const ordered = [ends.from, ends.to].map((end) => scaled(end, shown.format));
  const measured = { from: Math.min(...ordered), to: Math.max(...ordered) };
  // A count and a sum have ends of their own, which are not percentages of the values.
  const isValue = display.fn !== "count" && display.fn !== "sum";
  return numberReading(number, shown, isValue ? listEnds(measured, shown.format) : measured, graph);
}

/**
 * All fields of the cards.
 * @param setup what the source shows
 * @returns the values and lists, in order
 */
const fieldsOf = (setup: CustomapiSetup): readonly Field[] => setup.cards.flatMap((card) => card.fields);

/**
 * The fields that are drawn over time, by their keys: two graphs can show the same value.
 * @param setup what the source shows
 * @returns the fields
 */
function graphFields(setup: CustomapiSetup): ReadonlyMap<string, Field> {
  const fields = fieldsOf(setup).filter(({ display }) => {
    if (isState(display)) return display.history === true;
    const number = display.kind === "entries" && display.show === "single" ? display.number : display;
    return number.kind === "number" && isOverTime(number);
  });
  return new Map(fields.map((field) => [seriesKey(field), field]));
}

/**
 * Whether a path still leads somewhere in an answer. Nothing behind an empty list or a null is expected to be there.
 * @param data the answer
 * @param path the path
 * @returns false when the answer no longer has it
 */
function reaches(data: DataValue, path: Path): boolean {
  let end = path.length;
  let value = valueAt(data, path);
  // Back to the last step the answer still has; the answer itself is always there.
  while (value === undefined) {
    end -= 1;
    value = valueAt(data, path.slice(0, end));
  }
  return end === path.length || value === null || (Array.isArray(value) && value.length === 0);
}

/**
 * Whether an answer has anything of what was picked. An error reported with status 200 has nothing of it.
 * @param setup what the source shows
 * @param data the answer
 * @returns false when no value of the cards is in it
 */
export function hasPickedValues(setup: CustomapiSetup, data: DataValue): boolean {
  return fieldsOf(setup).some(({ path, display }) =>
    // The answer itself is always there, so a list made of it has to be looked at.
    path.length === 0 && display.kind === "entries" ? isListAnswer(data, display) : reaches(data, path),
  );
}

/**
 * Whether the cards can change without a new answer.
 * @param setup what the source shows
 * @returns true when a list picks its entries by the time
 */
export function changesWithTime(setup: CustomapiSetup): boolean {
  return fieldsOf(setup).some(({ display }) => display.kind === "entries" && goesByTime(display));
}

/**
 * Give every graph without a value the one of an answer that was read before (the graph was added since).
 * @param history the history
 * @param setup what the source shows
 * @param data the answer
 * @param at when it was read
 * @param match runs the expressions of texts
 */
export function seedGraphs(
  history: CustomapiHistory,
  setup: CustomapiSetup,
  data: DataValue,
  at: number,
  match: MatchRunner = plainMatch,
): void {
  for (const [key, field] of graphFields(setup)) {
    if (!history.has(key)) history.add(key, at, seriesValue(field, data, at, match));
  }
}

/**
 * Add the values of an answer to the history of the graphs.
 * @param history the history
 * @param setup what the source shows
 * @param data the answer
 * @param at when it was read
 * @param match runs the expressions of texts
 */
export function recordGraphs(
  history: CustomapiHistory,
  setup: CustomapiSetup,
  data: DataValue,
  at: number,
  match: MatchRunner = plainMatch,
): void {
  const fields = graphFields(setup);
  history.keep([...fields.keys()]);
  for (const [key, field] of fields) history.add(key, at, seriesValue(field, data, at, match));
}

/**
 * The content of the card.
 * @param setup what the source shows
 * @param data the answer
 * @param history the history of the graphs
 * @param now the right end of the graphs
 * @param stale whether the answer is from an earlier request
 * @param match runs the expressions of texts
 * @returns the content
 */
export function buildBody(
  setup: CustomapiSetup,
  data: DataValue,
  history: CustomapiHistory,
  now: number,
  stale: boolean,
  match: MatchRunner = plainMatch,
): CustomapiData {
  return {
    kind: "data",
    title: setup.title,
    stale,
    columns: setup.columns,
    cards: setup.cards.map((card) => ({
      title: card.title,
      wide: card.wide,
      fields: card.fields.map((field) => ({
        label: field.label,
        size: field.size,
        reading: readingOf(field, data, history, now, match),
      })),
    })),
  };
}
