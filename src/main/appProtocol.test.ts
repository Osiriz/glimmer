import * as fs from "node:fs/promises";
import * as path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { electron, sessions } = vi.hoisted(() => {
  const both = {
    main: { protocol: { handle: vi.fn() } },
    templates: { protocol: { handle: vi.fn() } },
  };
  return {
    sessions: both,
    electron: {
      protocol: { registerSchemesAsPrivileged: vi.fn() },
      session: { defaultSession: both.main, fromPartition: vi.fn((_name: string) => both.templates) },
    },
  };
});
vi.mock("electron", () => electron);
vi.mock("node:fs/promises", () => ({ readFile: vi.fn() }));

import { APP_DIR, RENDERER_URL, SETUP_FRAME_URL, templateUrl } from "./appInfo";
import { findAppFile, registerAppScheme, serveAppPages } from "./appProtocol";

const ALL = ["renderer", "setupFrame", "templates"];

// Ask one of the sessions for an address.
function ask(from: keyof typeof sessions, url: string): Promise<Response> {
  const handler = sessions[from].protocol.handle.mock.calls[0]![1] as (r: {
    url: string;
  }) => Promise<Response>;
  return handler({ url });
}

describe("findAppFile", () => {
  it.each([
    [RENDERER_URL, ["renderer", "index.html"], "text/html; charset=utf-8"],
    [`${RENDERER_URL}?x=1#y`, ["renderer", "index.html"], "text/html; charset=utf-8"],
    [SETUP_FRAME_URL, ["setupFrame", "index.html"], "text/html; charset=utf-8"],
    ["glimmer://app/renderer/styles.css", ["renderer", "styles.css"], "text/css; charset=utf-8"],
    [
      "glimmer://app/templates/rss/card.js",
      ["templates", "rss", "card.js"],
      "text/javascript; charset=utf-8",
    ],
    [
      "glimmer://app/renderer/renderer.js.map",
      ["renderer", "renderer.js.map"],
      "application/json; charset=utf-8",
    ],
  ])("finds %s", (url, parts, type) => {
    expect(findAppFile(url, ALL)).toEqual({ file: path.join(APP_DIR, ...parts), type });
  });

  it.each([
    ["a file of the main process", "glimmer://app/main.js"],
    ["the way out of the folder", "glimmer://app/renderer/../main.js"],
    ["an escaped way out", "glimmer://app/renderer/%2e%2e/main.js"],
    ["an escaped separator", "glimmer://app/renderer/..%2f..%2fpackage.json"],
    ["a backslash", "glimmer://app/renderer/..%5c..%5cmain.js"],
    ["a folder too deep", "glimmer://app/templates/a/b/card.js"],
    ["a page folder below another one", "glimmer://app/assets/renderer/sub/index.html"],
    ["something after the type", "glimmer://app/renderer/index.html.bak"],
    ["another type of file", "glimmer://app/renderer/notes.txt"],
    ["a property every object has", "glimmer://app/renderer/index.constructor"],
    ["a folder", "glimmer://app/renderer/"],
    ["another host", "glimmer://other/renderer/index.html"],
    ["another scheme", "https://app/renderer/index.html"],
    ["no address", "nonsense"],
  ])("refuses %s", (_name, url) => {
    expect(findAppFile(url, ALL)).toBeNull();
  });

  it("refuses the folders of another session", () => {
    expect(findAppFile(RENDERER_URL, ["templates"])).toBeNull();
  });
});

describe("registerAppScheme", () => {
  it("makes the scheme a secure origin and allows nothing else", () => {
    registerAppScheme();
    expect(electron.protocol.registerSchemesAsPrivileged.mock.calls).toEqual([
      [[{ scheme: "glimmer", privileges: { standard: true, secure: true } }]],
    ]);
  });
});

describe("serveAppPages", () => {
  beforeEach(() => {
    vi.mocked(fs.readFile).mockResolvedValue(Buffer.from("<p>ü</p>"));
    serveAppPages();
  });

  it("answers with the file and its type", async () => {
    const answer = await ask("main", RENDERER_URL);
    expect(answer.status).toBe(200);
    expect(answer.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(answer.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await answer.text()).toBe("<p>ü</p>");
    expect(fs.readFile).toHaveBeenCalledWith(path.join(APP_DIR, "renderer", "index.html"));
  });

  it("gives each session its own pages only", async () => {
    expect(electron.session.fromPartition).toHaveBeenCalledWith("turing-template");
    expect((await ask("main", SETUP_FRAME_URL)).status).toBe(200);
    expect((await ask("templates", templateUrl("steam"))).status).toBe(200);
    vi.mocked(fs.readFile).mockClear();
    expect((await ask("main", templateUrl("steam"))).status).toBe(404);
    expect((await ask("templates", RENDERER_URL)).status).toBe(404);
    expect(fs.readFile).not.toHaveBeenCalled();
  });

  it("answers 404 for a file that is not there", async () => {
    vi.mocked(fs.readFile).mockRejectedValue(new Error("ENOENT"));
    expect((await ask("main", RENDERER_URL)).status).toBe(404);
  });
});
