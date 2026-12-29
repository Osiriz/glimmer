/**
 * The address of a new GitHub issue with the fields of the issue form that are known. The report itself goes through the
 * clipboard: GitHub refuses a long address.
 */

/** The values of the `variant` dropdown of the issue form. */
export type IssueVariant = "Windows app" | "Docker";

/** The header of the server's report answer that carries the address of the issue form. */
export const ISSUE_URL_HEADER = "X-Issue-Url";

const NEW_ISSUE_URL = "https://github.com/Osiriz/glimmer/issues/new";

/**
 * Whether a text is the address of a new issue of this project, so that the server page takes no other link.
 * @param value the text
 * @returns whether it is
 */
export function isIssueUrl(value: unknown): value is string {
  return typeof value === "string" && value.startsWith(`${NEW_ISSUE_URL}?`);
}

/**
 * Build the address.
 * @param fields what fills the form
 * @param fields.variant the variant of the app
 * @param fields.display the name of the display, from `displayName`; left out when it is not known
 * @returns the address
 */
export function issueUrl({ variant, display }: { variant: IssueVariant; display?: string }): string {
  const query = new URLSearchParams({ template: "bug_report.yml", variant });
  if (display !== undefined) query.set("display", display);
  return `${NEW_ISSUE_URL}?${query.toString()}`;
}
