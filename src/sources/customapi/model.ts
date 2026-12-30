/**
 * Custom API content source: what the user sets up (the cards and their fields) and the card the template renders.
 *
 * The source reads one JSON or XML answer of an address the user types. Which values it shows, and how, is up to the
 * user: a field is a path into the answer, a name and a display. The type of a field is fixed when it is set up; a
 * value that does not fit it later is shown as unknown, never as something else.
 *
 * Everything here is free of Electron/DOM/network access.
 */

import * as z from "zod";
import { CardStyleSchema } from "../../shared/appearance/cardStyle";
import type { CardStyle } from "../../shared/appearance/cardStyle";
import { MessageCardSchema } from "../../sourcekit/messageCard";
import {
  CUSTOMAPI_MAX_CARDS,
  CUSTOMAPI_MAX_FIELDS,
  CUSTOMAPI_MAX_COLORS,
  CUSTOMAPI_MAX_COLUMNS,
  CUSTOMAPI_MAX_FILTERS,
  CUSTOMAPI_MAX_ROWS,
  CUSTOMAPI_NAME_MAX_LENGTH,
  CUSTOMAPI_NOTE_MAX_LENGTH,
  CUSTOMAPI_KEY_MAX_LENGTH,
  CUSTOMAPI_MAX_STEPS,
  CUSTOMAPI_UNIT_MAX_LENGTH,
  BAR_MIN,
  BAR_MAX,
  CALCULATIONS,
  CUSTOMAPI_SETUP_MAX_BYTES,
  CUSTOMAPI_TEXT_MAX_LENGTH,
  DOT_COLORS,
  PLAIN_ENTRIES,
} from "./constants";
import {
  CUSTOMAPI_DEFAULT_INTERVAL_S,
  CUSTOMAPI_MAX_INTERVAL_S,
  CUSTOMAPI_MIN_INTERVAL_S,
} from "./intervals";

/** The default look: the default colours of the app, on dark surfaces. */
export const CUSTOMAPI_DEFAULT_STYLE: CardStyle = { hue: 78, hue2: 140, theme: "dark" };

const Name = z.string().max(CUSTOMAPI_NAME_MAX_LENGTH);
const Key = z.string().max(CUSTOMAPI_KEY_MAX_LENGTH);

/**
 * One step of a path into the answer.
 * - `key`: a value of an object by its name
 * - `index`: an entry of a list by its position (from 0)
 * - `match`: the first entry of a list whose value `key` is `value`; it stays the same one when the order changes
 */
export const PathStepSchema = z.discriminatedUnion("step", [
  z.object({ step: z.literal("key"), key: Key }),
  z.object({ step: z.literal("index"), index: z.number().int().min(0).max(100_000) }),
  z.object({ step: z.literal("match"), key: Key, value: Key }),
]);
export type PathStep = z.infer<typeof PathStepSchema>;

/** Where a value is in the answer; empty for the answer itself. */
export const PathSchema = z.array(PathStepSchema).max(CUSTOMAPI_MAX_STEPS);
export type Path = z.infer<typeof PathSchema>;

/**
 * How a number is written.
 * - `plain`: multiplied by a factor, with a unit; `decimals` null picks them by the size of the number
 * - `bytes`: a number of the given unit as B, KB, MB, ... (1 KB = 1024 B), per second if wanted
 * - `duration`: a number of the given unit as days, hours, minutes and seconds
 */
export const NumberFormatSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("plain"),
    unit: z.string().max(CUSTOMAPI_UNIT_MAX_LENGTH),
    factor: z.number(),
    decimals: z.number().int().min(0).max(4).nullable(),
  }),
  z.object({
    type: z.literal("bytes"),
    /** Setups saved before there was a choice have none. */
    unit: z.enum(["B", "KB", "MB", "GB"]).default("B"),
    perSecond: z.boolean(),
  }),
  z.object({ type: z.literal("duration"), unit: z.enum(["ms", "s", "min", "h"]) }),
]);
export type NumberFormat = z.infer<typeof NumberFormatSchema>;

/**
 * When a number is drawn as a warning. The limits, like those of a bar or a graph, are in the unit of the figure for a
 * plain number, in the unit of the format for bytes and in seconds for a duration.
 */
export const AlertSchema = z.object({
  /** `below` for a battery, `above` for a disk. */
  when: z.enum(["above", "below"]),
  warn: z.number().nullable(),
  critical: z.number().nullable(),
});
export type Alert = z.infer<typeof AlertSchema>;

const NumberDisplaySchema = z.object({
  kind: z.literal("number"),
  /**
   * - `figure`: the number alone
   * - `bar`, `segments`: a bar, the latter made of blocks
   * - `ring`: a bar bent to a circle, with the number in it
   * - `graph`, `area`: a line over time, the latter with its area filled
   * - `history`: a bar for each part of the time
   */
  show: z.enum(["figure", "bar", "segments", "ring", "graph", "area", "history"]),
  format: NumberFormatSchema,
  /** The ends of the bar (null: 0 and 100, in a list as its values need it) or of the axis (null: as needed). */
  min: z.number().nullable(),
  max: z.number().nullable(),
  alert: AlertSchema,
  /** The number of the answer that stands for "not known", null for none. Setups saved before have none. */
  unknown: z.number().nullable().default(null),
});
export type NumberDisplay = z.infer<typeof NumberDisplaySchema>;

/** An optional regular expression that takes a part out of the text; without a match the value is not known. */
const pattern = Key.optional();

/** An option that is there or not. A file may also say that it is not. */
const option = z.union([z.literal(true), z.literal(false).transform(() => undefined)]).optional();

/** Whether a state also has a strip with its history. In a list there is none. */
const history = option;

const DotColorSchema = z.enum(DOT_COLORS);
export type DotColor = z.infer<typeof DotColorSchema>;

/** How a single value is shown, which also says what type it has to have. */
const ValueDisplaySchema = z.discriminatedUnion("kind", [
  NumberDisplaySchema,
  /** A dot. `good`: green when true, else red. `bad`: the other way round (a fault). `neutral`: on or off. */
  z.object({ kind: z.literal("boolean"), meaning: z.enum(["good", "bad", "neutral"]), history }),
  z.object({ kind: z.literal("text"), pattern }),
  /** The text with a dot: green when it is `good`, else red. */
  z.object({ kind: z.literal("status"), good: Key, pattern, history }),
  /** A dot in the colour of its text. A text that is not in `colors` has the colour `other`; an empty one is ignored. */
  z.object({
    kind: z.literal("colors"),
    colors: z.array(z.object({ text: Key, color: DotColorSchema })).max(CUSTOMAPI_MAX_COLORS),
    other: DotColorSchema,
    /** Whether the text stands beside the dot. */
    withText: option,
    pattern,
    history,
  }),
  z.object({ kind: z.literal("time"), show: z.enum(["clock", "date", "relative"]) }),
  /** The number of entries of a list that is itself in an entry. */
  z.object({ kind: z.literal("count") }),
]);
export type ValueDisplay = z.infer<typeof ValueDisplaySchema>;
/** A value that is a state: a yes or no, or a text with a dot or as one. */
export type StateDisplay = Extract<ValueDisplay, { kind: "boolean" | "status" | "colors" }>;

/**
 * What an attribute has to be for an entry to be shown.
 * - `above`, `below`, `equal`, `unequal`: a number
 * - `is`, `isNot`, `contains`: a text, without regard to case
 * - `yes`, `no`: a yes or no
 * - `past`, `future`; `last`, `next`: a time, the latter two within a number of hours
 * - `present`, `missing`: whether there is a value at all
 */
const FilterSchema = z.object({
  path: PathSchema,
  op: z.enum([
    ...(["above", "below", "equal", "unequal", "is", "isNot", "contains", "yes", "no"] as const),
    ...(["past", "future", "last", "next", "present", "missing"] as const),
  ]),
  /** As typed; a condition that still needs one is ignored. */
  value: Key,
});
export type Filter = z.infer<typeof FilterSchema>;

const ColumnSchema = z.object({ label: Name, path: PathSchema, display: ValueDisplaySchema });
export type Column = z.infer<typeof ColumnSchema>;

/**
 * How a list is shown. The paths in it start at an entry. Everything stays when another look is picked, so nothing has
 * to be set up twice.
 */
const EntriesDisplaySchema = z.object({
  kind: z.literal("entries"),
  /**
   * What the entries are made of.
   * - `list`: a list; its entries are as they are
   * - `map`: an object with similar objects in it; an entry is `{ key, value }`
   * - `columns`: an object with lists of the same length; an entry has the value of each list at its place
   */
  form: z.enum(["list", "map", "columns"]),
  /**
   * A row, a box or a column (of the first attribute that is a number) per entry, or one number calculated from all of
   * them.
   */
  show: z.enum(["table", "tiles", "chart", "single"]),
  /** All of them have to be met. */
  filters: z.array(FilterSchema).max(CUSTOMAPI_MAX_FILTERS),
  /** Null: in the order of the answer. */
  sort: z.object({ path: PathSchema, descending: z.boolean() }).nullable(),
  /** For the table and the boxes: what an entry is called, and its attributes in their order. */
  name: z.object({ path: PathSchema, display: ValueDisplaySchema }),
  columns: z.array(ColumnSchema).max(CUSTOMAPI_MAX_COLUMNS),
  /** For the one number: how it is calculated, the attribute it is made of (not for `count`) and how it is shown. */
  fn: z.enum(CALCULATIONS),
  of: PathSchema,
  number: NumberDisplaySchema,
});
export type EntriesDisplay = z.infer<typeof EntriesDisplaySchema>;

export const DisplaySchema = z.discriminatedUnion("kind", [
  ...ValueDisplaySchema.options,
  EntriesDisplaySchema,
]);
export type Display = z.infer<typeof DisplaySchema>;

/** How large a value should be written; without it the layout decides. */
const FieldSizeSchema = z.enum(["large", "small"]);
export type FieldSize = z.infer<typeof FieldSizeSchema>;

/** One value or one list of a card. Up to 0.19.0 a list on its own could only be counted. */
export const FieldSchema = z
  .object({ label: Name, path: PathSchema, display: DisplaySchema, size: FieldSizeSchema.optional() })
  .transform((field) => (field.display.kind === "count" ? { ...field, display: PLAIN_ENTRIES } : field));
export type Field = z.infer<typeof FieldSchema>;

/** A card with values and lists. */
const ValuesSetupSchema = z.object({
  type: z.literal("values"),
  title: Name,
  /** Whether it should stand over the whole width of the display. */
  wide: z.boolean().optional(),
  fields: z.array(FieldSchema).min(1).max(CUSTOMAPI_MAX_FIELDS),
});
/** What a card with a list was up to 0.19.0: one row per entry with a name and at most one value. */
const ListSetupSchema = z.object({
  type: z.literal("list"),
  title: Name,
  path: PathSchema,
  name: PathSchema,
  value: z.object({ path: PathSchema, display: ValueDisplaySchema }).nullable(),
});

/**
 * The value of a row of an old list, which looks the same as a column: its bar went from 0 to 100, and a graph was
 * drawn as a bar.
 * @param display the display
 * @returns the display of the column
 */
function columnDisplay(display: ValueDisplay): ValueDisplay {
  if (display.kind !== "number" || display.show === "figure") return display;
  return { ...display, show: "bar", min: display.min ?? BAR_MIN, max: display.max ?? BAR_MAX };
}

/** One card. An old card with a list becomes one that has the list as its only field. */
export const CardSetupSchema = z
  .discriminatedUnion("type", [ValuesSetupSchema, ListSetupSchema])
  .transform((card): z.output<typeof ValuesSetupSchema> => {
    if (card.type === "values") return card;
    const { title, path, name, value } = card;
    const display: Display = {
      ...PLAIN_ENTRIES,
      show: "table",
      name: { path: name, display: { kind: "text" } },
      columns: value === null ? [] : [{ label: "", path: value.path, display: columnDisplay(value.display) }],
    };
    return { type: "values", title, fields: [{ label: "", path, display }] };
  });

/** In how many columns the cards should stand; without it the layout decides. */
const ColumnsSchema = z.union([z.literal(1), z.literal(2)]);
export type BoardColumns = z.infer<typeof ColumnsSchema>;

/** What the source shows and how often it asks. */
export const CustomapiSetupSchema = z.object({
  /** The name of the card: in the menus and in its header on the display. */
  title: Name,
  intervalS: z
    .number()
    .int()
    .min(CUSTOMAPI_MIN_INTERVAL_S)
    .max(CUSTOMAPI_MAX_INTERVAL_S)
    .default(CUSTOMAPI_DEFAULT_INTERVAL_S),
  columns: ColumnsSchema.optional(),
  /** How to set the source up, for whoever gets it as a file. */
  note: z.string().max(CUSTOMAPI_NOTE_MAX_LENGTH).optional(),
  cards: z.array(CardSetupSchema).min(1).max(CUSTOMAPI_MAX_CARDS),
});
export type CustomapiSetup = z.infer<typeof CustomapiSetupSchema>;

/**
 * Whether a setup is small enough to be saved (only very long paths make it larger).
 * @param setup the setup
 * @returns true when it is
 */
export function fitsSettings(setup: CustomapiSetup): boolean {
  return new TextEncoder().encode(JSON.stringify(setup)).length <= CUSTOMAPI_SETUP_MAX_BYTES;
}

const Text = z.string().max(CUSTOMAPI_TEXT_MAX_LENGTH);
const LevelSchema = z.enum(["normal", "warn", "critical"]);
/** A number as it is written, its unit apart. */
const figure = { text: Text, unit: Text, level: LevelSchema };
/** A place in the graph in thousandths of its width and height, from the lower left. */
const PointSchema = z.tuple([z.number().min(0).max(1000), z.number().min(0).max(1000)]);

/** The colour of a dot: a state that is good or bad, on or off, or not known, or a colour the user picked. */
export const DotToneSchema = z.enum(["good", "bad", "on", "off", "unknown", ...DOT_COLORS]);
export type DotTone = z.infer<typeof DotToneSchema>;

/** What was read over time, for a strip of cells. */
const HistoryTrackSchema = z.object({
  /**
   * When it was read (epoch ms), the height of a number in thousandths of the strip and what its colour says; the height is
   * null for a state and for a number that is not known.
   */
  points: z.array(
    z.tuple([
      z.number(),
      z.number().min(0).max(1000).nullable(),
      z.enum([...LevelSchema.options, ...DotToneSchema.options]),
    ]),
  ),
  /** The right end of the strip (epoch ms) and the time it covers. */
  end: z.number(),
  spanMs: z.number().positive(),
  /** Two points that are no further apart have no gap between them. */
  gapMs: z.number().positive(),
});
export type HistoryTrack = z.infer<typeof HistoryTrackSchema>;

/** The labels of the top, the middle and the bottom. */
const axis = z.tuple([Text, Text, Text]);

/** A single value on the card. An unknown one keeps its kind, so that the card keeps its layout. */
const ValueReadingSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("figure"), ...figure }),
  z.object({
    kind: z.literal("bar"),
    ...figure,
    fill: z.number().min(0).max(100),
    look: z.enum(["bar", "segments", "ring"]),
  }),
  z.object({
    kind: z.literal("graph"),
    ...figure,
    /** The points without a pause between them, oldest first. */
    runs: z.array(z.array(PointSchema)),
    /** Whether the area below the line is filled. */
    filled: z.boolean(),
    axis,
    /** The time the graph covers, for example "1 h". */
    span: Text,
  }),
  /** A number with a bar for each part of the time. */
  z.object({ kind: z.literal("history"), ...figure, track: HistoryTrackSchema, axis, span: Text }),
  z.object({ kind: z.literal("dot"), tone: DotToneSchema, text: Text }),
  /** A dot with the states of the time before. */
  z.object({
    kind: z.literal("states"),
    tone: DotToneSchema,
    text: Text,
    track: HistoryTrackSchema,
    span: Text,
  }),
  z.object({ kind: z.literal("text"), text: Text }),
  z.object({
    kind: z.literal("time"),
    show: z.enum(["clock", "date", "relative"]),
    /** Epoch ms; the page writes the text, because it changes without a new answer. */
    at: z.number().nullable(),
  }),
]);
export type ValueReading = z.infer<typeof ValueReadingSchema>;

/** A list on the card. */
const EntriesReadingSchema = z.object({
  kind: z.literal("entries"),
  show: z.enum(["table", "tiles", "chart"]),
  /**
   * For the columns: the attribute they show, its number in each row and what their axis goes by, which is only made when
   * it is known how many of them have room. Null for another look or without a number.
   */
  chart: z
    .object({
      cell: z.number().int().min(0),
      numbers: z.array(z.number().nullable()).max(CUSTOMAPI_MAX_ROWS),
      format: NumberFormatSchema,
      min: z.number().nullable(),
      max: z.number().nullable(),
    })
    .nullable(),
  /** The names of the attributes. */
  labels: z.array(Name).max(CUSTOMAPI_MAX_COLUMNS),
  /** All entries that meet the conditions, also those the card does not carry; null when there is no list. */
  total: z.number().int().min(0).nullable(),
  rows: z
    .array(
      z.object({
        name: ValueReadingSchema,
        cells: z.array(ValueReadingSchema).max(CUSTOMAPI_MAX_COLUMNS),
      }),
    )
    .max(CUSTOMAPI_MAX_ROWS),
});

export const ReadingSchema = z.discriminatedUnion("kind", [
  ...ValueReadingSchema.options,
  EntriesReadingSchema,
]);
export type Reading = z.infer<typeof ReadingSchema>;
export type EntriesReading = z.infer<typeof EntriesReadingSchema>;
export type GraphReading = Extract<Reading, { kind: "graph" }>;

/** The values of all cards. */
export const CustomapiDataSchema = z.object({
  kind: z.literal("data"),
  title: Name,
  /** True when the latest requests failed: everything here may be outdated. */
  stale: z.boolean(),
  columns: ColumnsSchema.optional(),
  cards: z
    .array(
      z.object({
        title: Name,
        wide: z.boolean().optional(),
        fields: z
          .array(z.object({ label: Name, size: FieldSizeSchema.optional(), reading: ReadingSchema }))
          .min(1)
          .max(CUSTOMAPI_MAX_FIELDS),
      }),
    )
    .min(1)
    .max(CUSTOMAPI_MAX_CARDS),
});
export type CustomapiData = z.infer<typeof CustomapiDataSchema>;
export type CardData = CustomapiData["cards"][number];

/** The section of a card that a round display shows: the index of one of its sections. */
export const RoundSectionSchema = z
  .number()
  .int()
  .min(0)
  .max(CUSTOMAPI_MAX_CARDS - 1);

/** Everything the template needs: the colours, the section for the round display and the content. */
export const CustomapiCardSchema = z.object({
  style: CardStyleSchema,
  // The index of the section that a round display shows; all sections are sent anyway.
  roundSection: RoundSectionSchema.default(0),
  body: z.discriminatedUnion("kind", [CustomapiDataSchema, MessageCardSchema]),
});
export type CustomapiCard = z.infer<typeof CustomapiCardSchema>;
export type CustomapiBody = CustomapiCard["body"];
