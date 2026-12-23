/**
 * Reading and writing the start-up config file (see shared/app/startupConfig.ts). The file system is
 * injected so the tests need no disk.
 */

import * as fs from "node:fs";
import { errorCode } from "../core/security";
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
 * @param onUnreadable told the error code when the file exists but cannot be read
 * @returns the stored config, or the defaults when the file is missing, unreadable or invalid
 */
export function readStartupConfig(
  file: string,
  fsApi: StartupFs = fs,
  onUnreadable?: (code: string) => void,
): StartupConfig {
  try {
    return parseStartupConfig(fsApi.readFileSync(file, "utf8"));
  } catch (error) {
    const code = errorCode(error);
    if (code !== "ENOENT") onUnreadable?.(code);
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

/**
 * Change some choices and keep the others. A file that exists but cannot be read right now (locked by a virus scanner)
 * refuses the change: writing the defaults over it would reset the other choices, such as a disabled update check. A
 * missing or broken file starts from the defaults, or the user could never save again.
 * @param file the absolute path of the config file
 * @param change the new choices
 * @param fsApi the file system (default: the real one)
 * @throws Error when the file cannot be read or written; its message holds the error code and not the path
 */
export function updateStartupConfig(
  file: string,
  change: Partial<StartupConfig>,
  fsApi: StartupFs = fs,
): void {
  let unreadable: string | null = null;
  const current = readStartupConfig(file, fsApi, (code) => (unreadable = code));
  if (unreadable !== null) throw new Error(`The choice could not be saved (reading: ${unreadable}).`);
  try {
    writeStartupConfig(file, { ...current, ...change }, fsApi);
  } catch (error) {
    // The system's message names the path (and with it the user name): only the code goes on.
    throw new Error(`The choice could not be saved (${errorCode(error)}).`, { cause: error });
  }
}
