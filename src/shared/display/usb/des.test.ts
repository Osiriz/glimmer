import { createCipheriv, createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { desCbcEncrypt } from "./des";

// OpenSSL without its legacy provider only has triple DES, which with three equal keys is DES.
function openssl(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Uint8Array {
  const cipher = createCipheriv("des-ede3-cbc", Buffer.concat([key, key, key]), iv).setAutoPadding(false);
  return Uint8Array.from(Buffer.concat([cipher.update(data), cipher.final()]));
}

const bytes = (seed: string, length: number) =>
  Uint8Array.from(createHash("shake256", { outputLength: length }).update(seed).digest());

describe("desCbcEncrypt", () => {
  it.each(["a", "b", "c", "d"])("encrypts like OpenSSL (%s)", (seed) => {
    const [key, iv, data] = [bytes(`${seed}-key`, 8), bytes(`${seed}-iv`, 8), bytes(seed, 504)];
    expect(desCbcEncrypt(key, iv, data)).toEqual(openssl(key, iv, data));
  });
});
