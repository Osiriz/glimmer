/**
 * The text a user copies into any AI program to get a file: how a file is made, and a short copy of the sample. The guide is
 * also in docs/source-format.md (aiText.test.ts keeps both the same).
 */

import { isDataObject } from "../answer";
import type { DataValue } from "../answer";
import { withoutPrivate } from "../fileAddress";
import type { Sample } from "../sample";

/** The most entries of a list, names of an object and characters of a text. */
const MAX_ENTRIES = 3;
const MAX_NAMES = 40;
const MAX_LENGTH = 80;
/** The longest sample in characters. */
const MAX_SAMPLE = 20_000;

/** Names whose values say how to log in. */
const SECRET_NAME = /passw|secret|token|api[-_ ]?key|authorization|credential|session[-_ ]?id/i;

/** How a file is made, for a person or an AI. In English: every AI understands it best. */
export const SOURCE_GUIDE = `## The file

One JSON object:

- \`format\`: always \`"glimmer-content-source"\`
- \`formatVersion\`: always \`1\`
- \`address\` (optional): the address of the API. Write \`{token}\` where a key belongs, and \`{name}\` for anything else the user has to fill in. Never write a real key or password.
- \`placeholders\` (optional): the names in braces the user has to replace in the address, without \`token\`
- \`login\` (optional): how the API is asked who we are: \`{ "type": "none" }\`, \`{ "type": "basic" }\` (user name and password), \`{ "type": "header", "name": "X-API-Key" }\` or \`{ "type": "token" }\` (in the address)
- \`setup\`: what is shown

\`setup\` has:

- \`title\`: the name of the source, at most 40 characters
- \`note\` (optional): how to set the source up, at most 1000 characters of plain text
- \`intervalS\`: seconds between two requests, 2 to 3600
- \`columns\` (optional): \`1\` or \`2\`, only when the sections have to stand in that many columns
- \`cards\`: 1 to 4 sections. Each has \`"type": "values"\`, a \`title\` (at most 40 characters, may be empty), \`fields\` (1 to 8) and, if it should go over the whole width, \`"wide": true\`

A field has a \`label\` (at most 40 characters), a \`path\`, a \`display\` and optionally \`"size": "large"\` or \`"small"\`. The most important value comes first: it is shown largest.

## Paths

A path leads from the answer to a value. It is a list of at most 12 steps, empty for the answer itself:

- \`{ "step": "key", "key": "name" }\`: a value of an object
- \`{ "step": "index", "index": 0 }\`: an entry of a list by its place
- \`{ "step": "match", "key": "id", "value": "main" }\`: the first entry of a list whose \`id\` is \`main\`. Better than \`index\` when the order can change.

## Displays of one value

- Number: \`{ "kind": "number", "show": …, "format": …, "min": null, "max": null, "alert": { "when": "above", "warn": null, "critical": null } }\`
  - \`show\`: \`figure\`, \`bar\`, \`segments\` (a bar of blocks), \`ring\`, \`graph\` (a line over time), \`area\` (a filled line) or \`history\` (bars over time)
  - \`format\`: \`{ "type": "plain", "unit": "°C", "factor": 1, "decimals": 1 }\` (\`decimals\`: 0 to 4, or null for automatic; \`unit\`: at most 12 characters), \`{ "type": "bytes", "unit": "B", "perSecond": false }\` (\`unit\` of the answer: \`B\`, \`KB\`, \`MB\`, \`GB\`) or \`{ "type": "duration", "unit": "s" }\` (\`unit\` of the answer: \`ms\`, \`s\`, \`min\`, \`h\`)
  - \`min\`, \`max\`: the ends of a bar or a ring (null: 0 and 100) or of an axis (null: automatic)
  - \`alert\`: \`warn\` and \`critical\` colour the number; \`when\`: \`above\` or \`below\`
  - \`unknown\` (optional): a number that stands for "not known"
- Yes or no: \`{ "kind": "boolean", "meaning": "good" }\`. \`good\`: true is green; \`bad\`: true is red; \`neutral\`: on or off. With \`"history": true\` it also shows the time before.
- Text: \`{ "kind": "text" }\`. An optional \`pattern\` is a regular expression; its groups are shown.
- Text with a dot: \`{ "kind": "status", "good": "online" }\`: green for this text, otherwise red. Also takes \`pattern\` and \`"history": true\`.
- Time: \`{ "kind": "time", "show": "clock" }\`, or \`date\`, or \`relative\` ("3 h ago")

## Display of a list

\`{ "kind": "entries", … }\` with all of these. The paths in it start at an entry.

- \`form\`: \`list\`, \`map\` (an object of similar objects; an entry is \`{ "key": …, "value": … }\`) or \`columns\` (an object of lists of the same length)
- \`show\`: \`table\`, \`tiles\`, \`chart\` (a column per entry, of the first number in \`columns\`) or \`single\` (one number calculated from all entries)
- \`filters\`: at most 5 conditions \`{ "path": …, "op": …, "value": "…" }\`, all of which have to be met. \`value\` is always a text. \`op\`: \`above\`, \`below\`, \`equal\`, \`unequal\` (numbers), \`is\`, \`isNot\`, \`contains\` (texts), \`yes\`, \`no\`, \`past\`, \`future\`, \`last\`, \`next\` (times; the latter two within \`value\` hours), \`present\`, \`missing\`
- \`sort\`: null or \`{ "path": …, "descending": true }\`
- \`name\`: \`{ "path": …, "display": … }\`, what an entry is called
- \`columns\`: at most 6 of \`{ "label": …, "path": …, "display": … }\`; without \`graph\`, \`area\`, \`history\` and \`ring\`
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
 * Shorten and clean a sample.
 * @param value the sample or a part of it
 * @param entries the most entries of a list
 * @returns a copy without what looks like a key or a private address
 */
function forAi(value: DataValue, entries: number): DataValue {
  if (typeof value === "string") return withoutPrivate(value).slice(0, MAX_LENGTH);
  if (Array.isArray(value)) return value.slice(0, entries).map((each) => forAi(each, entries));
  if (!isDataObject(value)) return value;
  const some = Object.entries(value).slice(0, MAX_NAMES);
  return Object.fromEntries(
    some.map(([name, each]) => {
      const isSecret = SECRET_NAME.test(name) && (typeof each === "string" || typeof each === "number");
      return [name, isSecret ? "{hidden}" : forAi(each, entries)];
    }),
  );
}

/**
 * The text to copy.
 * @param sample the sample
 * @returns the task, the guide and the shortened sample
 */
export function aiText(sample: Sample): string {
  const written = (entries: number): string => JSON.stringify(forAi(sample.data, entries), null, 1);
  const full = written(MAX_ENTRIES);
  const data = (full.length > MAX_SAMPLE ? written(1) : full).slice(0, MAX_SAMPLE);
  const from = sample.format === "xml" ? " The API answers with XML; this is how Glimmer reads it." : "";
  return `${TASK}\n\n${SOURCE_GUIDE}\n\n## Sample of the API

Shortened: lists have at most ${MAX_ENTRIES} entries here, and texts in braces were hidden.${from}

\`\`\`json\n${data}\n\`\`\`\n`;
}
