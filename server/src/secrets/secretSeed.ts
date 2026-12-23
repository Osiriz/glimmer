/**
 * Secrets from the environment: a key, token or password can be given as a variable
 * (`STEAM_API_KEY`) or as the path of a file (`STEAM_API_KEY_FILE`, a Docker secret). Such a value wins over the stored
 * one: at every start it is written into the encrypted store of its source, replacing what was there, so the source
 * modules keep reading their own `KeyStore` and know nothing about the environment. When both forms are given, the
 * file wins.
 *
 * A value that does not match the format of its secret is skipped with a warning that names the variable, never the
 * value.
 */

import * as path from "node:path";
import { KeyStore } from "../../../src/core/keyStore";
import type { KeyFileSystem, SafeStorageLike } from "../../../src/core/keyStore";
import { errorCode } from "../../../src/core/security";
import { SECRET_MODES, SOURCES } from "../../../src/sources/registry";
import { errorMessage } from "../../../src/shared/diagnostics/errorMessage";
import { redactPaths } from "../../../src/shared/diagnostics/redactPaths";

/** The part of fs/promises the seeding needs. */
export type SeedFs = KeyFileSystem & {
  readFile(file: string, encoding: "utf8"): Promise<string>;
  stat(file: string): Promise<{ readonly size: number; isFile(): boolean }>;
};

/** What {@link seedSecrets} needs. */
export interface SecretSeedOptions {
  /** The environment (process.env). */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** The data folder the stores live in. */
  readonly dataDir: string;
  readonly safeStorage: SafeStorageLike;
  readonly fs: SeedFs;
  readonly log: { info(message: string): void; warn(message: string): void };
}

/**
 * The value of a variable: from its `_FILE` path when given, else from the variable itself.
 * @param options the environment and the file system
 * @param variable the variable name
 * @returns the value, null when neither form is given, undefined when the file cannot be read
 */
async function readValue(options: SecretSeedOptions, variable: string): Promise<string | null | undefined> {
  const filePath = options.env[`${variable}_FILE`]?.trim();
  if (filePath) {
    try {
      // A trailing newline belongs to the file, not to the secret.
      return (await options.fs.readFile(filePath, "utf8")).replace(/[\r\n]+$/, "");
    } catch (error) {
      options.log.warn(
        `${variable}_FILE cannot be read (${errorCode(error)}); the variable is ignored. The file must be readable for uid 10001.`,
      );
      return undefined;
    }
  }
  const value = options.env[variable];
  return value === undefined || value === "" ? null : value;
}

/**
 * Write the secrets that the environment gives into the stores of their sources.
 * @param options the environment, the data folder, the encryption and the log
 * @returns the names of the variables that were applied (the values are never listed)
 */
export async function seedSecrets(options: SecretSeedOptions): Promise<string[]> {
  const applied: string[] = [];
  for (const mode of SECRET_MODES) {
    const spec = SOURCES[mode].secret;
    const value = await readValue(options, spec.variable);
    if (value === null || value === undefined) continue;
    if (!spec.pattern.test(value)) {
      options.log.warn(`${spec.variable} cannot be used: the format is wrong.`);
      continue;
    }
    const store = new KeyStore(
      path.join(options.dataDir, spec.file),
      options.safeStorage,
      options.fs,
      spec.pattern,
      spec.label,
      (reason) =>
        options.log.info(
          `The stored secret ${spec.file} cannot be read (${reason}); ${spec.variable} replaces it.`,
        ),
    );
    try {
      // The same value again needs no new file.
      if ((await store.load()) !== value) await store.save(value);
      applied.push(spec.variable);
    } catch (error) {
      options.log.warn(
        `${spec.variable} cannot be stored (${redactPaths(errorMessage(error))}); it is not used.`,
      );
    }
  }
  if (applied.length > 0) options.log.info(`Secrets from the environment: ${applied.join(", ")}.`);
  return applied;
}
