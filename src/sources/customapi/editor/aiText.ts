/**
 * The text a user copies into any AI program to get a file: how a file is made, and a short copy of the sample. The guide is
 * also in docs/source-format.md (aiText.test.ts keeps both the same).
 */

import { isDataObject } from "../answer";
import type { DataValue } from "../answer";
import {
  CUSTOMAPI_KEY_MAX_LENGTH,
  CUSTOMAPI_MAX_CARDS,
  CUSTOMAPI_MAX_COLORS,
  CUSTOMAPI_MAX_COLUMNS,
  CUSTOMAPI_MAX_FIELDS,
  CUSTOMAPI_MAX_FILTERS,
  CUSTOMAPI_MAX_STEPS,
  CUSTOMAPI_NAME_MAX_LENGTH,
  CUSTOMAPI_NOTE_MAX_LENGTH,
  CUSTOMAPI_SETUP_MAX_BYTES,
  CUSTOMAPI_UNIT_MAX_LENGTH,
} from "../constants";
import { withoutPrivate } from "../fileAddress";
import { CUSTOMAPI_MAX_INTERVAL_S, CUSTOMAPI_MIN_INTERVAL_S } from "../intervals";
import type { Sample } from "../sample";
import type { DisplaySize } from "./preview";

/** The most characters of a text. */
const MAX_LENGTH = 80;
/** The most entries of a list and names of an object: the first that make the sample short enough are taken. */
const SHORTENED = [
  { entries: 3, names: 40 },
  { entries: 1, names: 40 },
  { entries: 1, names: 12 },
  { entries: 1, names: 5 },
] as const;
type Shortened = (typeof SHORTENED)[number];
/** The longest sample in characters. */
const MAX_SAMPLE = 20_000;

/** Names whose values say how to log in: parts of a name, and whole words of it. */
const SECRET_NAME =
  /passw|secret|token|(?:api|access|private|client|encryption)[-_ ]?key|authorization|credential|session[-_ ]?id/i;
const SECRET_WORD = /(?:^|[^a-z])(?:pwd|pass|pin|auth|cookies?|jwt)(?:$|[^a-z])/;
/** Names that have a secret in them, or how many tokens an AI used. */
const COUNTED_NAME = /tokens/i;

/** How a file is made, for a person or an AI. In English: every AI understands it best. */
export const SOURCE_GUIDE = `## The file

One JSON object:

- \`format\`: always \`"glimmer-content-source"\`
- \`formatVersion\`: always \`1\`
- \`address\` (optional): the address of the API. Write \`{token}\` where a key belongs (only when the key is part of the address), and \`{name}\` for anything else the user has to fill in. Never write a real key or password.
- \`placeholders\` (optional): the names in braces the user has to replace in the address, without \`token\`
- \`login\` (optional): how the API is asked who we are: \`{ "type": "none" }\`, \`{ "type": "basic" }\` (user name and password), \`{ "type": "header", "name": "X-API-Key" }\` or \`{ "type": "token" }\` (in the address)
- \`setup\`: what is shown

\`setup\` has:

- \`title\`: the name of the source, at most ${CUSTOMAPI_NAME_MAX_LENGTH} characters
- \`note\` (optional): how to set the source up, at most ${CUSTOMAPI_NOTE_MAX_LENGTH} characters of plain text
- \`intervalS\`: seconds between two requests, ${CUSTOMAPI_MIN_INTERVAL_S} to ${CUSTOMAPI_MAX_INTERVAL_S}
- \`columns\` (optional): \`1\` or \`2\`, only when the sections have to stand in that many columns
- \`cards\`: 1 to ${CUSTOMAPI_MAX_CARDS} sections. Each has \`"type": "values"\`, a \`title\` (at most ${CUSTOMAPI_NAME_MAX_LENGTH} characters, may be empty), \`fields\` (1 to ${CUSTOMAPI_MAX_FIELDS}) and, if it should go over the whole width, \`"wide": true\`

A field has a \`label\` (at most ${CUSTOMAPI_NAME_MAX_LENGTH} characters), a \`path\`, a \`display\` and optionally \`"size": "large"\` or \`"small"\`. The most important value comes first: it is shown largest.

Every other text in it, such as a key, a value to compare with or a regular expression, has at most ${CUSTOMAPI_KEY_MAX_LENGTH} characters, and the whole \`setup\` at most ${CUSTOMAPI_SETUP_MAX_BYTES} bytes.

## Paths

A path leads from the answer to a value. It is a list of at most ${CUSTOMAPI_MAX_STEPS} steps, empty for the answer itself:

- \`{ "step": "key", "key": "name" }\`: a value of an object
- \`{ "step": "index", "index": 0 }\`: an entry of a list by its place
- \`{ "step": "match", "key": "id", "value": "main" }\`: the first entry of a list whose \`id\` is \`main\`. Better than \`index\` when the order can change.

## Displays of one value

- Number: \`{ "kind": "number", "show": …, "format": …, "min": null, "max": null, "alert": { "when": "above", "warn": null, "critical": null } }\`
  - \`show\`: \`figure\`, \`bar\`, \`segments\` (a bar of blocks), \`ring\`, \`graph\` (a line over time), \`area\` (a filled line) or \`history\` (bars over time). A number written as a text, such as \`"21.5"\`, is read as well.
  - \`format\`: \`{ "type": "plain", "unit": "°C", "factor": 1, "decimals": 1 }\` (\`decimals\`: 0 to 4, or null for automatic; \`unit\`: at most ${CUSTOMAPI_UNIT_MAX_LENGTH} characters), \`{ "type": "bytes", "unit": "B", "perSecond": false }\` (\`unit\` of the answer: \`B\`, \`KB\`, \`MB\`, \`GB\`) or \`{ "type": "duration", "unit": "s" }\` (\`unit\` of the answer: \`ms\`, \`s\`, \`min\`, \`h\`)
  - \`min\`, \`max\`: the ends of a bar or a ring (null: 0 and 100) or of an axis (null: automatic)
  - \`alert\`: from \`warn\` on the number is yellow, from \`critical\` on red; \`when\`: \`above\` or \`below\`
  - \`min\`, \`max\`, \`warn\` and \`critical\` are compared with the number after \`factor\`: when 1500 m is shown as 1.5 km, a limit of 2 km is 2, not 2000. For a duration they are seconds, for bytes the number of the answer.
  - \`unknown\` (optional): a number of the answer that stands for "not known"
- Yes or no: \`{ "kind": "boolean", "meaning": "good" }\`. \`good\`: true is green; \`bad\`: true is red; \`neutral\`: on or off. With \`"history": true\` it also shows the time before.
- Text: \`{ "kind": "text" }\`. An optional \`pattern\` is a regular expression; its groups are shown.
- Text with a dot: \`{ "kind": "status", "good": "online" }\`: green for this text, otherwise red. Also takes \`pattern\` and \`"history": true\`.
- Text as a coloured dot: \`{ "kind": "colors", "colors": [{ "text": "failed", "color": "red" }, { "text": "waiting", "color": "yellow" }], "other": "gray" }\`: up to ${CUSTOMAPI_MAX_COLORS} texts, compared as a whole and without regard to case; \`other\` is for every other text. Colours: \`red\`, \`orange\`, \`yellow\`, \`purple\`, \`blue\`, \`green\`, \`gray\`. The dot stands alone, or beside the text with \`"withText": true\`. Also takes \`pattern\`, whose result is compared, and \`"history": true\`.
- Time: \`{ "kind": "time", "show": "clock" }\`, or \`date\`, or \`relative\` ("3 h ago")
- Number of entries: \`{ "kind": "count" }\`, for a list inside an entry

## Display of a list

\`{ "kind": "entries", … }\` with all of these, also the ones that a \`show\` does not use. The \`path\` of the field leads to the list or object; the paths in here start at an entry.

- \`form\`: \`list\`, \`map\` (an object of similar objects; an entry is \`{ "key": …, "value": … }\`) or \`columns\` (an object of lists of the same length, such as \`{ "day": […], "rain": […] }\`; an entry is \`{ "day": …, "rain": … }\`)
- \`show\`: \`table\`, \`tiles\`, \`chart\` (a column per entry, of the first number in \`columns\`) or \`single\` (one number calculated from all entries)
- \`filters\`: at most ${CUSTOMAPI_MAX_FILTERS} conditions \`{ "path": …, "op": …, "value": "…" }\`, all of which have to be met. \`value\` is always a text. \`op\`: \`above\`, \`below\`, \`equal\`, \`unequal\` (numbers), \`is\`, \`isNot\`, \`contains\` (texts, upper and lower case are the same), \`yes\`, \`no\`, \`past\`, \`future\`, \`last\`, \`next\` (times; the latter two within \`value\` hours), \`present\`, \`missing\`
- \`sort\`: null or \`{ "path": …, "descending": true }\`
- \`name\`: \`{ "path": …, "display": … }\`, what an entry is called; not shown for \`single\`
- \`columns\`: at most ${CUSTOMAPI_MAX_COLUMNS} of \`{ "label": …, "path": …, "display": … }\`; without \`graph\`, \`area\`, \`history\` and \`ring\`; \`[]\` for \`single\`
- \`fn\`: for \`single\`: \`count\`, \`max\`, \`min\`, \`avg\` or \`sum\`; otherwise \`count\`
- \`of\`: for \`single\`: the path to the number; otherwise \`[]\`
- \`number\`: for \`single\`: how the number is shown; otherwise a plain \`figure\`

## Example

\`\`\`json
{
  "format": "glimmer-content-source",
  "formatVersion": 1,
  "address": "https://api.example.com/v1/home?city={city}&key={token}",
  "placeholders": ["city"],
  "login": { "type": "token" },
  "setup": {
    "title": "Home",
    "note": "Create a key in your account and enter your city.",
    "intervalS": 60,
    "cards": [
      {
        "type": "values",
        "title": "Solar",
        "fields": [
          {
            "label": "Battery",
            "path": [
              { "step": "key", "key": "battery" },
              { "step": "key", "key": "level" }
            ],
            "display": {
              "kind": "number",
              "show": "bar",
              "format": { "type": "plain", "unit": "%", "factor": 1, "decimals": 0 },
              "min": 0,
              "max": 100,
              "alert": { "when": "below", "warn": 30, "critical": 10 }
            }
          },
          {
            "label": "Rooms",
            "path": [{ "step": "key", "key": "rooms" }],
            "display": {
              "kind": "entries",
              "form": "list",
              "show": "table",
              "filters": [],
              "sort": null,
              "name": { "path": [{ "step": "key", "key": "name" }], "display": { "kind": "text" } },
              "columns": [
                {
                  "label": "Temperature",
                  "path": [{ "step": "key", "key": "temperature" }],
                  "display": {
                    "kind": "number",
                    "show": "figure",
                    "format": { "type": "plain", "unit": "°C", "factor": 1, "decimals": 1 },
                    "min": null,
                    "max": null,
                    "alert": { "when": "above", "warn": null, "critical": null }
                  }
                }
              ],
              "fn": "count",
              "of": [],
              "number": {
                "kind": "number",
                "show": "figure",
                "format": { "type": "plain", "unit": "", "factor": 1, "decimals": null },
                "min": null,
                "max": null,
                "alert": { "when": "above", "warn": null, "critical": null }
              }
            }
          }
        ]
      }
    ]
  }
}
\`\`\``;

const TASK = `Create a content source file for Glimmer. Glimmer asks a JSON or XML API at an interval and shows its values as a card on a small display.

If the user has not said what the card should show, ask first, in the language of the user. Then answer with the complete file as one JSON code block, to be saved with the ending .json. Use only paths that exist in the sample, and only names described here. Write labels in the language of the user.`;

/**
 * What the display has room for. Its texts grow with it, so only the form makes a difference (measured with board.ts).
 * @param size the display
 * @returns the part of the text
 */
function roomText(size: DisplaySize): string {
  const { width, height } = size;
  const isWide = Math.max(width, height) >= 3 * Math.min(width, height);
  const room = isWide
    ? "4 sections with together 16 single values, or 8 single values and 3 short lists"
    : "2 or 3 sections with together 8 single values, or 4 single values and 2 short lists";
  return `## Room

The display has ${width} x ${height} pixels. That is room for about ${room}. A short list has about 4 entries; a bar counts as 2 values, a graph as 3, a ring as 1. Few sections hold more than many. What does not fit is not shown.

If the user wants more than fits, put the most important into the file, and say after it what you left out and that a second content source can show it.`;
}

/** What is hidden of a part, whatever it looks like: nothing, its texts, or its numbers as well. */
type Hidden = "nothing" | "texts" | "all";

/**
 * What to hide below a name.
 * @param name the name
 * @param above what is hidden of the object that has it
 * @returns what is hidden, at least as much as above
 */
function hiddenBelow(name: string, above: Hidden): Hidden {
  // "accessPin" has the word "pin" as well as "access_pin".
  const words = name.replaceAll(/([a-z\d])([A-Z])/g, "$1 $2").toLowerCase();
  if (above === "all" || !(SECRET_NAME.test(name) || SECRET_WORD.test(words))) return above;
  return COUNTED_NAME.test(name) ? "texts" : "all";
}

/**
 * Shorten and clean a sample.
 * @param value the sample or a part of it
 * @param most how much of its lists and objects is kept
 * @param hidden what is hidden of it because of the name it has
 * @returns a copy without what looks like a key or leads to somebody
 */
function forAi(value: DataValue, most: Shortened, hidden: Hidden = "nothing"): DataValue {
  if (typeof value === "string") {
    return hidden === "nothing" ? withoutPrivate(value).slice(0, MAX_LENGTH) : "{hidden}";
  }
  if (typeof value === "number") return hidden === "all" ? "{hidden}" : value;
  if (Array.isArray(value)) return value.slice(0, most.entries).map((each) => forAi(each, most, hidden));
  if (!isDataObject(value)) return value;
  const result = new Map<string, DataValue>();
  for (const [name, each] of Object.entries(value).slice(0, most.names)) {
    const base = withoutPrivate(name);
    let shown = base;
    for (let count = 2; result.has(shown); count += 1) shown = `${base} ${count}`;
    result.set(shown, forAi(each, most, hiddenBelow(name, hidden)));
  }
  return Object.fromEntries(result);
}

/**
 * The text to copy.
 * @param sample the sample
 * @param size the display the source is for
 * @returns the task, the room on the display, the guide and the shortened sample
 */
export function aiText(sample: Sample, size: DisplaySize): string {
  const written = SHORTENED.map((most) => () => JSON.stringify(forAi(sample.data, most), null, 1));
  const [first, ...others] = written;
  let data = first?.() ?? "";
  for (const shorter of others) if (data.length > MAX_SAMPLE) data = shorter();
  data = data.slice(0, MAX_SAMPLE);
  const from = sample.format === "xml" ? " The API answers with XML; this is how Glimmer reads it." : "";
  return `${TASK}\n\n${roomText(size)}\n\n${SOURCE_GUIDE}\n\n## Sample of the API

Shortened: lists have at most ${SHORTENED[0].entries} entries here, large objects only their first names, and texts in braces were hidden: never use one in a path or a condition.${from}

\`\`\`json\n${data}\n\`\`\`\n`;
}
