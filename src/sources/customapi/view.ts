/** What the Custom API card writes. Without zod, because the card page bundles this file. */

import { formatClock, PLACEHOLDER, relativeText } from "../../sourcekit/format";
import type { UsageLevel } from "../../sourcekit/format";
import type {
  BoardColumns,
  CardData,
  CustomapiData,
  DotTone,
  EntriesReading,
  FieldSize,
  GraphReading,
  HistoryTrack,
  ValueReading,
} from "./model";

/**
 * What is drawn for a number beside its text. How high each form is and whether it grows is in boardPlan.ts.
 * - `bar`: its length in percent
 * - `ring`: its length in percent as well, and the number in it, a long unit in a line of its own
 * - `plot`: a graph; the line and the area below it, empty for none, are in {@link PLOT_VIEWBOX}
 * - `history`: a bar for each part of the time
 * - `states`: a strip with the states of the time before
 */
export type Visual =
  | { readonly form: "bar"; readonly fill: number; readonly segmented: boolean }
  | { readonly form: "ring"; readonly fill: number; readonly lines: readonly string[] }
  | {
      readonly form: "plot";
      readonly line: string;
      readonly area: string;
      readonly axis: readonly [string, string, string];
    }
  | {
      readonly form: "history";
      readonly track: HistoryTrack;
      readonly axis: readonly [string, string, string];
    }
  | { readonly form: "states"; readonly track: HistoryTrack };

/** A value on the card. */
export interface ValueView {
  readonly text: string;
  readonly level: UsageLevel;
  readonly dot: DotTone | null;
  /** Null for a text alone. In a list it is always a bar. */
  readonly visual: Visual | null;
  /** A text of the API: it may be long and is broken into lines. */
  readonly prose: boolean;
}

/** An entry of a list: its name and its attributes. */
export interface EntryView {
  readonly name: string;
  readonly cells: readonly ValueView[];
}

/** A list on a card. */
export interface EntriesView {
  readonly show: EntriesReading["show"];
  /** For the columns: the attribute they show and what their axis goes by. */
  readonly chart: EntriesReading["chart"];
  /** The names of the attributes. */
  readonly labels: readonly string[];
  /** All entries, also those that are not carried. */
  readonly total: number;
  readonly rows: readonly EntryView[];
  /** Said instead of the entries when there are none. */
  readonly note: string;
}

/** A value or a list with its name. */
export interface FieldView extends ValueView {
  readonly label: string;
  /** How large it should be written; without it the layout decides. */
  readonly size?: FieldSize | undefined;
  /** Null for a single value. */
  readonly entries: EntriesView | null;
}

/** A card. */
export interface CardView {
  readonly title: string;
  /** Whether it should stand over the whole width. */
  readonly wide?: boolean | undefined;
  readonly fields: readonly FieldView[];
}

/** The whole page. */
export interface PageView {
  readonly title: string;
  readonly badge: string;
  readonly stale: boolean;
  /** In how many columns the cards should stand; without it the layout decides. */
  readonly columns?: BoardColumns | undefined;
  readonly cards: readonly CardView[];
}

/** The view box of a graph: thousandths of its width and height, with room for the line at the edges. */
export const PLOT_VIEWBOX = "0 -20 1000 1040";
/** The middle line and the finer lines at a quarter and three quarters. */
export const PLOT_MIDLINE = "M0 500H1000";
export const PLOT_GRID = "M0 250H1000M0 750H1000";

/** One for all dates: making it takes much longer than using it. */
const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** What a value without anything special is. */
const PLAIN: ValueView = {
  text: PLACEHOLDER,
  level: "normal",
  dot: null,
  visual: null,
  prose: false,
};

/**
 * A number and its unit, apart unless they belong together.
 * @param text the number
 * @param unit the unit
 * @returns for example "2.84" and "kW", or "76%" alone
 */
function unitLines(text: string, unit: string): string[] {
  if (unit === "") return [text];
  return /^[%°]/.test(unit) ? [text + unit] : [text, unit];
}

/**
 * A number with its unit.
 * @param text the number
 * @param unit the unit
 * @returns for example "2.84 kW", "76%" or "21.5°C"
 */
export const withUnit = (text: string, unit: string): string => unitLines(text, unit).join(" ");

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
 * The area below the line of a graph.
 * @param runs the points, divided at the gaps
 * @returns the path data, down to the edge of the view box; a single point has no area
 */
function areaPath(runs: GraphReading["runs"]): string {
  return runs
    .flatMap((run) => {
      const [first, last] = [run[0], run.at(-1)];
      if (run.length < 2 || !first || !last) return [];
      const top = run.map(([x, y]) => `L${x} ${1000 - y}`).join("");
      return [`M${first[0]} 1020${top}V1020Z`];
    })
    .join("");
}

/**
 * A value as the card writes it.
 * @param reading the value
 * @param now the present
 * @returns its texts
 */
export function valueView(reading: ValueReading, now: number): ValueView {
  switch (reading.kind) {
    case "text":
      return { ...PLAIN, text: reading.text, prose: true };
    case "dot":
      return { ...PLAIN, text: reading.text, dot: reading.tone };
    case "states": {
      const { text, tone, track } = reading;
      return { ...PLAIN, text, dot: tone, visual: { form: "states", track } };
    }
    case "time": {
      const { at, show } = reading;
      if (at === null) return PLAIN;
      if (show === "relative") return { ...PLAIN, text: relativeText(at, now) };
      if (show === "clock") return { ...PLAIN, text: formatClock(at) };
      return { ...PLAIN, text: DATE.format(at) };
    }
    default: {
      const view = { ...PLAIN, text: withUnit(reading.text, reading.unit), level: reading.level };
      if (reading.kind === "bar") {
        const { fill, look, text, unit } = reading;
        if (look === "ring") return { ...view, visual: { form: "ring", fill, lines: unitLines(text, unit) } };
        return { ...view, visual: { form: "bar", fill, segmented: look === "segments" } };
      }
      if (reading.kind === "figure") return view;
      if (reading.kind === "history") {
        return { ...view, visual: { form: "history", track: reading.track, axis: reading.axis } };
      }
      const { runs, filled, axis } = reading;
      const area = filled ? areaPath(runs) : "";
      return { ...view, visual: { form: "plot", line: linePath(runs), area, axis } };
    }
  }
}

/**
 * A list as the card writes it.
 * @param reading the list
 * @param now the present
 * @returns its texts
 */
function entriesView(reading: EntriesReading, now: number): EntriesView {
  const { show, chart, labels, total, rows } = reading;
  // Its entries have no place: there is nothing to draw for them.
  if (total !== null && rows.length > 0 && show === "chart" && chart === null) {
    return { show, chart, labels, total: 0, rows: [], note: "No number to show" };
  }
  return {
    show,
    chart,
    labels,
    total: total ?? 0,
    rows: rows.map(({ name, cells }) => ({
      name: valueView(name, now).text,
      cells: cells.map((cell) => valueView(cell, now)),
    })),
    note: total === null ? "No list in the answer" : rows.length === 0 ? "No entries" : "",
  };
}

/**
 * A card as it is written.
 * @param card the card
 * @param now the present
 * @returns its texts
 */
function cardView(card: CardData, now: number): CardView {
  const fields = card.fields.map(({ label, size, reading }): FieldView => {
    if (reading.kind === "entries") {
      return { ...PLAIN, text: "", label, entries: entriesView(reading, now) };
    }
    return {
      ...valueView(reading, now),
      // The name of a graph also says how much time it shows.
      label: "span" in reading ? [label, reading.span].filter((part) => part !== "").join(" · ") : label,
      size,
      entries: null,
    };
  });
  return { title: card.title, wide: card.wide, fields };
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
    columns: data.columns,
    cards: data.cards.map((card) => cardView(card, now)),
  };
}
