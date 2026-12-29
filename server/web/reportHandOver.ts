/**
 * How the problem report leaves the page: to the clipboard, or, where a browser allows neither way of copying, as a file
 * that is attached to the issue.
 */

/** The ways a page has. */
export interface HandOverDeps {
  /** Copy a text; false when it did not work. */
  readonly copy: (text: string) => Promise<boolean>;
  /** Save a text as a file. */
  readonly save: (text: string) => void;
}

/**
 * Hand the report over.
 * @param text the report
 * @param deps the ways of the page
 * @returns where it is now
 */
export async function handOverReport(text: string, deps: HandOverDeps): Promise<"copied" | "saved"> {
  if (await deps.copy(text).catch(() => false)) return "copied";
  deps.save(text);
  return "saved";
}
