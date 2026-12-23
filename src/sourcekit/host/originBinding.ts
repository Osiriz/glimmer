/**
 * A stored secret belongs to the address it was typed for (D78): the password of Pi-hole, the key of Unraid and the
 * login of LibreHardwareMonitor go to a host that the page names, so without this a page that was taken over could name
 * a host of its own and be sent the secret. The first start after the secret was saved binds it to that address; for
 * another address it has to be typed again. Nothing is deleted: back at the old address the secret works as before.
 *
 * The address itself is no secret and is stored as plain text next to the secret.
 */

import type { KeyFileSystem } from "../../core/keyStore";
import { errorCode } from "../../core/security";
import { t } from "../../shared/i18n/translate";

/** Remembers which address a secret was typed for. */
export class OriginBinding {
  private readonly file: string;
  private readonly fs: KeyFileSystem;

  /**
   * @param file absolute path of the file with the address
   * @param fs the file system
   */
  constructor(file: string, fs: KeyFileSystem) {
    this.file = file;
    this.fs = fs;
  }

  /**
   * Whether the stored secret may go to an address. The first address asked for after {@link reset} is remembered (also
   * for a secret that an older version saved).
   * @param origin the address, as an origin
   * @returns true when the secret belongs to it
   * @throws Error when the file cannot be read or written: an unknown address is no permission
   */
  async allows(origin: string): Promise<boolean> {
    try {
      const bound = await this.read();
      if (bound !== null) return bound === origin;
      await this.fs.writeFile(this.file, Buffer.from(origin, "utf8"));
      return true;
    } catch (error) {
      // The message of a file error quotes the path; the user gets the code only.
      throw new Error(t("error.addressFile", { code: errorCode(error) }), { cause: error });
    }
  }

  /**
   * Read the remembered address.
   * @returns the address, null when there is none yet
   */
  private async read(): Promise<string | null> {
    try {
      return (await this.fs.readFile(this.file)).toString("utf8");
    } catch (error) {
      if (errorCode(error) === "ENOENT") return null;
      throw error;
    }
  }

  /** Forget the address: the secret was typed again or deleted. */
  async reset(): Promise<void> {
    await this.fs.rm(this.file, { force: true });
  }
}
