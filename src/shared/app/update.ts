/**
 * The update check (D84): the version numbers it compares and what the main process tells the page. Only a version
 * number is ever taken from GitHub's answer; the address of the release page is built from it here.
 */

import * as z from "zod";

/** The newest published release (drafts and pre-releases are left out by GitHub). */
export const LATEST_RELEASE_URL = "https://api.github.com/repos/Osiriz/glimmer/releases/latest";

const RELEASE_PAGE_URL = "https://github.com/Osiriz/glimmer/releases/tag/v";

/** `X.Y.Z` with plain numbers: a tag of any other shape is not a version of ours. */
export const VersionSchema = z.string().regex(/^\d{1,6}\.\d{1,6}\.\d{1,6}$/);

/** The part of GitHub's answer that is used: the tag `vX.Y.Z`, read as the version `X.Y.Z`. */
export const LatestReleaseSchema = z.object({
  tag_name: z
    .string()
    .startsWith("v")
    .transform((tag) => tag.slice(1))
    .pipe(VersionSchema),
});

/** What the page shows. */
export const UpdateStatusSchema = z.object({
  /** Whether the app looks for a new version by itself. */
  automatic: z.boolean(),
  /** The newer version that was found, or null. */
  available: VersionSchema.nullable(),
});
export type UpdateStatus = z.infer<typeof UpdateStatusSchema>;

/** How a check ended: a newer version exists, this one is the newest, or there was no usable answer. */
export const UpdateCheckResultSchema = z.enum(["available", "current", "failed"]);
export type UpdateCheckResult = z.infer<typeof UpdateCheckResultSchema>;

/**
 * Whether a version is newer than another one.
 * @param candidate the version to look at (`X.Y.Z`)
 * @param current the version to compare with (`X.Y.Z`)
 * @returns true when the candidate is newer
 */
export function isNewerVersion(candidate: string, current: string): boolean {
  return candidate.localeCompare(current, "en", { numeric: true }) > 0;
}

/**
 * The page of a release.
 * @param version the version (`X.Y.Z`)
 * @returns its address on GitHub
 */
export function releasePageUrl(version: string): string {
  return `${RELEASE_PAGE_URL}${version}`;
}
