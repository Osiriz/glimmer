/**
 * The data folder of the server (the Docker volume `/data`): where its files live, and the check at start
 * that the folder exists, is private (mode 0700) and can be written.
 */

import * as path from "node:path";
import { errorCode } from "../../../src/core/security";
import { STARTUP_CONFIG_FILE } from "../../../src/shared/app/startupConfig";

/** The file system calls the data folder needs (node:fs/promises in production, a fake in tests). */
export interface DataDirFs {
  mkdir(dir: string, options: { recursive: true; mode: number }): Promise<unknown>;
  chmod(target: string, mode: number): Promise<void>;
  access(target: string, mode: number): Promise<void>;
}

/** The files and folders inside the data folder. */
export interface DataLayout {
  /** The data folder itself. */
  readonly root: string;
  /** The settings. */
  readonly settingsFile: string;
  /** The previous settings, kept by every write. */
  readonly settingsBackupFile: string;
  /** Whether the server looks for a new version by itself (the start-up file of the Windows app; only that choice counts). */
  readonly startupFile: string;
  /** The key of the secret store when `SECRET_KEY_FILE` is not set. */
  readonly secretKeyFile: string;
  /** The encrypted record of the page's PIN; without it the page has to be set up again. */
  readonly pinFile: string;
  /** The persistent browser storage of the website mode. */
  readonly browserProfileDir: string;
}

/** The file of the page's PIN; deleting it is how a forgotten PIN is reset. */
export const PIN_FILE_NAME = "page-pin.bin";

/** Owner only: the folder holds the encrypted secrets and their key. */
export const DATA_DIR_MODE = 0o700;

/** `fs.constants.W_OK`, spelled out so that the module needs no runtime import of node:fs. */
const WRITABLE = 2;

/**
 * Where the server keeps its files.
 * @param root the data folder
 * @returns the paths inside it
 */
export function dataLayout(root: string): DataLayout {
  return {
    root,
    settingsFile: path.join(root, "settings.json"),
    settingsBackupFile: path.join(root, "settings.json.bak"),
    startupFile: path.join(root, STARTUP_CONFIG_FILE),
    secretKeyFile: path.join(root, "secret.key"),
    pinFile: path.join(root, PIN_FILE_NAME),
    browserProfileDir: path.join(root, "browser"),
  };
}

/** The outcome of {@link prepareDataDir}. */
export interface PreparedDataDir {
  readonly layout: DataLayout;
  /** False when the mode could not be set (a bind mount owned by someone else): the caller warns. */
  readonly private: boolean;
}

/**
 * Create the data folder if it is missing, make it private and check that it can be written.
 * @param root the data folder
 * @param fs the file system
 * @returns the layout of the folder and whether it could be made private
 * @throws Error when the folder cannot be created or written (the message names no path)
 */
export async function prepareDataDir(root: string, fs: DataDirFs): Promise<PreparedDataDir> {
  try {
    await fs.mkdir(root, { recursive: true, mode: DATA_DIR_MODE });
    await fs.access(root, WRITABLE);
  } catch (cause) {
    throw new Error(
      `The data folder (DATA_DIR) cannot be created or written (${errorCode(cause)}). It must belong to uid 10001: run "chown -R 10001:10001" on the folder or volume that is mounted there.`,
      { cause },
    );
  }
  const isPrivate = await fs.chmod(root, DATA_DIR_MODE).then(
    () => true,
    () => false,
  );
  return { layout: dataLayout(root), private: isPrivate };
}
