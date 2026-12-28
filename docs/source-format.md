# Files of own content sources

In the editor of an own content source, **Save as…** writes it to a file and **Load file…** reads one. This page describes the file for anyone who writes one by hand, with a script or with an AI. The part from here to the example is also what **Copy for an AI…** puts on the clipboard, together with the size of the display, what about fits on it and a short sample.

## The file

One JSON object:

- `format`: always `"glimmer-content-source"`
- `formatVersion`: always `1`
- `address` (optional): the address of the API. Write `{token}` where a key belongs (only when the key is part of the address), and `{name}` for anything else the user has to fill in. Never write a real key or password.
- `placeholders` (optional): the names in braces the user has to replace in the address, without `token`
- `login` (optional): how the API is asked who we are: `{ "type": "none" }`, `{ "type": "basic" }` (user name and password), `{ "type": "header", "name": "X-API-Key" }` or `{ "type": "token" }` (in the address)
- `setup`: what is shown

`setup` has:

- `title`: the name of the source, at most 40 characters
- `note` (optional): how to set the source up, at most 1000 characters of plain text
- `intervalS`: seconds between two requests, 2 to 3600
- `columns` (optional): `1` or `2`, only when the sections have to stand in that many columns
- `cards`: 1 to 4 sections. Each has `"type": "values"`, a `title` (at most 40 characters, may be empty), `fields` (1 to 8) and, if it should go over the whole width, `"wide": true`

A field has a `label` (at most 40 characters), a `path`, a `display` and optionally `"size": "large"` or `"small"`. The most important value comes first: it is shown largest.

Every other text in it, such as a key, a value to compare with or a regular expression, has at most 200 characters, and the whole `setup` at most 55000 bytes.

## Paths

A path leads from the answer to a value. It is a list of at most 12 steps, empty for the answer itself:

- `{ "step": "key", "key": "name" }`: a value of an object
- `{ "step": "index", "index": 0 }`: an entry of a list by its place
- `{ "step": "match", "key": "id", "value": "main" }`: the first entry of a list whose `id` is `main`. Better than `index` when the order can change.

## Displays of one value

- Number: `{ "kind": "number", "show": …, "format": …, "min": null, "max": null, "alert": { "when": "above", "warn": null, "critical": null } }`
  - `show`: `figure`, `bar`, `segments` (a bar of blocks), `ring`, `graph` (a line over time), `area` (a filled line) or `history` (bars over time). A number written as a text, such as `"21.5"`, is read as well.
  - `format`: `{ "type": "plain", "unit": "°C", "factor": 1, "decimals": 1 }` (`decimals`: 0 to 4, or null for automatic; `unit`: at most 12 characters), `{ "type": "bytes", "unit": "B", "perSecond": false }` (`unit` of the answer: `B`, `KB`, `MB`, `GB`) or `{ "type": "duration", "unit": "s" }` (`unit` of the answer: `ms`, `s`, `min`, `h`)
  - `min`, `max`: the ends of a bar or a ring (null: 0 and 100) or of an axis (null: automatic)
  - `alert`: from `warn` on the number is yellow, from `critical` on red; `when`: `above` or `below`
  - `min`, `max`, `warn` and `critical` are compared with the number after `factor`: when 1500 m is shown as 1.5 km, a limit of 2 km is 2, not 2000. For a duration they are seconds, for bytes the number of the answer.
  - `unknown` (optional): a number of the answer that stands for "not known"
- Yes or no: `{ "kind": "boolean", "meaning": "good" }`. `good`: true is green; `bad`: true is red; `neutral`: on or off. With `"history": true` it also shows the time before.
- Text: `{ "kind": "text" }`. An optional `pattern` is a regular expression; its groups are shown.
- Text with a dot: `{ "kind": "status", "good": "online" }`: green for this text, otherwise red. Also takes `pattern` and `"history": true`.
- Text as a coloured dot: `{ "kind": "colors", "colors": [{ "text": "failed", "color": "red" }, { "text": "waiting", "color": "yellow" }], "other": "gray" }`: up to 12 texts, compared as a whole and without regard to case; `other` is for every other text. Colours: `red`, `orange`, `yellow`, `purple`, `blue`, `green`, `gray`. The dot stands alone, or beside the text with `"withText": true`. Also takes `pattern`, whose result is compared, and `"history": true`.
- Time: `{ "kind": "time", "show": "clock" }`, or `date`, or `relative` ("3 h ago")
- Number of entries: `{ "kind": "count" }`, for a list inside an entry

## Display of a list

`{ "kind": "entries", … }` with all of these, also the ones that a `show` does not use. The `path` of the field leads to the list or object; the paths in here start at an entry.

- `form`: `list`, `map` (an object of similar objects; an entry is `{ "key": …, "value": … }`) or `columns` (an object of lists of the same length, such as `{ "day": […], "rain": […] }`; an entry is `{ "day": …, "rain": … }`)
- `show`: `table`, `tiles`, `chart` (a column per entry, of the first number in `columns`) or `single` (one number calculated from all entries)
- `filters`: at most 5 conditions `{ "path": …, "op": …, "value": "…" }`, all of which have to be met. `value` is always a text. `op`: `above`, `below`, `equal`, `unequal` (numbers), `is`, `isNot`, `contains` (texts, upper and lower case are the same), `yes`, `no`, `past`, `future`, `last`, `next` (times; the latter two within `value` hours), `present`, `missing`
- `sort`: null or `{ "path": …, "descending": true }`
- `name`: `{ "path": …, "display": … }`, what an entry is called; not shown for `single`
- `columns`: at most 6 of `{ "label": …, "path": …, "display": … }`; without `graph`, `area`, `history` and `ring`; `[]` for `single`
- `fn`: for `single`: `count`, `max`, `min`, `avg` or `sum`; otherwise `count`
- `of`: for `single`: the path to the number; otherwise `[]`
- `number`: for `single`: how the number is shown; otherwise a plain `figure`

## Example

```json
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
```

## What Glimmer does with a file

- It checks the whole file (at most 1 MiB) and asks the API only when you press **Load sample** or save.
- What it does not know is left out in the smallest piece that is still right without it, and is listed in the editor: a detail, a value, an attribute of a list, a whole list (for a condition or the name of its entries) or a section.
- A file with a higher `formatVersion` is refused. The number only rises when something that exists gets another meaning.
- `savedWith` is the version of Glimmer that wrote the file. It is only used in messages.
- As long as a name from `placeholders` is still in braces in the address, nothing is asked. Other braces belong to the address.
- Regular expressions run with a time limit. One that takes too long finds nothing.
- A file never has a user name, a password, a token, a value of the API or colours.
