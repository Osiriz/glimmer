/**
 * A fake sysfs for the reader tests: a flat map of file paths to their trimmed content. Folders are whatever the
 * paths imply, so a test only writes the files it needs. Test code only; no server module imports it.
 */

import type { SysfsReader } from "../../display/sysfsPorts";

/**
 * Build a fake sysfs.
 * @param files the files by absolute path; null stands for a file that is listed but cannot be read (as Docker's
 *   masked RAPL files, or a sensor that fails)
 * @param links the resolved targets of symlinks by path
 * @returns the reader
 */
export function fakeSysfs(
  files: Readonly<Record<string, string | null>>,
  links: Readonly<Record<string, string>> = {},
): Pick<SysfsReader, "readText" | "list" | "realpath" | "exists"> {
  const paths = Object.keys(files);
  return {
    readText: (file) => files[file] ?? null,
    list: (folder) => {
      const prefix = `${folder}/`;
      const names = paths.flatMap((file) =>
        file.startsWith(prefix) ? [file.slice(prefix.length).replace(/\/.*$/s, "")] : [],
      );
      return [...new Set(names)];
    },
    realpath: (file) => links[file] ?? null,
    exists: (file) => file in files || paths.some((path) => path.startsWith(`${file}/`)),
  };
}
