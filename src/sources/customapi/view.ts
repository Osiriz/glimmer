/** What the Custom API card writes. Without zod, because the card page bundles this file. */

import { formatClock, PLACEHOLDER } from "../../sourcekit/format";
import type { UsageLevel } from "../../sourcekit/format";
import type { CardData, CustomapiData, DotTone, GraphReading, Reading } from "./model";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** A graph; the lines are in {@link PLOT_VIEWBOX}. */
export interface GraphView {
  readonly line: string;
  readonly axis: readonly [string, string, string];
}

/** A value on the card. */
export interface ValueView {
  readonly text: string;
  readonly level: UsageLevel;
  readonly dot: DotTone | null;
  /** The length of the bar in percent, null without one. */
  readonly fill: number | null;
  readonly graph: GraphView | null;
  /** A text of the API: it may be long and is broken into lines. */
  readonly prose: boolean;
}

/** A value with its name. */
export interface FieldView extends ValueView {
  readonly label: string;
}

/** A card with single values. */
export interface ValuesView {
  readonly type: "values";
  readonly title: string;
  readonly fields: readonly FieldView[];
}

/** A card with one row per entry of a list. */
export interface ListView {
  readonly type: "list";
  readonly title: string;
  /** All entries, also those without a row. */
  readonly total: number;
  readonly rows: readonly FieldView[];
  /** Whether the rows have a bar. */
  readonly bars: boolean;
  /** Said instead of the rows when there are none. */
  readonly note: string;
}
export type CardView = ValuesView | ListView;

/** The whole page. */
export interface PageView {
  readonly title: string;
  readonly badge: string;
  readonly stale: boolean;
  readonly cards: readonly CardView[];
}

/** The view box of a graph: thousandths of its width and height, with room for the line at the edges. */
export const PLOT_VIEWBOX = "0 -20 1000 1040";
/** The middle line and the finer lines at a quarter and three quarters. */
export const PLOT_MIDLINE = "M0 500H1000";
export const PLOT_GRID = "M0 250H1000M0 750H1000";

/** What a value without anything special is. */
const PLAIN: ValueView = {
  text: PLACEHOLDER,
  level: "normal",
  dot: null,
  fill: null,
  graph: null,
  prose: false,
};

/**
 * A number with its unit.
 * @param text the number
 * @param unit the unit
 * @returns for example "2.84 kW", "76%" or "21.5°C"
 */
export function withUnit(text: string, unit: string): string {
  if (unit === "") return text;
  return /^[%°]/.test(unit) ? text + unit : `${text} ${unit}`;
}

/**
 * How far a moment is away, in its largest unit.
 * @param at the moment
 * @param now the present
 * @returns for example "just now", "3 h ago" or "in 2 d"
 */
export function relativeText(at: number, now: number): string {
  const distance = Math.abs(now - at);
  if (distance < MINUTE_MS) return "just now";
  const text =
    distance < HOUR_MS
      ? `${Math.floor(distance / MINUTE_MS)} min`
      : distance < DAY_MS
        ? `${Math.floor(distance / HOUR_MS)} h`
        : `${Math.floor(distance / DAY_MS)} d`;
  return at > now ? `in ${text}` : `${text} ago`;
}

/**
 * The line of a graph.
 * @param runs the points, divided at the gaps
 * @returns the path data; a single point is drawn as a dot
 */
function linePath(runs: GraphReading["runs"]): string {
  return runs
    .map((run) => {
      const line = run.map(([x, y], index) => `${index === 0 ? "M" : "L"}${x} ${1000 - y}`).join("");
      return run.length === 1 ? `${line}h0` : line;
    })
    .join("");
}

/**
 * A value as the card writes it.
 * @param reading the value
 * @param now the present
 * @returns its texts
 */
export function valueView(reading: Reading, now: number): ValueView {
  switch (reading.kind) {
    case "text":
      return { ...PLAIN, text: reading.text, prose: true };
    case "dot":
      return { ...PLAIN, text: reading.text, dot: reading.tone };
    case "time": {
      const { at, show } = reading;
      if (at === null) return PLAIN;
      if (show === "relative") return { ...PLAIN, text: relativeText(at, now) };
      if (show === "clock") return { ...PLAIN, text: formatClock(at) };
      const options = { day: "numeric", month: "short", year: "numeric" } as const;
      return { ...PLAIN, text: new Date(at).toLocaleDateString("en-GB", options) };
    }
    default: {
      const view = { ...PLAIN, text: withUnit(reading.text, reading.unit), level: reading.level };
      if (reading.kind === "bar") return { ...view, fill: reading.fill };
      if (reading.kind === "figure") return view;
      return { ...view, graph: { line: linePath(reading.runs), axis: reading.axis } };
    }
  }
}

/**
 * A card as it is written.
 * @param card the card
 * @param now the present
 * @returns its texts
 */
function cardView(card: CardData, now: number): CardView {
  if (card.type === "values") {
    const fields = card.fields.map(({ label, reading }) => ({
      ...valueView(reading, now),
      // The name of a graph also says how much time it shows.
      label:
        reading.kind === "graph" ? [label, reading.span].filter((part) => part !== "").join(" · ") : label,
    }));
    return { type: "values", title: card.title, fields };
  }
  const rows = card.rows.map(({ label, reading }) => ({
    ...(reading === null ? { ...PLAIN, text: "" } : valueView(reading, now)),
    label,
  }));
  return {
    type: "list",
    title: card.title,
    total: card.total ?? 0,
    rows,
    bars: rows.some(({ fill }) => fill !== null),
    note: card.total === null ? "No list in the answer" : rows.length === 0 ? "No entries" : "",
  };
}

/**
 * The page.
 * @param data the values
 * @param now the present
 * @returns its texts
 */
export function pageView(data: CustomapiData, now: number): PageView {
  return {
    title: data.title,
    badge: data.stale ? "Stale" : "Live",
    stale: data.stale,
    cards: data.cards.map((card) => cardView(card, now)),
  };
}
