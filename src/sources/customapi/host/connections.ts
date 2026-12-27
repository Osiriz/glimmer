/** The stored addresses and logins of the own cards: one encrypted file per card. */

import { readdir } from "node:fs/promises";
import type { KeyStore } from "../../../core/keyStore";
import { openKeyStore } from "../../../sourcekit/host/secretStores";
import type { SourceEnvironment } from "../../../sourcekit/host/sourceEnvironment";
import { FIRST_CARD_ID, OwnCardIdSchema } from "../ownCards";
import { customapiSource } from "../source";

const { secret } = customapiSource;

/**
 * The file of a card. The first one keeps the name of the version with a single card.
 * @param id the id of the card
 * @returns the name of the file
 */
function fileOf(id: string): string {
  return id === FIRST_CARD_ID ? secret.file : `customapi-${id}.bin`;
}

/**
 * The card a file belongs to.
 * @param file the name of a file in the data folder
 * @returns the id, null for any other file
 */
export function cardOfFile(file: string): string | null {
  if (file === secret.file) return FIRST_CARD_ID;
  const id = /^customapi-(.+)\.bin$/.exec(file)?.[1];
  return id !== undefined && id !== FIRST_CARD_ID && OwnCardIdSchema.safeParse(id).success ? id : null;
}

/** The stores of all cards. */
export class ConnectionStores {
  private readonly env: SourceEnvironment;
  private readonly log: { warn(message: string): void };
  private readonly stores = new Map<string, KeyStore>();

  /**
   * @param env the encryption and the data folder of the platform
   * @param log told when a stored address cannot be used
   */
  constructor(env: SourceEnvironment, log: { warn(message: string): void }) {
    this.env = env;
    this.log = log;
  }

  /**
   * The store of a card.
   * @param id the id of the card
   * @returns the store
   */
  of(id: string): KeyStore {
    const known = this.stores.get(id);
    if (known !== undefined) return known;
    const store = openKeyStore(this.env, { ...secret, file: fileOf(id) }, this.log);
    this.stores.set(id, store);
    return store;
  }

  /**
   * The cards with an address that can be used.
   * @returns their ids
   */
  async stored(): Promise<string[]> {
    // Without the folder nothing was stored yet.
    const files = await readdir(this.env.dataDir).catch(() => []);
    const ids = files.map(cardOfFile).filter((id) => id !== null);
    const texts = await Promise.all(ids.map((id) => this.of(id).load()));
    return ids.filter((_, index) => texts[index] !== null);
  }
}
