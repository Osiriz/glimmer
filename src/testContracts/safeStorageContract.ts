/**
 * The contract of `SourceEnvironment.safeStorage`: the encryption with a key file on the server, Electron's
 * `safeStorage` in the app. Checked alone and below the `KeyStore` that both variants use.
 */

import * as assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { KeyStore } from "../core/keyStore";
import type { SafeStorageLike } from "../core/keyStore";
import type { ContractCase } from "./contract";

/** What a case gets. */
export interface SafeStorageSubject {
  readonly safe: SafeStorageLike;
  /** An empty folder for the secret file. */
  readonly dir: string;
}

const SECRET = "Pässword-0123456789-abcdef";

/**
 * A store on the real file system.
 * @param subject the encryption and the folder
 * @param subject.safe the encryption
 * @param subject.dir the folder
 * @returns a store that has read nothing yet
 */
function openStore({ safe, dir }: SafeStorageSubject): KeyStore {
  return new KeyStore(path.join(dir, "secret.bin"), safe, fs, /^.{8,}$/);
}

/** What `KeyStore` relies on. */
export const SAFE_STORAGE_CONTRACT: readonly ContractCase<SafeStorageSubject>[] = [
  {
    name: "gives back what it encrypted and does not show it in the encrypted bytes",
    check: async ({ safe }) => {
      assert.equal(await safe.isAsyncEncryptionAvailable(), true);
      const encrypted = await safe.encryptStringAsync(SECRET);
      assert.equal(encrypted.includes(Buffer.from(SECRET, "utf8")), false);
      assert.equal((await safe.decryptStringAsync(encrypted)).result, SECRET);
    },
  },
  {
    name: "rejects bytes that were changed or that it never wrote",
    check: async ({ safe }) => {
      const changed = Buffer.from(await safe.encryptStringAsync(SECRET));
      changed[changed.length - 1] = changed[changed.length - 1]! ^ 0xff;
      await assert.rejects(safe.decryptStringAsync(changed));
      await assert.rejects(safe.decryptStringAsync(Buffer.from("not encrypted")));
    },
  },
  {
    name: "keeps a stored secret for the next start until it is cleared",
    check: async (subject) => {
      await openStore(subject).save(SECRET);
      const file = await fs.readFile(path.join(subject.dir, "secret.bin"));
      assert.equal(file.includes(Buffer.from(SECRET, "utf8")), false);
      const next = openStore(subject);
      assert.equal(await next.load(), SECRET);
      await next.clear();
      assert.equal(await openStore(subject).load(), null);
    },
  },
  {
    name: "reads a damaged secret file as no secret",
    check: async (subject) => {
      await openStore(subject).save(SECRET);
      await fs.writeFile(path.join(subject.dir, "secret.bin"), "damaged");
      assert.equal(await openStore(subject).load(), null);
    },
  },
];
