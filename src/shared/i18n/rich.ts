/**
 * The little markup of the long texts (info panels): `**bold**` and `` `code` ``. Nothing else is
 * recognized, so a text can never bring HTML or a script into the page; the DOM side builds
 * elements from the parts and sets their text (no `innerHTML`).
 */

/** One piece of a text: plain, bold or code. */
export interface RichPart {
  readonly kind: "text" | "bold" | "code";
  readonly text: string;
}

const MARKERS: ReadonlyArray<{ readonly kind: "bold" | "code"; readonly marker: string }> = [
  { kind: "bold", marker: "**" },
  { kind: "code", marker: "`" },
];

/**
 * Split a text into plain, bold and code parts. A marker without its partner stays plain text.
 * @param text the text with `**bold**` and `` `code` ``
 * @returns the parts in order; empty parts are left out
 */
export function parseRich(text: string): RichPart[] {
  const parts: RichPart[] = [];
  let plain = "";
  let index = 0;
  while (index < text.length) {
    const found = MARKERS.find(({ marker }) => text.startsWith(marker, index));
    const close = found ? text.indexOf(found.marker, index + found.marker.length) : -1;
    if (found && close > index + found.marker.length) {
      if (plain !== "") parts.push({ kind: "text", text: plain });
      plain = "";
      parts.push({ kind: found.kind, text: text.slice(index + found.marker.length, close) });
      index = close + found.marker.length;
    } else {
      plain += text[index];
      index += 1;
    }
  }
  if (plain !== "") parts.push({ kind: "text", text: plain });
  return parts;
}
