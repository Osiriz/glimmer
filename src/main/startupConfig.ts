/**
 * Reading and writing the start-up config file (see shared/app/startupConfig.ts). The file system is
 * injected so the tests need no disk.
 */

import * as fs from "node:fs";
import {
  DEFAULT_STARTUP_CONFIG,
  parseStartupConfig,
  serializeStartupConfig,
} from "../shared/app/startupConfig";
import type { StartupConfig } from "../shared/app/startupConfig";

/** The file operations used (the `node:fs` module satisfies it). */
export interface StartupFs {
  readFileSync(path: string, encoding: "utf8"): string;
  writeFileSync(path: string, data: string, encoding: "utf8"): void;
  renameSync(from: string, to: string): void;
}

/**
 * Read the config; never throws.
 * @param file the absolute path of the config file
 * @param fsApi the file system (default: the real one)
 * @returns the stored config, or the defaults when the file is missing, unreadable or invalid
 */
export function readStartupConfig(file: string, fsApi: StartupFs = fs): StartupConfig {
  try {
    return parseStartupConfig(fsApi.readFileSync(file, "utf8"));
  } catch {
    return DEFAULT_STARTUP_CONFIG;
  }
}

/**
 * Store the config. The file is written next to its final name first and then renamed, so a crash
 * in between leaves the old file instead of half a new one.
 * @param file the absolute path of the config file
 * @param config the config to store
 * @param fsApi the file system (default: the real one)
 * @throws Error when the file cannot be written
 */
export function writeStartupConfig(file: string, config: StartupConfig, fsApi: StartupFs = fs): void {
  const temporary = `${file}.tmp`;
  fsApi.writeFileSync(temporary, serializeStartupConfig(config), "utf8");
  fsApi.renameSync(temporary, file);
}
