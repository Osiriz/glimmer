import { describe, expect, it } from "vitest";
import { redactPaths } from "./redactPaths";

describe("redactPaths", () => {
  it("masks the quoted path of a Node fs error", () => {
    const out = redactPaths(
      "EBUSY: resource busy or locked, open 'C:\\Users\\Some Name\\AppData\\x.bin.tmp'",
    );
    expect(out).not.toContain("Some Name");
    expect(out).toContain("EBUSY");
  });

  it("masks bare drive and UNC paths", () => {
    expect(redactPaths("failed at C:\\Users\\name\\f.txt now")).not.toContain("name");
    expect(redactPaths("failed at \\\\server\\share\\f.txt now")).not.toContain("server");
    expect(redactPaths("failed at D:/data/secret.json")).not.toContain("secret");
  });

  it("masks the install folder in a stack of a packaged build", () => {
    const stack =
      "at run (file:///C:/Users/someone/AppData/Local/Programs/Glimmer/resources/app.asar/dist/x.js:1:2)";
    expect(redactPaths(stack)).not.toContain("someone");
  });

  it("leaves messages without a path untouched", () => {
    expect(redactPaths("disk")).toBe("disk");
  });
});

describe("redactPaths exact output", () => {
  it("masks a quoted path that is not a drive path", () => {
    expect(redactPaths("ENOENT: open '/home/some user/a.png'")).toBe("ENOENT: open '<path>'");
    expect(redactPaths('ENOENT: open "dir/some name/file.txt"')).toBe('ENOENT: open "<path>"');
  });

  it("leaves quoted words without a slash alone", () => {
    expect(redactPaths("unknown option 'abc'")).toBe("unknown option 'abc'");
  });

  it("masks a drive path and a UNC path completely", () => {
    expect(redactPaths("failed at C:\\Users\\name\\f.txt now")).toBe("failed at <path> now");
    expect(redactPaths("failed at \\\\server\\share\\f.txt now")).toBe("failed at <path> now");
  });

  it("leaves a single slash outside quotes alone", () => {
    expect(redactPaths("ratio a/b stays")).toBe("ratio a/b stays");
  });
});

describe("redactPaths for Unix paths", () => {
  it.each([
    ["open /dev/serial/by-id/usb-x_A1B2-if00: busy", "open <path>: busy"],
    ["read /data/x/y.", "read <path>."],
    ["(/home/name)", "(<path>)"],
    ["path=~/notes", "path=<path>"],
  ])("masks %s", (text, masked) => {
    expect(redactPaths(text)).toBe(masked);
  });

  it.each(["a/b", "16/9", "text/plain", "application/json", "29/12/2026", "2026/12/29", "and / or"])(
    "leaves %s alone",
    (text) => {
      expect(redactPaths(`value ${text} here`)).toBe(`value ${text} here`);
    },
  );

  it("does not leave half of a user name with a space", () => {
    for (const path of ["C:\\Users\\Some Name\\AppData\\x", "/home/Some Name/x"]) {
      expect(redactPaths(`at ${path}`)).not.toMatch(/Some|Name/);
    }
  });
});

describe("redactPaths and the routes of the server", () => {
  it("keeps a route of its own readable", () => {
    expect(redactPaths("The request /api/state failed")).toBe("The request /api/state failed");
    expect(redactPaths("The request /api/own/list failed")).toBe("The request /api/own/list failed");
  });

  it("still masks a path that only looks similar", () => {
    expect(redactPaths("open /apifiles/x and ~/api/y")).toBe("open <path> and <path>");
  });
});

describe("redactPaths keeps what helps and nothing private", () => {
  it.each(["/dev/ttyACM0", "/dev/ttyUSB12", "/dev/bus/usb/001/004"])("keeps %s", (path) => {
    expect(redactPaths(`cannot open ${path}: busy, '${path}'`)).toBe(`cannot open ${path}: busy, '${path}'`);
  });

  it.each([
    "open D:\\Photos of Anna\\x.png failed",
    "open D:/Photos of Anna/x.png failed",
    "open \\\\nas\\Anna Smith\\x.jpg failed",
    "open C:\\Users\\Some Name",
    "open /home/Some Name",
  ])("masks all of %s", (text) => {
    expect(redactPaths(text)).not.toMatch(/Anna|Smith|Some|Name/);
  });

  it.each([
    ["at bar (/app/node_modules/serialport/x.js:20:7)", "at bar (x.js:20:7)"],
    ["at file:///app/dist/server.mjs:123:45", "at server.mjs:123:45"],
    ["at a (C:\\Program Files\\app of Anna\\x.cjs:1:2)", "at a (x.cjs:1:2)"],
  ])("keeps the place of %s", (text, masked) => {
    expect(redactPaths(text)).toBe(masked);
  });
});

describe("redactPaths at its limits", () => {
  it("replaces a user name with punctuation in a path that stays", () => {
    expect(redactPaths("in data/home/Smith, Anna/x")).toBe("in data/home/<user>/x");
  });

  it.each([
    ["open D:\\Photos of Anna\\ failed", "open <path> failed"],
    ["open \\\\nas\\Anna Smith\\ failed", "open <path> failed"],
    ["open //nas/photos/anna.jpg failed", "open <path> failed"],
    // A device node is one only as the whole path, a script place only at its end.
    ["open /mnt/anna/dev/ttyUSB0 failed", "open <path> failed"],
    ["open /dev/ttyUSB0/anna failed", "open <path> failed"],
    ["open /srv/app.js:1:2/anna failed", "open <path> failed"],
  ])("masks %s", (text, masked) => {
    expect(redactPaths(text)).toBe(masked);
  });

  it("keeps a device node with a longer number", () => {
    expect(redactPaths("open /dev/ttyACM12: busy")).toBe("open /dev/ttyACM12: busy");
  });

  it.each([
    ["at a (/app/lib/port.js:20:17)", "at a (port.js:20:17)"],
    ["at file:///C:/Users/anna/dist/main.js:1:2", "at main.js:1:2"],
  ])("keeps the place of %s", (text, masked) => {
    expect(redactPaths(text)).toBe(masked);
  });
});

describe("redactPaths and a user name with an apostrophe", () => {
  it.each([
    ["open C:\\Users\\Anna O'Neil", "open <path>"],
    ["open C:\\Users\\Anna O'Neil\\x.png failed", "open <path> failed"],
    ["EPERM: open 'C:\\Users\\O'Neil\\x.png'", "EPERM: open '<path>'"],
    ["open '/home/O'Neil'", "open '<path>'"],
    ["in data/home/O'Neil/x", "in data/home/<user>/x"],
  ])("masks all of %s", (text, masked) => {
    expect(redactPaths(text)).toBe(masked);
  });
});

describe("redactPaths with an apostrophe in a folder name", () => {
  it.each([
    "open D:\\Anna's Photos\\cat.png",
    "open 'D:\\Anna's Photos\\cat.png'",
    "scandir /srv/Anna's Photos",
    "stat \\\\nas\\Anna's Photos\\cat.png",
  ])("leaves nothing of the name in %s", (message) => {
    expect(redactPaths(message)).not.toMatch(/Anna|'s /);
  });

  it("keeps the apostrophe of a word outside a path", () => {
    expect(redactPaths("can't read 'a/b'")).toMatch(/^can't /);
  });
});
