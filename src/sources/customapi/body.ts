/** Makes the content of the card from the answer, the setup and the history of the graphs. */

import { clampPercent, formatInteger, PLACEHOLDER } from "../../sourcekit/format";
import type { DataValue } from "./answer";
import { CUSTOMAPI_MAX_ROWS, CUSTOMAPI_TEXT_MAX_LENGTH } from "./model";
import type {
  CardData,
  CustomapiData,
  CustomapiSetup,
  Display,
  Field,
  ListSetup,
  Path,
  Reading,
} from "./model";
import { axisOf, durationText, figureOf, levelOf, scaled } from "./numbers";
import { entriesOf, scalarText, valueAt } from "./paths";
import { booleanOf, numberOf, timeOf } from "./values";
import type { CustomapiHistory } from "./history";

type NumberDisplay = Extract<Display, { kind: "number" }>;

/** The ends of a bar without limits of its own. */
export const BAR_MIN = 0;
export const BAR_MAX = 100;
/** A larger number is taken for unknown: with it, the axis of a graph could leave the range of numbers. */
const LARGEST = 1e300;

/**
 * A text of the answer in one line.
 * @param value the value
 * @returns the text, cut at the limit of the card; the placeholder when there is none
 */
function lineOf(value: DataValue | undefined): string {
  const text = (scalarText(value) ?? "")
    .slice(0, CUSTOMAPI_TEXT_MAX_LENGTH * 4)
    .replace(/[\s\p{Cc}]+/gu, " ")
    .trim()
    .slice(0, CUSTOMAPI_TEXT_MAX_LENGTH);
  // A cut must not leave half a character (an emoji) at the end.
  return text.replace(/[\ud800-\udbff]$/, "") || PLACEHOLDER;
}

/**
 * A number of the answer in the unit of its limits.
 * @param value the value
 * @param display how it is shown
 * @returns the number, null when it is none
 */
function scaledNumber(value: DataValue | undefined, display: NumberDisplay): number | null {
  const number = numberOf(value);
  const result = number === null ? null : scaled(number, display.format);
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
  readonly path: Path;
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
 * Whether a value lies outside of its bar, which is then empty or full whatever the value does.
 * @param value the value of the answer
 * @param display how it is shown
 * @returns the end it is beyond and the number of that end; null inside of the bar, without a number or a bar
 */
export function beyondBar(
  value: DataValue | undefined,
  display: Display,
): { readonly end: "empty" | "full"; readonly limit: number } | null {
  if (display.kind !== "number" || display.show !== "bar") return null;
  const number = scaledNumber(value, display);
  const from = display.min ?? BAR_MIN;
  const to = display.max ?? BAR_MAX;
  if (number === null) return null;
  if (number < from) return { end: "empty", limit: from };
  return number > to ? { end: "full", limit: to } : null;
}

/**
 * A number on the card.
 * @param value the value of the answer
 * @param display how it is shown
 * @param graph where its history is; null in a list, which has no graphs
 * @returns the reading
 */
function numberReading(
  value: DataValue | undefined,
  display: NumberDisplay,
  graph: GraphSource | null,
): Reading {
  const { format, min, max, alert } = display;
  const number = scaledNumber(value, display);
  const figure = { ...figureOf(number, format), level: levelOf(number, alert) };
  if (display.show === "graph" && graph !== null) {
    const { history, now } = graph;
    // Points that are older than the graph (nothing was asked since) would be drawn on its left edge.
    const oldest = now - history.spanMs;
    const runs = history
      .runs(graph.path)
      .map((run) =>
        run.flatMap((point) => {
          const height = point.at < oldest ? null : scaledNumber(point.value, display);
          return height === null ? [] : [{ at: point.at, value: height }];
        }),
      )
      .filter((run) => run.length > 0);
    const axis = axisOf(
      runs.flat().map((point) => point.value),
      format,
      min,
      max,
    );
    return {
      kind: "graph",
      ...figure,
      runs: runs.map((run) =>
        run.map(({ at, value: height }) => [
          thousandths(1 - (now - at) / history.spanMs),
          thousandths((height - axis.bottom) / (axis.top - axis.bottom)),
        ]),
      ),
      axis: axis.labels,
      span: durationText(history.spanMs / 1000),
    };
  }
  switch (display.show) {
    case "figure":
      return { kind: "figure", ...figure };
    // A list has no graphs: a bar is the nearest to it.
    case "graph":
    case "bar":
      return { kind: "bar", ...figure, fill: barFill(number, min ?? BAR_MIN, max ?? BAR_MAX) };
  }
}

/**
 * A value on the card.
 * @param value the value of the answer, undefined when it has none
 * @param display how it is shown
 * @param graph where the history of a graph is, null in a list
 * @returns the reading; a value that does not fit the display is shown as unknown
 */
function readingOf(value: DataValue | undefined, display: Display, graph: GraphSource | null): Reading {
  switch (display.kind) {
    case "number":
      return numberReading(value, display, graph);
    case "boolean": {
      const state = booleanOf(value);
      if (state === null) return { kind: "dot", tone: "unknown", text: "" };
      if (display.meaning === "neutral") return { kind: "dot", tone: state ? "on" : "off", text: "" };
      return { kind: "dot", tone: state === (display.meaning === "good") ? "good" : "bad", text: "" };
    }
    case "status": {
      const text = lineOf(value);
      if (text === PLACEHOLDER) return { kind: "dot", tone: "unknown", text };
      // Cleaned like the text of the answer, or two spaces in it could never match.
      const isGood = text.toLowerCase() === lineOf(display.good).toLowerCase();
      return { kind: "dot", tone: isGood ? "good" : "bad", text };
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
      return { kind: "text", text: lineOf(value) };
  }
}

/**
 * A card with one row per entry of a list.
 * @param setup the setup of the card
 * @param data the answer
 * @returns the card
 */
function listCard(setup: ListSetup, data: DataValue): CardData {
  const entries = entriesOf(valueAt(data, setup.path));
  const { value } = setup;
  return {
    type: "list",
    title: setup.title,
    total: entries?.length ?? null,
    rows: (entries ?? []).slice(0, CUSTOMAPI_MAX_ROWS).map((entry) => ({
      label: lineOf(valueAt(entry, setup.name)),
      reading: value === null ? null : readingOf(valueAt(entry, value.path), value.display, null),
    })),
  };
}

/**
 * The fields that are drawn as a graph.
 * @param setup what the source shows
 * @returns the fields
 */
function graphFields(setup: CustomapiSetup): Field[] {
  return setup.cards
    .flatMap((card) => (card.type === "values" ? card.fields : []))
    .filter(({ display }) => display.kind === "number" && display.show === "graph");
}

/**
 * The paths of the graphs, each once: two graphs can show the same value.
 * @param setup what the source shows
 * @returns the paths
 */
function graphPaths(setup: CustomapiSetup): Path[] {
  return [...new Map(graphFields(setup).map(({ path }) => [JSON.stringify(path), path])).values()];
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
 * @returns false when no value and no list of the cards is in it
 */
export function hasPickedValues(setup: CustomapiSetup, data: DataValue): boolean {
  return setup.cards
    .flatMap((card) => (card.type === "list" ? [card.path] : card.fields.map(({ path }) => path)))
    .some((path) => reaches(data, path));
}

/**
 * Give every graph without a value the one of an answer that was read before (the graph was added since).
 * @param history the history
 * @param setup what the source shows
 * @param data the answer
 * @param at when it was read
 */
export function seedGraphs(
  history: CustomapiHistory,
  setup: CustomapiSetup,
  data: DataValue,
  at: number,
): void {
  for (const path of graphPaths(setup)) {
    if (!history.has(path)) history.add(path, at, numberOf(valueAt(data, path)));
  }
}

/**
 * Add the values of an answer to the history of the graphs.
 * @param history the history
 * @param setup what the source shows
 * @param data the answer
 * @param at when it was read
 */
export function recordGraphs(
  history: CustomapiHistory,
  setup: CustomapiSetup,
  data: DataValue,
  at: number,
): void {
  const paths = graphPaths(setup);
  history.keep(paths);
  for (const path of paths) history.add(path, at, numberOf(valueAt(data, path)));
}

/**
 * The content of the card.
 * @param setup what the source shows
 * @param data the answer
 * @param history the history of the graphs
 * @param now the right end of the graphs
 * @param stale whether the answer is from an earlier request
 * @returns the content
 */
export function buildBody(
  setup: CustomapiSetup,
  data: DataValue,
  history: CustomapiHistory,
  now: number,
  stale: boolean,
): CustomapiData {
  return {
    kind: "data",
    title: setup.title,
    stale,
    cards: setup.cards.map((card) =>
      card.type === "list"
        ? listCard(card, data)
        : {
            type: "values",
            title: card.title,
            fields: card.fields.map(({ label, path, display }) => ({
              label,
              reading: readingOf(valueAt(data, path), display, { history, path, now }),
            })),
          },
    ),
  };
}
