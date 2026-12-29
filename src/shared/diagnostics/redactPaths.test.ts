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
    ["open /dev/ttyACM0: busy", "open <path>: busy"],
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
