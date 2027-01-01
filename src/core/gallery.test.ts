import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { GalleryAccess } from "./gallery";
import type { GalleryFileSystem } from "./gallery";

const ROOT = path.resolve("pics");
const STATE = path.resolve("state", "gallery.json");

/**
 * An fs-style error with a code.
 * @param code the error code, e.g. ENOENT
 * @returns the error
 */
function missing(code: string): Error {
  return Object.assign(new Error(code), { code });
}

interface FakeEntry {
  readonly size?: number;
  readonly dir?: boolean;
  /** realpath() result, when it differs from the path (a link). */
  readonly linkTo?: string;
  readonly content?: string;
  /** readFile() of this file fails. */
  readonly unreadable?: boolean;
}

/**
 * An in-memory file system plus the gallery on top of it.
 * @param entries files and folders by absolute path
 * @param options failing writes, a pre-saved state file
 * @returns the gallery, the fake fs state and the warnings
 */
function setup(entries: Record<string, FakeEntry>, options: { failWrite?: boolean; state?: string } = {}) {
  const files = new Map<string, FakeEntry>(Object.entries(entries));
  const texts = new Map<string, string>();
  if (options.state !== undefined) texts.set(STATE, options.state);
  const warnings: string[] = [];
  const handles = { opened: 0, closed: 0, flags: [] as string[] };
  const fs: GalleryFileSystem = {
    readdir: (folder) => {
      const prefix = `${folder}${path.sep}`;
      const names = [...files.keys()]
        .filter((file) => file.startsWith(prefix) && !file.slice(prefix.length).includes(path.sep))
        .map((file) => file.slice(prefix.length));
      return Promise.resolve(names);
    },
    realpath: (target) => {
      const entry = files.get(target);
      if (!entry) return Promise.reject(missing("ENOENT"));
      return Promise.resolve(entry.linkTo ?? target);
    },
    stat: (target) => {
      const entry = files.get(target);
      if (!entry) return Promise.reject(missing("ENOENT"));
      return Promise.resolve({
        isFile: () => !entry.dir,
        isDirectory: () => entry.dir === true,
        size: entry.size ?? 10,
      });
    },
    readFile: ((target: string, encoding?: "utf8") => {
      if (encoding === "utf8") {
        const text = texts.get(target);
        return text === undefined ? Promise.reject(missing("ENOENT")) : Promise.resolve(text);
      }
      const entry = files.get(target);
      if (!entry || entry.unreadable) return Promise.reject(missing("EIO"));
      return Promise.resolve(Buffer.from(entry.content ?? "x"));
    }) as GalleryFileSystem["readFile"],
    writeFile: (target, data) => {
      if (options.failWrite) return Promise.reject(missing("EACCES"));
      texts.set(target, data);
      return Promise.resolve();
    },
    open: (target, flags) => {
      handles.flags.push(flags);
      const entry = files.get(target);
      if (!entry) return Promise.reject(missing("ENOENT"));
      handles.opened++;
      const content = Buffer.from(entry.content ?? "x");
      return Promise.resolve({
        stat: () => Promise.resolve({ isFile: () => !entry.dir, size: entry.size ?? content.length }),
        read: (buffer: Buffer, offset: number, length: number, position: number) => {
          if (entry.unreadable) return Promise.reject(missing("EIO"));
          const bytesRead = content.copy(buffer, offset, position, position + length);
          return Promise.resolve({ bytesRead });
        },
        close: () => {
          handles.closed++;
          return Promise.resolve();
        },
      });
    },
  };
  const gallery = new GalleryAccess({ fs, stateFile: STATE, log: { warn: (m) => warnings.push(m) } });
  return { gallery, texts, warnings, handles };
}

const folder = (): Record<string, FakeEntry> => ({
  [ROOT]: { dir: true },
  [path.join(ROOT, "b10.png")]: {},
  [path.join(ROOT, "b2.PNG")]: {},
  [path.join(ROOT, "notes.txt")]: {},
});

describe("GalleryAccess.scan", () => {
  it("takes every image format the settings name", async () => {
    const images = ["1.jpg", "2.jpeg", "3.png", "4.gif", "5.bmp", "6.webp"].map((name) =>
      path.join(ROOT, name),
    );
    const files = [...images, path.join(ROOT, "7.svg"), path.join(ROOT, "webp")];
    const { gallery } = setup({
      [ROOT]: { dir: true },
      ...Object.fromEntries(files.map((file) => [file, {}])),
    });
    expect((await gallery.scan(ROOT)).files).toEqual(images);
  });

  it("lists only images, in natural order", async () => {
    const { gallery } = setup(folder());
    const result = await gallery.scan(ROOT);
    expect(result.files).toEqual([path.join(ROOT, "b2.PNG"), path.join(ROOT, "b10.png")]);
  });
});

describe("GalleryAccess.adoptPickedFolder", () => {
  it("scans and remembers the folder as trusted", async () => {
    const { gallery, texts } = setup(folder());
    await gallery.adoptPickedFolder(ROOT);
    expect(JSON.parse(texts.get(STATE) ?? "null")).toEqual({ folder: ROOT });
  });

  it("only warns (with a code) when the choice cannot be saved, and still uses the folder now", async () => {
    const { gallery, warnings } = setup(folder(), { failWrite: true });
    const result = await gallery.adoptPickedFolder(ROOT);
    expect(result.files).toEqual([path.join(ROOT, "b2.PNG"), path.join(ROOT, "b10.png")]);
    await expect(gallery.readImage(path.join(ROOT, "b10.png"))).resolves.toMatch(/^data:image\/png;base64,/);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("EACCES");
  });

  it("fails when the folder cannot be read", async () => {
    const { gallery } = setup({});
    await expect(gallery.adoptPickedFolder(ROOT)).rejects.toThrow();
  });
});

describe("GalleryAccess.useSavedFolder", () => {
  it("refuses a folder when none was ever confirmed", async () => {
    const { gallery } = setup(folder());
    await expect(gallery.useSavedFolder(ROOT)).rejects.toThrow();
  });

  it("refuses network paths", async () => {
    const { gallery } = setup(folder(), { state: JSON.stringify({ folder: "\\\\host\\share" }) });
    await expect(gallery.useSavedFolder("\\\\host\\share")).rejects.toThrow();
  });

  it("refuses a folder other than the confirmed one", async () => {
    const { gallery } = setup(folder(), { state: JSON.stringify({ folder: ROOT }) });
    await expect(gallery.useSavedFolder(path.resolve("elsewhere"))).rejects.toThrow();
  });

  it("treats a corrupt state file as 'nothing confirmed'", async () => {
    const { gallery } = setup(folder(), { state: "{not json" });
    await expect(gallery.useSavedFolder(ROOT)).rejects.toThrow();
  });

  it("restores the confirmed folder", async () => {
    const { gallery } = setup(folder(), { state: JSON.stringify({ folder: ROOT }) });
    const result = await gallery.useSavedFolder(ROOT);
    expect(result.files).toHaveLength(2);
  });

  it("fails when the confirmed folder is gone", async () => {
    const { gallery } = setup({}, { state: JSON.stringify({ folder: ROOT }) });
    await expect(gallery.useSavedFolder(ROOT)).rejects.toThrow();
  });

  it("fails when the confirmed path is no longer a folder", async () => {
    const { gallery } = setup({ [ROOT]: {} }, { state: JSON.stringify({ folder: ROOT }) });
    await expect(gallery.useSavedFolder(ROOT)).rejects.toThrow();
  });

  it("reads the state file only once", async () => {
    const { gallery, texts } = setup(folder(), { state: JSON.stringify({ folder: ROOT }) });
    await gallery.useSavedFolder(ROOT);
    texts.delete(STATE);
    await expect(gallery.useSavedFolder(ROOT)).resolves.toBeDefined();
  });
});

describe("GalleryAccess.readImage", () => {
  it("refuses every read before a folder was scanned", async () => {
    const { gallery } = setup(folder());
    await expect(gallery.readImage(path.join(ROOT, "b2.PNG"))).rejects.toThrow();
  });

  it("returns an image as a data URL with its MIME type", async () => {
    const { gallery } = setup(folder());
    await gallery.scan(ROOT);
    const url = await gallery.readImage(path.join(ROOT, "b10.png"));
    expect(url).toBe(`data:image/png;base64,${Buffer.from("x").toString("base64")}`);
  });

  it("refuses a file outside the folder", async () => {
    const outside = path.resolve("secret.png");
    const { gallery } = setup({ ...folder(), [outside]: {} });
    await gallery.scan(ROOT);
    await expect(gallery.readImage(outside)).rejects.toThrow();
  });

  it("refuses a link inside the folder that points outside", async () => {
    const outside = path.resolve("secret.png");
    const link = path.join(ROOT, "link.png");
    const { gallery } = setup({ ...folder(), [outside]: {}, [link]: { linkTo: outside } });
    await gallery.scan(ROOT);
    await expect(gallery.readImage(link)).rejects.toThrow();
  });

  it("refuses a network path before it touches the disk", async () => {
    const { gallery } = setup(folder());
    await gallery.scan(ROOT);
    await expect(gallery.readImage("\\\\host\\share\\a.png")).rejects.toThrow();
  });

  it("refuses files that are no images", async () => {
    const { gallery } = setup(folder());
    await gallery.scan(ROOT);
    await expect(gallery.readImage(path.join(ROOT, "notes.txt"))).rejects.toThrow();
  });

  it("refuses oversized images", async () => {
    const big = path.join(ROOT, "big.png");
    const { gallery } = setup({ ...folder(), [big]: { size: 1_000_000_000 } });
    await gallery.scan(ROOT);
    await expect(gallery.readImage(big)).rejects.toThrow();
  });

  it("wraps a failing read", async () => {
    const broken = path.join(ROOT, "broken.png");
    const { gallery } = setup({ ...folder(), [broken]: { unreadable: true } });
    await gallery.scan(ROOT);
    await expect(gallery.readImage(broken)).rejects.toThrow();
  });

  it("reads no more than the checked size when the file grows meanwhile, and closes the file", async () => {
    const growing = path.join(ROOT, "growing.png");
    const { gallery, handles } = setup({ ...folder(), [growing]: { size: 3, content: "abcdef" } });
    await gallery.scan(ROOT);
    const url = await gallery.readImage(growing);
    expect(Buffer.from(url.split(",")[1]!, "base64").toString()).toBe("abc");
    expect(handles.closed).toBe(handles.opened);
    // Images are only ever read.
    expect(new Set(handles.flags)).toEqual(new Set(["r"]));
  });

  it("closes the file when it is refused or cannot be read", async () => {
    const big = path.join(ROOT, "big.png");
    const broken = path.join(ROOT, "broken.png");
    const { gallery, handles } = setup({
      ...folder(),
      [big]: { size: 1_000_000_000 },
      [broken]: { unreadable: true },
    });
    await gallery.scan(ROOT);
    await expect(gallery.readImage(big)).rejects.toThrow();
    await expect(gallery.readImage(broken)).rejects.toThrow();
    expect(handles.opened).toBe(2);
    expect(handles.closed).toBe(2);
  });

  it("maps .jpg to image/jpeg", async () => {
    const photo = path.join(ROOT, "photo.jpg");
    const { gallery } = setup({ ...folder(), [photo]: {} });
    await gallery.scan(ROOT);
    await expect(gallery.readImage(photo)).resolves.toMatch(/^data:image\/jpeg;base64,/);
  });
});

/**
 * The error a promise rejects with.
 * @param promise the promise expected to reject
 * @returns the rejection value
 */
async function rejection(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof Error) return error;
    throw new Error("Rejected with a non-error.", { cause: error });
  }
  throw new Error("Expected the promise to reject.");
}

describe("GalleryAccess failure classes", () => {
  it("tells a read before any folder was scanned from a file outside the folder", async () => {
    const outside = path.resolve("secret.png");
    const { gallery: unscanned } = setup({ ...folder(), [outside]: {} });
    const { gallery: scanned } = setup({ ...folder(), [outside]: {} });
    await scanned.scan(ROOT);
    const noFolder = await rejection(unscanned.readImage(outside));
    const notInside = await rejection(scanned.readImage(outside));
    expect(noFolder.message).not.toBe("");
    expect(notInside.message).not.toBe("");
    expect(noFolder.message).not.toBe(notInside.message);
  });

  // Windows path semantics: elsewhere path.resolve() treats `\\host\share` as a relative file name, so the path is no
  // UNC path there and reaches the (fake) disk. The server variant runs this suite on Linux too.
  it.runIf(process.platform === "win32")(
    "refuses a network path with its own error, before any file access",
    async () => {
      const { gallery } = setup(folder());
      await gallery.scan(ROOT);
      const error = await rejection(gallery.readImage("\\\\host\\share\\a.png"));
      expect(error.message).not.toBe("");
      // A file-system error (the path went to the disk) would carry a code.
      expect((error as { code?: unknown }).code).toBeUndefined();
    },
  );

  it("accepts an image below a folder that is a link when its real path is the root", async () => {
    const link = path.resolve("pics-link");
    const { gallery } = setup({
      [ROOT]: { dir: true },
      [path.join(ROOT, "a.png")]: {},
      [link]: { dir: true, linkTo: ROOT },
      [path.join(link, "a.png")]: { linkTo: path.join(ROOT, "a.png") },
    });
    await gallery.scan(link);
    await expect(gallery.readImage(path.join(link, "a.png"))).resolves.toMatch(/^data:image\/png;base64,/);
  });

  it("refuses a network path with its own error, without touching the disk or wrapping", async () => {
    const { gallery } = setup(folder(), { state: JSON.stringify({ folder: "\\\\host\\share" }) });
    const error = await rejection(gallery.useSavedFolder("\\\\host\\share"));
    expect(error.message).not.toBe("");
    expect(error.cause).toBeUndefined();
  });

  it("refuses an existing folder that was never confirmed, with its own error", async () => {
    const other = path.resolve("elsewhere");
    const { gallery } = setup(
      { ...folder(), [other]: { dir: true }, [path.join(other, "a.png")]: {} },
      { state: JSON.stringify({ folder: ROOT }) },
    );
    const error = await rejection(gallery.useSavedFolder(other));
    expect(error.name).toBe("Error");
    expect(error.message).not.toBe("");
    expect(error.cause).toBeUndefined();
  });

  it("refuses a folder with its own error (no TypeError) when nothing was ever confirmed", async () => {
    const { gallery } = setup(folder());
    const error = await rejection(gallery.useSavedFolder(ROOT));
    expect(error.name).toBe("Error");
    expect(error.cause).toBeUndefined();
  });

  it("keeps the original error as the cause when a folder cannot be read or restored", async () => {
    const picked = await rejection(setup({}).gallery.adoptPickedFolder(ROOT));
    expect(picked.message).not.toBe("");
    expect((picked.cause as { code?: unknown }).code).toBe("ENOENT");

    const restored = await rejection(
      setup({}, { state: JSON.stringify({ folder: ROOT }) }).gallery.useSavedFolder(ROOT),
    );
    expect(restored.message).not.toBe("");
    expect((restored.cause as { code?: unknown }).code).toBe("ENOENT");
  });

  it("explains why a confirmed path that is no longer a folder fails", async () => {
    const { gallery } = setup({ [ROOT]: {} }, { state: JSON.stringify({ folder: ROOT }) });
    const error = await rejection(gallery.useSavedFolder(ROOT));
    expect((error.cause as Error).message).not.toBe("");
  });

  it("keeps the original error as the cause when an image cannot be read", async () => {
    const broken = path.join(ROOT, "broken.png");
    const { gallery } = setup({ ...folder(), [broken]: { unreadable: true } });
    await gallery.scan(ROOT);
    const error = await rejection(gallery.readImage(broken));
    expect(error.message).not.toBe("");
    expect((error.cause as { code?: unknown }).code).toBe("EIO");
  });

  it("gives a read before any scan a non-empty message", async () => {
    const error = await rejection(setup(folder()).gallery.readImage(path.join(ROOT, "b2.PNG")));
    expect(error.message).not.toBe("");
  });
});

describe("GalleryAccess state file encoding", () => {
  it("writes the confirmed folder as utf8", async () => {
    const writes: Array<{ target: string; data: string; encoding: string }> = [];
    const gallery = new GalleryAccess({
      fs: {
        readdir: () => Promise.resolve([]),
        realpath: (target) => Promise.resolve(target),
        stat: () => Promise.resolve({ isFile: () => false, isDirectory: () => true, size: 0 }),
        readFile: ((_target: string): Promise<never> =>
          Promise.reject(missing("ENOENT"))) as GalleryFileSystem["readFile"],
        writeFile: (target, data, encoding) => {
          writes.push({ target, data, encoding });
          return Promise.resolve();
        },
        open: () => Promise.reject(missing("ENOENT")),
      },
      stateFile: STATE,
      log: { warn: () => undefined },
    });
    await gallery.adoptPickedFolder(ROOT);
    expect(writes).toEqual([{ target: STATE, data: JSON.stringify({ folder: ROOT }), encoding: "utf8" }]);
  });
});
