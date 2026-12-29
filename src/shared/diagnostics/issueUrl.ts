/**
 * The address of a new GitHub issue with the fields of the issue form that are known. The report itself goes through the
 * clipboard: GitHub refuses a long address.
 */

/** The values of the `variant` dropdown of the issue form. */
export type IssueVariant = "Windows app" | "Docker";

const NEW_ISSUE_URL = "https://github.com/Osiriz/glimmer/issues/new";

/**
 * Build the address.
 * @param fields what fills the form
 * @param fields.variant the variant of the app
 * @param fields.display the name of the display, from `displayName`
 * @returns the address
 */
export function issueUrl({ variant, display }: { variant: IssueVariant; display: string }): string {
  const query = new URLSearchParams({ template: "bug_report.yml", variant, display });
  return `${NEW_ISSUE_URL}?${query.toString()}`;
}
