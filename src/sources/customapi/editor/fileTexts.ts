/** What the editor says about a file. */

import { isNewerVersion } from "../../../shared/app/update";
import { t } from "../../../shared/i18n/translate";
import { withoutPrivate } from "../fileAddress";
import type { LeftOut, SourceFile } from "../sourceFile";

/** The most parts that are listed. */
const LISTED = 12;

/**
 * Say what one part is that was left out, and where.
 * @param part the part
 * @returns the text
 */
function partText(part: LeftOut): string {
  const { what, name, place } = part;
  return [...place, t(`customapi.fileLeft.${what}`, { name })].join(" › ");
}

/**
 * Say what was left out of a file.
 * @param file the file
 * @param version the version of Glimmer that read it
 * @returns why, and the parts; null when nothing is missing
 */
export function leftOutTexts(
  file: Pick<SourceFile, "leftOut" | "savedWith">,
  version: string,
): { readonly reason: string; readonly parts: readonly string[] } | null {
  const { leftOut, savedWith } = file;
  if (leftOut.length === 0) return null;
  const isNewer = savedWith !== null && /^\d/.test(savedWith) && isNewerVersion(savedWith, version);
  const more = leftOut.length - LISTED;
  return {
    reason: isNewer ? t("customapi.fileLeftNewer", { version: savedWith }) : t("customapi.fileLeft"),
    parts: [
      ...leftOut.slice(0, LISTED).map(partText),
      ...(more > 0 ? [t("customapi.fileLeftMore", { count: more })] : []),
    ],
  };
}

/**
 * Whether a note may say something that belongs to one user only.
 * @param note the note
 * @returns true for an address with a value or a home network in it, and for what looks like a key
 */
export function tellsPrivate(note: string): boolean {
  return withoutPrivate(note) !== note;
}
