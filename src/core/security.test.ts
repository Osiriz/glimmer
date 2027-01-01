/** Unit tests for the shared security helpers (src/core/security.ts). */

import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import {
  redactPaths,
  assertGalleryImage,
  assertPathWithinRoot,
  errorCode,
  isAllowedWebsiteNavigation,
  isSamePath,
  isTrustedRendererFrame,
  isUncPath,
  MAX_GALLERY_IMAGE_BYTES,
  parseTrustedGalleryState,
  urlScheme,
  validateWebsiteUrl,
} from "./security";
import { digitGroups, thrownMessage } from "../testUtils";

describe("validateWebsiteUrl", () => {
  it("accepts a plain https URL and returns the normalized href", () => {
    expect(validateWebsiteUrl("https://example.com")).toBe("https://example.com/");
  });

  it("accepts an http URL", () => {
    expect(validateWebsiteUrl("http://example.com/page")).toBe("http://example.com/page");
  });

  it("trims surrounding whitespace", () => {
    expect(validateWebsiteUrl("  https://example.com  ")).toBe("https://example.com/");
  });

  it("rejects non-string payloads", () => {
    expect(() => validateWebsiteUrl(42)).toThrow();
    expect(() => validateWebsiteUrl(null)).toThrow();
  });

  it("rejects payloads longer than 2048 characters", () => {
    const long = "https://example.com/" + "a".repeat(2048);
    expect(() => validateWebsiteUrl(long)).toThrow();
  });

  it("rejects malformed URLs", () => {
    expect(() => validateWebsiteUrl("not a url")).toThrow();
  });

  it("rejects non-http(s) schemes", () => {
    const messages = ["file:///etc/passwd", "javascript:alert(1)", "ftp://example.com"].map((url) =>
      thrownMessage(() => validateWebsiteUrl(url)),
    );
    // One shared reason for every scheme.
    expect(new Set(messages).size).toBe(1);
  });

  it("rejects URLs with embedded credentials", () => {
    expect(() => validateWebsiteUrl("https://user:pass@example.com")).toThrow();
  });

  it("tells the failure classes apart (type/length, malformed, scheme, credentials)", () => {
    const messages = [
      thrownMessage(() => validateWebsiteUrl(42)),
      thrownMessage(() => validateWebsiteUrl("not a url")),
      thrownMessage(() => validateWebsiteUrl("ftp://example.com")),
      thrownMessage(() => validateWebsiteUrl("https://user:pass@example.com")),
    ];
    expect(new Set(messages).size).toBe(4);
  });
});

describe("assertPathWithinRoot", () => {
  const sep = process.platform === "win32" ? "\\" : "/";

  it("allows a target directly inside the root", () => {
    const root = `${sep}data${sep}gallery`;
    const target = `${root}${sep}photo.png`;
    expect(() => assertPathWithinRoot(target, root)).not.toThrow();
  });

  it("allows a target nested inside the root", () => {
    const root = `${sep}data${sep}gallery`;
    const target = `${root}${sep}sub${sep}photo.png`;
    expect(() => assertPathWithinRoot(target, root)).not.toThrow();
  });

  it("rejects a target that shares a prefix but is outside the root", () => {
    // e.g. root /data/gallery vs target /data/galleryevil — must not match
    const root = `${sep}data${sep}gallery`;
    const target = `${root}evil${sep}photo.png`;
    expect(() => assertPathWithinRoot(target, root)).toThrow();
  });

  it("rejects a sibling path outside the root", () => {
    const root = `${sep}data${sep}gallery`;
    const target = `${sep}data${sep}other${sep}photo.png`;
    expect(() => assertPathWithinRoot(target, root)).toThrow();
  });

  it("handles a root that already ends with a separator", () => {
    const root = `${sep}data${sep}gallery${sep}`;
    const target = `${sep}data${sep}gallery${sep}photo.png`;
    expect(() => assertPathWithinRoot(target, root)).not.toThrow();
  });
});

function top(url: string): { url: string; parent: null } {
  return { url, parent: null };
}

describe("isTrustedRendererFrame", () => {
  const page = "glimmer://app/renderer/index.html";

  it("accepts the main frame showing the page", () => {
    expect(isTrustedRendererFrame(top(page), page)).toBe(true);
  });

  it("ignores query and hash of the address", () => {
    expect(isTrustedRendererFrame(top(`${page}?x=1#y`), page)).toBe(true);
  });

  it("rejects a destroyed (null) sender frame", () => {
    expect(isTrustedRendererFrame(null, page)).toBe(false);
  });

  it("rejects subframes", () => {
    expect(isTrustedRendererFrame({ url: page, parent: {} }, page)).toBe(false);
  });

  it.each([
    ["another page of the app", "glimmer://app/templates/steam/index.html"],
    ["another host", "glimmer://other/renderer/index.html"],
    ["a file dropped onto the window", "file:///C:/Downloads/renderer/index.html"],
    ["a website", "https://app/renderer/index.html"],
    ["no address", "not a url"],
  ])("rejects %s", (_name, url) => {
    expect(isTrustedRendererFrame(top(url), page)).toBe(false);
  });
});

describe("isUncPath", () => {
  it("detects UNC, forward-slash UNC and device paths", () => {
    expect(isUncPath(String.raw`\\server\share`)).toBe(true);
    expect(isUncPath("//server/share")).toBe(true);
    expect(isUncPath(String.raw`\\?\C:\Bilder`)).toBe(true);
  });

  it("accepts local drive and POSIX paths", () => {
    expect(isUncPath(String.raw`C:\Bilder`)).toBe(false);
    expect(isUncPath("/home/user/Bilder")).toBe(false);
    expect(isUncPath("Bilder")).toBe(false);
  });
});

describe("isSamePath", () => {
  const folder = path.resolve("Bilder");

  it("matches the same folder, also with a trailing separator", () => {
    expect(isSamePath(folder, `${folder}${path.sep}`)).toBe(true);
  });

  it("ignores case on Windows only", () => {
    expect(isSamePath(folder, folder.toUpperCase(), "win32")).toBe(true);
    expect(isSamePath(folder, folder.replace("Bilder", "BILDER"), "linux")).toBe(false);
  });

  it("rejects a different folder (e.g. the drive root)", () => {
    expect(isSamePath(folder, path.parse(folder).root)).toBe(false);
  });
});

describe("parseTrustedGalleryState", () => {
  it("returns the stored folder", () => {
    expect(parseTrustedGalleryState({ folder: String.raw`C:\Bilder` })).toBe(String.raw`C:\Bilder`);
  });

  it("returns null for missing or invalid payloads", () => {
    expect(parseTrustedGalleryState(null)).toBeNull();
    expect(parseTrustedGalleryState(String.raw`C:\Bilder`)).toBeNull();
    expect(parseTrustedGalleryState({})).toBeNull();
    expect(parseTrustedGalleryState({ folder: 42 })).toBeNull();
    expect(parseTrustedGalleryState({ folder: "" })).toBeNull();
    expect(parseTrustedGalleryState({ folder: "a".repeat(4097) })).toBeNull();
  });
});

function file(size: number): { isFile: boolean; size: number } {
  return { isFile: true, size };
}

describe("assertGalleryImage", () => {
  const exts = new Set([".png", ".jpg"]);

  it("accepts an allowed image within the size limit (extension case-insensitive)", () => {
    expect(() => assertGalleryImage("/b/photo.PNG", file(1024), exts)).not.toThrow();
    expect(() => assertGalleryImage("/b/photo.jpg", file(MAX_GALLERY_IMAGE_BYTES), exts)).not.toThrow();
  });

  it("rejects non-image files inside the gallery folder", () => {
    expect(() => assertGalleryImage("/b/secrets.txt", file(10), exts)).toThrow();
    expect(() => assertGalleryImage("/b/noext", file(10), exts)).toThrow();
  });

  it("rejects directories named like images", () => {
    expect(() => assertGalleryImage("/b/folder.png", { isFile: false, size: 0 }, exts)).toThrow();
  });

  it("rejects files above the size limit", () => {
    expect(() => assertGalleryImage("/b/huge.png", file(MAX_GALLERY_IMAGE_BYTES + 1), exts)).toThrow();
  });

  it("tells the gallery failure classes apart (extension, not a file, size)", () => {
    const messages = [
      thrownMessage(() => assertGalleryImage("/b/secrets.txt", file(10), exts)),
      thrownMessage(() => assertGalleryImage("/b/folder.png", { isFile: false, size: 0 }, exts)),
      thrownMessage(() => assertGalleryImage("/b/huge.png", file(MAX_GALLERY_IMAGE_BYTES + 1), exts)),
    ];
    expect(new Set(messages).size).toBe(3);
  });
});

describe("isAllowedWebsiteNavigation", () => {
  it("allows http and https targets", () => {
    expect(isAllowedWebsiteNavigation("https://example.com/login")).toBe(true);
    expect(isAllowedWebsiteNavigation("http://example.com/")).toBe(true);
  });

  it("blocks local files, custom schemes and script URLs", () => {
    for (const url of [
      "file:///C:/Windows/win.ini",
      "ms-settings:privacy",
      "javascript:alert(1)",
      "data:text/html,x",
    ]) {
      expect(isAllowedWebsiteNavigation(url)).toBe(false);
    }
  });

  it("blocks malformed URLs", () => {
    expect(isAllowedWebsiteNavigation("not a url")).toBe(false);
  });
});

describe("urlScheme", () => {
  it("keeps only the scheme and hides path, query and credentials", () => {
    expect(urlScheme("https://user:pw@example.com/cb?code=secret")).toBe("https:");
    expect(urlScheme("file:///C:/Users/someone/a.png")).toBe("file:");
  });

  it("reports unparsable input as invalid", () => {
    expect(urlScheme("not a url")).toBe("invalid");
  });
});

describe("errorCode", () => {
  it("returns a well-formed string code", () => {
    expect(errorCode(Object.assign(new Error("EBUSY: C:\\Users\\x"), { code: "EBUSY" }))).toBe("EBUSY");
  });

  it("falls back to unknown for everything else", () => {
    expect(errorCode(new Error("plain"))).toBe("unknown");
    expect(errorCode("text")).toBe("unknown");
    expect(errorCode(null)).toBe("unknown");
    expect(errorCode({ code: 5 })).toBe("unknown");
    expect(errorCode({ code: "C:\\Users\\x\\file" })).toBe("unknown");
  });
});

/**
 * The value a function throws.
 * @param fn the function expected to throw
 * @returns the thrown value
 */
function thrownValue(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("Expected the function to throw.");
}

describe("validateWebsiteUrl limits and error shapes", () => {
  it("accepts exactly 2048 characters and rejects 2049", () => {
    const prefix = "https://example.com/";
    expect(() => validateWebsiteUrl(prefix + "a".repeat(2048 - prefix.length))).not.toThrow();
    expect(() => validateWebsiteUrl(prefix + "a".repeat(2049 - prefix.length))).toThrow();
  });

  it("rejects a user name or a password alone", () => {
    expect(() => validateWebsiteUrl("https://user@example.com")).toThrow();
    expect(() => validateWebsiteUrl("https://:secret@example.com")).toThrow();
  });

  it("throws a plain Error with a non-empty message for every failure class", () => {
    for (const input of [42, "not a url", "ftp://example.com", "https://user:pass@example.com"]) {
      const error = thrownValue(() => validateWebsiteUrl(input));
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).name).toBe("Error");
      expect((error as Error).message).not.toBe("");
    }
  });
});

describe("assertPathWithinRoot with a forward-slash root", () => {
  it("treats a trailing forward slash as the separator already", () => {
    expect(() => assertPathWithinRoot("C:/data/gallery/photo.png", "C:/data/gallery/")).not.toThrow();
  });

  it("throws a non-empty message when the target is outside", () => {
    expect(thrownMessage(() => assertPathWithinRoot("/other/photo.png", "/data/gallery"))).not.toBe("");
  });
});

describe("path helpers on other platforms and edges", () => {
  it("isUncPath only looks at the start of the path", () => {
    expect(isUncPath("/home//user")).toBe(false);
    expect(isUncPath(String.raw`C:\data\\x`)).toBe(false);
  });

  it("isSamePath matches an identical path on a case-sensitive platform", () => {
    const folder = path.resolve("Bilder");
    expect(isSamePath(folder, folder, "linux")).toBe(true);
  });

  it("parseTrustedGalleryState accepts 4096 characters", () => {
    const folder = "a".repeat(4096);
    expect(parseTrustedGalleryState({ folder })).toBe(folder);
  });
});

describe("assertGalleryImage messages", () => {
  const exts = new Set([".png"]);

  it("gives every failure a non-empty message", () => {
    expect(thrownMessage(() => assertGalleryImage("/b/x.txt", file(1), exts))).not.toBe("");
    expect(thrownMessage(() => assertGalleryImage("/b/x.png", { isFile: false, size: 0 }, exts))).not.toBe(
      "",
    );
  });

  it("names the size limit in megabytes", () => {
    const message = thrownMessage(() =>
      assertGalleryImage("/b/x.png", file(MAX_GALLERY_IMAGE_BYTES + 1), exts),
    );
    expect(digitGroups(message)).toEqual([String(MAX_GALLERY_IMAGE_BYTES / 1024 / 1024)]);
  });
});

describe("errorCode anchors", () => {
  it("does not take the upper-case end of a longer text for a code", () => {
    expect(errorCode({ code: "C:\\Users\\X" })).toBe("unknown");
    expect(errorCode({ code: "A".repeat(41) })).toBe("unknown");
    expect(errorCode({ code: "A".repeat(40) })).toBe("A".repeat(40));
  });
});

describe("redactPaths with the home folder", () => {
  const home = "C:\\Users\\Max Muster";

  it("masks a user name with a space in every spelling of the path", () => {
    for (const text of [
      "open C:\\Users\\Max Muster\\AppData\\x.bin failed",
      "at C:/Users/Max Muster/app/main.js:1:2",
      "at file:///C:/Users/Max%20Muster/app/main.js:1:2",
    ]) {
      const masked = redactPaths(text, home);
      expect(masked).not.toContain("Max");
      expect(masked).not.toContain("Muster");
    }
    expect(redactPaths("open C:\\Users\\Max Muster\\x failed", home)).toMatch(/^open .* failed$/);
  });

  it("replaces a home folder outside the usual places, in every spelling", () => {
    const elsewhere = "D:\\Profiles\\Max Muster";
    for (const text of [
      "open D:\\Profiles\\Max Muster\\x.bin failed",
      "at D:/Profiles/Max Muster/x.bin",
      "at file:///D:/Profiles/Max%20Muster/x.bin",
    ]) {
      const masked = redactPaths(text, elsewhere);
      // A `file://` address is masked as a whole.
      if (!text.includes("file:")) expect(masked).toContain("<home>");
      expect(masked).not.toContain("Muster");
    }
  });

  it("does not take the root folder for a home folder", () => {
    expect(redactPaths("a/b failed", "/")).toBe("a/b failed");
  });

  it("still masks other paths, and leaves the text alone when the home folder is a root or unknown", () => {
    expect(redactPaths("at D:\\other\\x.js now", home)).toBe("at <path> now");
    expect(redactPaths("a/b failed", path.parse(process.cwd()).root)).toBe("a/b failed");
    expect(redactPaths("a/b failed", "")).toBe("a/b failed");
  });

  it("uses the home folder of the user by default", () => {
    expect(redactPaths(`open ${path.join(os.homedir(), "x")} failed`)).not.toContain(os.homedir());
  });
});

it("accepts an address with any white space around it", () => {
  expect(validateWebsiteUrl("\u00a0https://example.com/\u3000")).toBe("https://example.com/");
});
