import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { nodeSysfs } from "./nodeSysfs";

let dir = "";

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "glimmer-sysfs-"));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("nodeSysfs", () => {
  it("reads trimmed text, lists folders, checks and resolves paths", () => {
    fs.mkdirSync(path.join(dir, "tty"));
    fs.writeFileSync(path.join(dir, "tty", "idVendor"), "1a86\n");
    expect(nodeSysfs.readText(path.join(dir, "tty", "idVendor"))).toBe("1a86");
    expect(nodeSysfs.list(path.join(dir, "tty"))).toEqual(["idVendor"]);
    expect(nodeSysfs.exists(path.join(dir, "tty"))).toBe(true);
    expect(nodeSysfs.realpath(path.join(dir, "tty"))).toBe(fs.realpathSync(path.join(dir, "tty")));
  });

  it("reports what is not there as missing, without throwing", () => {
    const missing = path.join(dir, "gone");
    expect(nodeSysfs.readText(missing)).toBeNull();
    expect(nodeSysfs.list(missing)).toEqual([]);
    expect(nodeSysfs.exists(missing)).toBe(false);
    expect(nodeSysfs.realpath(missing)).toBeNull();
  });
});
