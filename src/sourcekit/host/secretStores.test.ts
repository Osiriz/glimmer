import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SourceSecret } from "../sourceDescriptor";
import { openKeyStore, openOriginBinding } from "./secretStores";
import type { SourceEnvironment } from "./sourceEnvironment";

const secret: SourceSecret = {
  file: "test-key.bin",
  pattern: /^[a-z]+$/,
  label: "secret.apiKey",
  variable: "TEST_KEY",
  optional: false,
  address: null,
};
let dataDir: string;
let env: SourceEnvironment;

beforeEach(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "glimmer-secrets-"));
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (text: string) => Buffer.from(text, "utf8"),
    decryptString: () => {
      throw new Error(`cannot decrypt ${dataDir}`);
    },
  };
  env = { dataDir, safeStorage } as unknown as SourceEnvironment;
});
afterEach(async () => {
  await fs.rm(dataDir, { recursive: true, force: true });
});

describe("openKeyStore", () => {
  it("logs a stored secret that cannot be used by its file name, without the path", async () => {
    await fs.writeFile(path.join(dataDir, secret.file), "damaged");
    const log = { warn: vi.fn() };
    expect(await openKeyStore(env, secret, log).load()).toBeNull();
    expect(log.warn).toHaveBeenCalledTimes(1);
    const line = String(log.warn.mock.calls[0]?.[0]);
    expect(line).toContain(secret.file);
    expect(line).toContain("(decrypt)");
    expect(line).not.toContain(dataDir);
  });

  it("logs nothing when no secret was saved yet", async () => {
    const log = { warn: vi.fn() };
    expect(await openKeyStore(env, secret, log).load()).toBeNull();
    expect(log.warn).not.toHaveBeenCalled();
  });
});

describe("openOriginBinding", () => {
  it("remembers the address in the data folder", async () => {
    const address = { file: "pihole-origin.txt", origin: () => null };
    expect(await openOriginBinding(env, address).allows("http://192.168.1.53")).toBe(true);
    expect(await openOriginBinding(env, address).allows("http://192.168.1.54")).toBe(false);
  });
});
