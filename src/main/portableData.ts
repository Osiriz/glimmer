/**
 * The portable build keeps its data next to the executable (D58). electron-builder's portable target unpacks the
 * app into a temporary folder and runs it from there, so the folder Electron would use for its data (`userData`) and
 * the executable the user started are two different places. The launcher tells the app where the real executable
 * is through two environment variables; this module turns them into the data folder and the autostart path.
 *
 * Electron-free on purpose: the file system and the app's path setters are injected, so the tests need neither.
 */

import * as nodeFs from "node:fs";
import * as path from "node:path";

/** Name of the data folder next to the portable executable. */
export const PORTABLE_DATA_DIR_NAME = "GlimmerData";

/** Set by electron-builder's portable launcher: the folder that holds the portable executable. */
const PORTABLE_DIR_VARIABLE = "PORTABLE_EXECUTABLE_DIR";

/** Set by electron-builder's portable launcher: the portable executable itself. */
const PORTABLE_FILE_VARIABLE = "PORTABLE_EXECUTABLE_FILE";

/** File written and removed again to find out whether the data folder can be written to. */
const WRITE_PROBE_NAME = ".write-test";

/** The environment the variables are read from (`process.env` satisfies it). */
export type Environment = Readonly<Record<string, string | undefined>>;

/** The file-system calls the data folder check needs (`node:fs` satisfies it). */
export interface PortableFs {
  mkdirSync(directory: string, options: { recursive: true }): unknown;
  writeFileSync(file: string, data: string): void;
  rmSync(file: string, options: { force: true }): void;
}

/** The part of Electron's `app` that moves the data folders (it satisfies it). */
export interface PortableAppPaths {
  setPath(name: "userData" | "sessionData", value: string): void;
  setAppLogsPath(value: string): void;
}

/**
 * Read an environment variable that must hold an absolute path.
 * @param env the environment
 * @param name the variable's name
 * @returns the path, or null when the variable is missing, empty or not absolute
 */
function absolutePathVariable(env: Environment, name: string): string | null {
  const value = env[name];
  return value !== undefined && value !== "" && path.isAbsolute(value) ? value : null;
}

/**
 * The portable executable the user started (not the temporary copy the app runs from).
 * @param env the environment
 * @returns its absolute path, or null when this is not a portable run
 */
export function portableExecutable(env: Environment): string | null {
  return absolutePathVariable(env, PORTABLE_FILE_VARIABLE);
}

/**
 * The data folder of a portable run: `GlimmerData` next to the portable executable, created when it is missing.
 * @param env the environment
 * @param fsApi the file system (default: the real one)
 * @returns the folder, or null when this is not a portable run or the folder cannot be created or written to (a
 *   read-only drive, a protected folder): the app then keeps Electron's usual data folder
 */
export function resolvePortableDataDir(env: Environment, fsApi: PortableFs = nodeFs): string | null {
  const executableDir = absolutePathVariable(env, PORTABLE_DIR_VARIABLE);
  if (executableDir === null) return null;
  const directory = path.join(executableDir, PORTABLE_DATA_DIR_NAME);
  const probe = path.join(directory, WRITE_PROBE_NAME);
  try {
    fsApi.mkdirSync(directory, { recursive: true });
    // Writing a file is the only reliable test: on Windows the access check ignores the folder's permissions.
    fsApi.writeFileSync(probe, "");
  } catch {
    return null;
  }
  try {
    fsApi.rmSync(probe, { force: true });
  } catch {
    // The folder can be written to; a probe that stays behind does no harm.
  }
  return directory;
}

/**
 * Move every folder the app writes to into the portable data folder: its data (`userData`), what the web pages
 * store (`sessionData`: settings, cookies, caches) and the log file. Must run before the app first asks for one of
 * these paths and before `ready`. Does nothing for an installed or a development run.
 * @param appPaths Electron's `app`
 * @param env the environment (default: the process's)
 * @param fsApi the file system (default: the real one)
 * @returns the data folder in use, or null when the usual one stays
 */
export function usePortableData(
  appPaths: PortableAppPaths,
  env: Environment = process.env,
  fsApi: PortableFs = nodeFs,
): string | null {
  const directory = resolvePortableDataDir(env, fsApi);
  if (directory === null) return null;
  appPaths.setPath("userData", directory);
  appPaths.setPath("sessionData", directory);
  appPaths.setAppLogsPath(path.join(directory, "logs"));
  return directory;
}
