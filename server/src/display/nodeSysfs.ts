/**
 * The {@link SysfsReader} over the real file system. sysfs files are tiny and in memory, so synchronous reads are fine;
 * every failure becomes "not there" (a device that vanishes while it is read is the normal case after an unplug).
 */

import * as fs from "node:fs";
import type { SysfsReader } from "./sysfsPorts";

/** Reads sysfs and /dev with node:fs. */
export const nodeSysfs: SysfsReader = {
  readText: (file) => {
    try {
      return fs.readFileSync(file, "utf8").trim();
    } catch {
      return null;
    }
  },
  list: (folder) => {
    try {
      return fs.readdirSync(folder);
    } catch {
      return [];
    }
  },
  exists: (file) => fs.existsSync(file),
  realpath: (file) => {
    try {
      return fs.realpathSync(file);
    } catch {
      return null;
    }
  },
};
