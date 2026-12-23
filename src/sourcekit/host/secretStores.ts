/** Opens the files of a source's secret (their names and formats are in the `source.ts` of the source). */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { BoundAddress, SourceSecret } from "../sourceDescriptor";
import { KeyStore } from "../../core/keyStore";
import { OriginBinding } from "./originBinding";
import type { SourceEnvironment } from "./sourceEnvironment";

/**
 * The encrypted store of a secret.
 * @param env the encryption and the data folder of the platform
 * @param secret the secret of the source table
 * @param log told when the stored secret cannot be used (the name of the file and a code, never a path)
 * @returns the store
 */
export function openKeyStore(
  env: SourceEnvironment,
  secret: SourceSecret,
  log: { warn(message: string): void },
): KeyStore {
  return new KeyStore(
    path.join(env.dataDir, secret.file),
    env.safeStorage,
    fs,
    secret.pattern,
    secret.label,
    (reason) =>
      log.warn(
        `The stored secret ${secret.file} cannot be used (${reason}); the source acts as if there was none.`,
      ),
  );
}

/**
 * The address a secret belongs to.
 * @param env the data folder of the platform
 * @param address the address of the source table
 * @returns the binding
 */
export function openOriginBinding(env: SourceEnvironment, address: BoundAddress): OriginBinding {
  return new OriginBinding(path.join(env.dataDir, address.file), fs);
}
