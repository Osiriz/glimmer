import { randomBytes } from "node:crypto";
import { request } from "node:http";
import * as nodeFs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UpdateCheck } from "../../src/core/updateCheck";
import { Logger } from "../../src/shared/diagnostics/logger";
import type { LogRecord } from "../../src/shared/diagnostics/logger";
import { FakeUsbDevice } from "../../src/testContracts/fakeUsbDevice";
import { PageLogin } from "./auth/pageLogin";
import { EventHub } from "./http/eventHub";
import { startHttpServer } from "./http/httpServer";
import { startServer } from "./main";
import type { RunningServer } from "./main";
import type { ServerDeps } from "./serverDeps";
import type { CardBrowserOptions, RunningCardBrowser } from "./render/chromiumBrowser";
import type { CardPageEvents } from "./render/chromiumCardHost";
import { decodePng, encodePng } from "./render/pngFrame";
import { eventually, logIn, offlineUpdates, pinFiles, TEST_PIN } from "./testUtils";

const DATA = path.resolve("glimmer-data");
const PIN_FILES = await pinFiles(DATA);
let running: RunningServer | null = null;
let session = "";

/**
 * Start a server and log in to it.
 * @param value its dependencies
 * @returns the server
 */
async function openServer(value: ServerDeps): Promise<RunningServer> {
  const server = await startServer(value);
  session = await logIn(server.port);
  return server;
}

/**
 * Ask a server as somebody who is logged in.
 * @param url the address
 * @param init the request
 * @returns the answer
 */
function visit(url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), Cookie: session } });
}

afterEach(async () => {
  await running?.stop();
  running = null;
});

/**
 * A browser whose card pages paint a picture of the given size on request.
 * @param size the size of the screenshots
 * @returns the browser, the options it was started with and the pages' events
 */
function fakeBrowser(size = { width: 320, height: 480 }) {
  const launched: CardBrowserOptions[] = [];
  const pages: CardPageEvents[] = [];
  const cards: unknown[] = [];
  const closedPages = { count: 0 };
  const shot = encodePng({
    width: size.width,
    height: size.height,
    data: new Uint8Array(size.width * size.height * 4).fill(200),
  });
  /** While `gate` is set, closing the browser waits for it (the server is in the middle of its stop). */
  const closing = { gate: null as Promise<void> | null };
  const close = vi.fn(async () => closing.gate ?? undefined);
  const launch = async (options: CardBrowserOptions): Promise<RunningCardBrowser> => {
    launched.push(options);
    return {
      version: "160.0",
      close,
      newPage: async (_size, events) => {
        pages.push(events);
        return {
          goto: async () => undefined,
          deliver: async (card: unknown) => {
            cards.push(card);
          },
          screenshot: async () => shot,
          setViewport: async () => undefined,
          close: async () => {
            closedPages.count++;
          },
        };
      },
    };
  };
  return { launch, launched, pages, close, cards, closedPages, closing };
}

/**
 * Dependencies with a recording logger, a fake file system, a fake browser and captured signal handlers.
 * @param env the environment
 * @param options what differs
 * @param options.chmodFails whether the data folder cannot be made private
 * @param options.files the files the file system has
 * @param options.launchBrowser the browser (default: a fake one)
 * @param options.listen false: no injected listener (PORT on all addresses)
 * @param options.firstStart true: the page has no PIN yet
 * @param options.sysfs the sysfs and /proc access (default: nothing there)
 * @returns the dependencies and what they recorded
 */
function deps(
  env: Record<string, string>,
  options: {
    chmodFails?: boolean;
    files?: Record<string, string>;
    launchBrowser?: ServerDeps["launchBrowser"];
    listen?: boolean;
    sysfs?: ServerDeps["sysfs"];
    firstStart?: boolean;
    galleryRoots?: readonly string[];
  } = {},
) {
  const records: LogRecord[] = [];
  const logger = new Logger();
  logger.addSink((record) => records.push(record));
  const signals = new Map<string, () => void>();
  const written: string[] = [];
  const browser = fakeBrowser();
  const fs: ServerDeps["fs"] = {
    mkdir: () => Promise.resolve(),
    chmod: () => (options.chmodFails ? Promise.reject(new Error("EPERM")) : Promise.resolve()),
    access: () => Promise.resolve(),
    readFile: async (file: string, encoding?: "utf8") => {
      const content = options.files?.[file] ?? (options.firstStart ? undefined : PIN_FILES[file]);
      if (content === undefined) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      return encoding ? String(content) : content;
    },
    writeFile: async (file: string) => {
      written.push(file);
    },
    rename: async () => undefined,
    rm: async () => undefined,
    stat: async () => {
      throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    },
  } as unknown as ServerDeps["fs"];
  const exit = vi.fn();
  const portOptions: Parameters<ServerDeps["portFactory"]>[0][] = [];
  const value: ServerDeps = {
    env: { DATA_DIR: DATA, TZ: "Europe/Berlin", DISPLAY_PATH: "simulated:3.5", ...env },
    logger,
    recentLog: () => "[t] [WARN] something broke",
    system: "linux 6.12.0 x64",
    fs,
    ...offlineUpdates(),
    randomBytes,
    version: "9.9.9",
    onSignal: (signal, handler) => signals.set(signal, handler),
    exit,
    usbDevices: async () => [],
    // No port exists: a real device path stays "missing".
    portFactory: (portOpened) => {
      portOptions.push(portOpened);
      throw Object.assign(new Error("No such file or directory, cannot open /dev/ttyACM0"), {
        code: "ENOENT",
      });
    },
    runProgram: async () => 0,
    sysfs: options.sysfs ?? {
      readText: () => null,
      list: () => [],
      exists: () => false,
      realpath: () => null,
    },
    statfs: () => null,
    runForOutput: () =>
      Promise.reject(Object.assign(new Error("spawn nvidia-smi ENOENT"), { code: "ENOENT" })),
    now: () => performance.now(),
    wallClock: () => Date.now(),
    hostname: () => "testhost",
    launchBrowser: options.launchBrowser ?? browser.launch,
    templatesDir: path.resolve("dist", "templates"),
    webAssets: WEB_ASSETS,
    launchWebsite: async () => {
      throw new Error("no website browser in this test");
    },
    galleryFs: nodeFs,
    ...(options.galleryRoots ? { galleryRoots: options.galleryRoots } : {}),
    // A free port on loopback instead of PORT on all addresses.
    ...(options.listen === false ? {} : { listen: (handler) => startHttpServer(handler, 0, "127.0.0.1") }),
  };
  return { value, records, signals, exit, written, browser, portOptions };
}

/** The files of the page, as the server is given them. */
const WEB_ASSETS = {
  html: "<!doctype html><title>glimmer</title>",
  script: "",
  styles: "",
  loginHtml: "<!doctype html><title>login</title>",
  loginScript: "",
};

/**
 * The source the server shows, as the page's state says.
 * @param port the port of the server
 * @returns the name of the source
 */
async function shownMode(port: number): Promise<unknown> {
  return ((await (await visit(`http://127.0.0.1:${port}/api/state`)).json()) as { mode: unknown }).mode;
}

/**
 * The messages of the records at a level.
 * @param records the records
 * @param level the level
 * @returns the messages
 */
function messages(records: LogRecord[], level: LogRecord["level"]): string[] {
  return records.filter((r) => r.level === level).map((r) => r.message);
}

describe("startServer", () => {
  it("starts the health check on the configured port and logs the start", async () => {
    const { value, records } = deps({});
    running = await openServer(value);
    const response = await visit(`http://127.0.0.1:${running.port}/healthz`);
    expect(await response.json()).toEqual({ status: "ok" });
    expect(running.data.root).toBe(DATA);
    expect(running.config.PORT).toBe(8080);
    expect(messages(records, "info").join("\n")).toContain("9.9.9");
    // The log says where the server listens, which sources it offers, where the display is and which Chromium runs.
    const info = messages(records, "info");
    expect(
      info.some((message) => message.includes(String(running!.port)) && /clock\W+\w+/.test(message)),
    ).toBe(true);
    expect(info.some((message) => message.includes("simulated.png"))).toBe(true);
    expect(info.some((message) => message.includes("160.0"))).toBe(true);
    expect(info.every((message) => message.length > 0)).toBe(true);
    // A healthy start of a page with a PIN warns of nothing.
    expect(messages(records, "warn")).toEqual([]);
  });

  it("logs the settings of the container, but neither the public address nor the host names", async () => {
    const { value, records } = deps({
      PUBLIC_URL: "https://glimmer.example.org",
      ALLOWED_HOSTS: "panel.example.org",
    });
    running = await openServer(value);
    const info = messages(records, "info");
    const line = info.find((message) => message.includes("PUBLIC_URL="));
    expect(line).toMatch(/TZ=Europe\/Berlin\b.*ALLOWED_HOSTS=1\b.*PUBLIC_URL=set\b.*BASE_PATH=not set\b/);
    expect(info.join("\n")).not.toContain("example.org");
  });

  it("tells an unset public address and a path prefix apart in the log", async () => {
    const { value, records } = deps({ BASE_PATH: "/glimmer" });
    running = await openServer(value);
    const line = messages(records, "info").find((message) => message.includes("PUBLIC_URL="));
    expect(line).toMatch(/PUBLIC_URL=not set\b.*BASE_PATH=set\b/);
  });

  it("applies LOG_LEVEL to the logger", async () => {
    const { value, records } = deps({ LOG_LEVEL: "warn" });
    running = await openServer(value);
    expect(messages(records, "info")).toEqual([]);
  });

  it("warns when TZ is missing and when the data folder cannot be made private", async () => {
    const { value, records } = deps({ TZ: "" }, { chmodFails: true });
    running = await openServer(value);
    expect(messages(records, "warn")).toHaveLength(2);
    expect(messages(records, "warn").every((message) => message.length > 0)).toBe(true);
  });

  it("refuses to start with wrong variables and names them", async () => {
    const { value } = deps({ PORT: "http", SERIAL_RTSCTS: "maybe" });
    await expect(startServer(value)).rejects.toThrow(/PORT.*65535.*SERIAL_RTSCTS.*auto/);
  });

  it("refuses to start when the data folder cannot be used", async () => {
    const { value } = deps({});
    const broken: ServerDeps = {
      ...value,
      fs: { ...value.fs, access: () => Promise.reject(new Error("EACCES")) },
    };
    await expect(startServer(broken)).rejects.toThrow("DATA_DIR");
  });

  it.each([
    ["steam-key.bin", true],
    ["page-pin.bin", true],
    ["customapi-0123abcd.bin", true],
    [`calendar-${"a".repeat(32)}.bin`, true],
    ["settings.json", false],
    // Nothing is known then: no warning that may be wrong.
    [null, false],
  ])("warns when the key file is gone although secrets are stored (%s: %s)", async (name, warned) => {
    const { value, records } = deps(
      { STEAM_API_KEY: "0123456789ABCDEF0123456789ABCDEF" },
      { firstStart: true },
    );
    const readdir = vi.fn(() =>
      name === null ? Promise.reject(new Error("EACCES")) : Promise.resolve([name]),
    );
    running = await startServer({ ...value, fs: { ...value.fs, readdir } });
    expect(messages(records, "warn").some((message) => message.includes("secret.key"))).toBe(warned);
  });

  it("does not take a first start with a secret for a lost key file", async () => {
    const { value, records, written } = deps(
      { STEAM_API_KEY: "0123456789ABCDEF0123456789ABCDEF" },
      { firstStart: true },
    );
    running = await startServer(value);
    expect(written.some((file) => file.endsWith("secret.key"))).toBe(true);
    expect(messages(records, "warn").some((message) => message.includes("secret.key"))).toBe(false);
  });

  it.each(["SIGTERM", "SIGINT"])("stops and exits 0 on %s", async (signal) => {
    const { value, signals, exit } = deps({});
    running = await openServer(value);
    const port = running.port;
    signals.get(signal)?.();
    await eventually(() => expect(exit).toHaveBeenCalledWith(0));
    await expect(fetch(`http://127.0.0.1:${port}/healthz`)).rejects.toThrow();
  });

  it("stops with exit code 1 when Chromium ends on its own, and not for one that ends during a stop", async () => {
    const lost: (() => void)[] = [];
    const browser = fakeBrowser();
    const { value, exit, records } = deps(
      { PUBLIC_URL: "https://glimmer.example.org", BASE_PATH: "/glimmer" },
      {
        launchBrowser: (options, onLost) => {
          lost.push(onLost);
          return browser.launch(options);
        },
      },
    );
    running = await openServer(value);
    expect(messages(records, "info").join()).not.toContain("example.org");
    lost[0]!();
    lost[0]!();
    await eventually(() => expect(exit).toHaveBeenCalled());
    expect(exit.mock.calls).toEqual([[1]]);
    expect(running.engine.state).toBe("stopped");
    expect(messages(records, "error")).toHaveLength(1);
  });

  it("stops on SIGTERM while Chromium is still starting, and shows no source afterwards", async () => {
    const browser = fakeBrowser();
    let launched!: () => void;
    const { value, signals, exit } = deps(
      {},
      {
        launchBrowser: async (options) => {
          await new Promise<void>((resolve) => (launched = resolve));
          return browser.launch(options);
        },
      },
    );
    const starting = startServer(value);
    await eventually(() => expect(launched).toBeTypeOf("function"));
    signals.get("SIGTERM")?.();
    await eventually(() => expect(exit).toHaveBeenCalledWith(0));
    launched();
    running = await starting;
    expect(running.engine.state).toBe("stopped");
    expect(browser.pages).toHaveLength(0);
    expect(browser.close).toHaveBeenCalledTimes(1);
  });

  it("stops on SIGTERM while the sources are being created, and shows none afterwards", async () => {
    const { value, signals, exit, browser } = deps({});
    let reading!: () => void;
    // Removing old files is the first thing the creation of the sources waits for, after Chromium started.
    const fs = {
      ...value.fs,
      rm: () => new Promise<void>((resolve) => (reading = resolve)),
    } as ServerDeps["fs"];
    const starting = startServer({ ...value, fs });
    await eventually(() => expect(reading).toBeTypeOf("function"));
    signals.get("SIGTERM")?.();
    await eventually(() => expect(exit).toHaveBeenCalledWith(0));
    fs.rm = async () => undefined;
    reading();
    running = await starting;
    expect(browser.pages).toHaveLength(0);
    expect(browser.close).toHaveBeenCalledTimes(1);
  });

  it("turns the screen off although a source is still loading", async () => {
    const timers = vi.spyOn(globalThis, "setTimeout");
    try {
      const browser = fakeBrowser();
      const { value, signals, exit, records } = deps(
        {},
        {
          launchBrowser: async (options) => ({
            ...(await browser.launch(options)),
            newPage: () => new Promise(() => undefined),
          }),
        },
      );
      void startServer(value);
      await eventually(() => expect(browser.launched).toHaveLength(1));
      await new Promise((resolve) => setImmediate(resolve));
      timers.mockClear();
      signals.get("SIGTERM")?.();
      const deadline = timers.mock.calls.find(([, ms]) => ms === 5000)?.[0] as (() => void) | undefined;
      expect(deadline).toBeDefined();
      deadline!();
      await eventually(() => expect(exit).toHaveBeenCalledWith(0));
      expect(browser.close).toHaveBeenCalledTimes(1);
      expect(messages(records, "warn").some((message) => message.includes("5 s"))).toBe(true);
    } finally {
      timers.mockRestore();
    }
  });

  it("logs a step of the stop that fails, runs the others and still exits 0", async () => {
    const { value, signals, exit, records } = deps({});
    const broken: ServerDeps = {
      ...value,
      listen: async (handler) => {
        const server = await startHttpServer(handler, 0, "127.0.0.1");
        return {
          port: server.port,
          close: async () => {
            await server.close();
            throw new Error("socket gone");
          },
        };
      },
    };
    running = await openServer(broken);
    signals.get("SIGTERM")?.();
    await eventually(() => expect(exit).toHaveBeenCalledWith(0));
    expect(running.engine.state).toBe("stopped");
    expect(messages(records, "error")).toEqual(["Stopping the page failed (socket gone)."]);
    expect(messages(records, "info").at(-1)).toMatch(/(^|[^-\d])1 step/);
  });

  it("stops only once however often it is asked", async () => {
    const { value } = deps({});
    running = await openServer(value);
    const first = running.stop();
    expect(running.stop()).toBe(first);
    await first;
  });
});

/**
 * Ask for the state of a server.
 * @param port the port of the server
 * @param cookie the cookie of the asker
 * @returns the status of the answer
 */
async function stateStatus(port: number, cookie: string): Promise<number> {
  return (await fetch(`http://127.0.0.1:${port}/api/state`, { headers: { Cookie: cookie } })).status;
}

describe("the PIN of the configuration page", () => {
  /** What a login request answers. */
  type LoginBody = { ok: boolean; error?: string; digits?: number | null; ticket?: string };

  /**
   * Send a request to the login route.
   * @param port the port of the server
   * @param body the request
   * @param cookie the cookie of a session, if there is one
   * @returns the answer and the cookie it sets
   */
  async function askLogin(port: number, body: object, cookie = "") {
    const answer = await fetch(`http://127.0.0.1:${port}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify(body),
    });
    return {
      body: (await answer.json()) as LoginBody,
      cookie: answer.headers.get("set-cookie")?.split(";")[0] ?? "",
    };
  }

  it("is set up with the code from the display, and asked for after the next start", async () => {
    const { value, browser, records } = deps({}, { firstStart: true });
    // A file system in memory: what is stored is there at the second start.
    const files = new Map<string, Buffer>();
    const fs = {
      ...value.fs,
      readFile: async (file: string, encoding?: "utf8") => {
        const content = files.get(file);
        if (!content) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
        return encoding ? content.toString(encoding) : content;
      },
      writeFile: async (file: string, data: string | Uint8Array) => void files.set(file, Buffer.from(data)),
      rename: async (from: string, to: string) => {
        files.set(to, files.get(from)!);
        files.delete(from);
      },
      readdir: async () => [...files.keys()].map((file) => path.basename(file)),
    } as unknown as ServerDeps["fs"];
    running = await startServer({ ...value, fs });
    const { port } = running;
    expect(await stateStatus(port, "")).toBe(401);
    expect((await askLogin(port, { action: "status" })).body.digits).toBeNull();
    const codeCard = (): { code: string } | undefined =>
      browser.cards.find((card): card is { code: string } => Object.hasOwn(card as object, "code"));
    expect(codeCard()).toBeUndefined();

    await askLogin(port, { action: "showCode" });
    const { code } = await eventually(() => {
      const card = codeCard();
      expect(card).toBeDefined();
      return card!;
    });
    // The card says how long the code can be used.
    expect(codeCard()).toEqual({ code, minutes: 10 });
    expect(messages(records, "warn").some((line) => line.includes(code))).toBe(true);
    const { ticket } = (await askLogin(port, { action: "enterCode", code })).body;
    const created = await askLogin(port, { action: "create", ticket, pin: "904512" });
    expect(messages(records, "error")).toEqual([]);
    expect(created.body).toEqual({ ok: true });
    expect(await stateStatus(port, created.cookie)).toBe(200);
    expect(files.get(running.data.pinFile)!.toString("latin1")).not.toContain("904512");
    await running.stop();

    running = await startServer({ ...value, fs });
    // The old session is gone, the PIN is not.
    expect(await stateStatus(running.port, created.cookie)).toBe(401);
    expect((await askLogin(running.port, { action: "status" })).body.digits).toBe(6);
    const again = await askLogin(running.port, { action: "login", pin: "904512" });
    expect(await stateStatus(running.port, again.cookie)).toBe(200);
    expect(JSON.stringify(records)).not.toContain("904512");
  });

  it("is set up again when its file cannot be read: the page never opens by itself", async () => {
    const { value, records } = deps({}, { files: { [path.join(DATA, "page-pin.bin")]: "broken" } });
    running = await startServer(value);
    expect((await askLogin(running.port, { action: "status" })).body.digits).toBeNull();
    expect(await stateStatus(running.port, "")).toBe(401);
    expect(messages(records, "error").some((line) => line.includes("PIN"))).toBe(true);
  });

  it("ends the other sessions and their event streams when it is changed", async () => {
    const { value } = deps({});
    running = await openServer(value);
    const { port } = running;
    const other = await logIn(port);
    const events = await fetch(`http://127.0.0.1:${port}/api/events`, { headers: { Cookie: other } });
    const changed = await askLogin(port, { action: "change", pin: TEST_PIN, newPin: "12345678" }, session);
    expect(changed.body).toEqual({ ok: true });
    // The stream ends: reading it to its end does not wait for ever.
    await events.text();
    expect(await stateStatus(port, other)).toBe(401);
    expect(await stateStatus(port, session)).toBe(401);
    expect(await stateStatus(port, changed.cookie)).toBe(200);
  });
});

describe("the display and the clock", () => {
  it("shows the clock on the simulated display, in the time zone and language of the environment", async () => {
    const { value, browser, written, records } = deps({ LANG: "de_DE.UTF-8" });
    running = await openServer(value);
    expect(browser.launched).toStrictEqual([{ locale: "de", timezoneId: "Europe/Berlin" }]);
    await eventually(() => expect(running!.engine.state).toBe("connected"));
    await eventually(() => expect(browser.pages).toHaveLength(1));
    browser.pages[0]!.onRendered();
    await eventually(() => expect(running!.engine.latestFrame()).not.toBeNull());
    const base = `http://127.0.0.1:${running.port}`;
    const preview = await visit(`${base}/preview.png`);
    expect(preview.headers.get("content-type")).toBe("image/png");
    const again = await visit(`${base}/preview.png`);
    expect(new Uint8Array(await again.arrayBuffer())).toEqual(new Uint8Array(await preview.arrayBuffer()));
    const page = await (await visit(`${base}/`)).text();
    expect(page).toBe(WEB_ASSETS.html);
    expect(await shownMode(running.port)).toBe("clock");
    expect(messages(records, "error")).toEqual([]);

    // A browser that is gone already does not hold up the stop.
    browser.close.mockRejectedValueOnce(new Error("Browser closed"));
    await running.stop();
    running = null;
    expect(browser.close).toHaveBeenCalled();
    expect(written.some((file) => file.startsWith(path.join(DATA, "simulated.png")))).toBe(true);
  });

  it("shows the clock instead when the settings name a source the server does not offer", async () => {
    const { value, records } = deps(
      {},
      { files: { [path.join(DATA, "settings.json")]: JSON.stringify({ screenMode: "mediaplayer" }) } },
    );
    running = await openServer(value);
    expect(messages(records, "info").some((message) => message.includes("not offered"))).toBe(true);
    expect(await shownMode(running.port)).toBe("clock");
  });

  it("shows the clock instead when the gallery folder is outside the allowed roots", async () => {
    const { value, records } = deps(
      {},
      {
        files: {
          [path.join(DATA, "settings.json")]: JSON.stringify({
            screenMode: "gallery",
            galleryFolder: path.resolve("src"),
          }),
        },
      },
    );
    running = await openServer(value);
    expect(messages(records, "error").some((message) => message.includes("gallery"))).toBe(true);
    expect(await shownMode(running.port)).toBe("clock");
  });

  it("shows the website through the browser of its own, with its storage in the data folder", async () => {
    const launched: unknown[] = [];
    const { value } = deps(
      { LANG: "fr_FR.UTF-8" },
      {
        files: {
          [path.join(DATA, "settings.json")]: JSON.stringify({
            screenMode: "website",
            websiteUrl: "https://example.com/",
          }),
        },
      },
    );
    running = await openServer({
      ...value,
      launchWebsite: async (options) => {
        launched.push(options);
        return {
          newPage: async () => ({
            goto: async () => undefined,
            scrollTo: async () => undefined,
            screenshot: async () => encodePng({ width: 1, height: 1, data: new Uint8Array([1, 2, 3, 255]) }),
            reachedBlockedAddress: () => false,
            scrollPosition: async () => null,
            input: async () => undefined,
            close: async () => undefined,
          }),
          close: async () => undefined,
        };
      },
    });
    expect(launched).toStrictEqual([
      { profileDir: path.join(DATA, "browser"), locale: "fr", timezoneId: "Europe/Berlin" },
    ]);
    expect(await shownMode(running.port)).toBe("website");
  });

  it("starts the website browser without a time zone when TZ is not set", async () => {
    const launched: unknown[] = [];
    const { value } = deps(
      { TZ: "" },
      {
        files: {
          [path.join(DATA, "settings.json")]: JSON.stringify({
            screenMode: "website",
            websiteUrl: "https://example.com/",
          }),
        },
      },
    );
    running = await openServer({
      ...value,
      launchWebsite: async (options) => {
        launched.push(options);
        throw new Error("no browser");
      },
    });
    expect(launched).toStrictEqual([{ profileDir: path.join(DATA, "browser"), locale: "en" }]);
  });

  it("shows the clock instead when the source of the settings cannot start, and says why", async () => {
    // Steam without a stored key.
    const { value, records } = deps(
      {},
      {
        files: {
          [path.join(DATA, "settings.json")]: JSON.stringify({
            screenMode: "steam",
            steamId: "76561198000000000",
          }),
        },
      },
    );
    running = await openServer(value);
    expect(messages(records, "error").some((message) => message.includes("steam"))).toBe(true);
    expect(await shownMode(running.port)).toBe("clock");
  });

  it("shows the LHM card with the host's sensors and says why the Network card stays empty", async () => {
    const { value, records } = deps(
      {},
      {
        files: {
          [path.join(DATA, "settings.json")]: JSON.stringify({
            screenMode: "lhm",
            lhmLayout: ["cpu", "network"],
          }),
        },
        sysfs: {
          readText: (file) =>
            file === "/proc/meminfo" ? "MemTotal: 1048576 kB\nMemAvailable: 524288 kB" : null,
          list: () => [],
          exists: () => false,
          realpath: () => null,
        },
      },
    );
    running = await openServer(value);
    const base = `http://127.0.0.1:${running.port}`;
    expect(await shownMode(running.port)).toBe("lhm");
    expect(messages(records, "info").some((message) => message.includes("/hostnet"))).toBe(true);
    expect(messages(records, "error")).toEqual([]);

    const report = (await (await visit(`${base}/api/diagnostics`)).json()) as {
      version: string;
      nvidiaSmi: string;
      tree: unknown;
    };
    expect(report.version).toBe("9.9.9");
    expect(report.nvidiaSmi).toContain("ENOENT");
    // The host name is replaced; the RAM node carries the memory of /proc/meminfo.
    expect(JSON.stringify(report.tree)).not.toContain("testhost");
    expect(JSON.stringify(report.tree)).toContain('"HardwareId":"/ram"');
  });

  it("does not say the Network card is empty when an adapter of the host is mounted under /hostnet", async () => {
    const { value, records } = deps(
      {},
      {
        files: {
          [path.join(DATA, "settings.json")]: JSON.stringify({ screenMode: "lhm", lhmLayout: ["network"] }),
        },
        sysfs: {
          readText: () => null,
          list: (folder) => (folder === "/hostnet" ? ["eth0"] : []),
          exists: () => false,
          realpath: () => null,
        },
      },
    );
    running = await openServer(value);
    expect(await shownMode(running.port)).toBe("lhm");
    expect(messages(records, "info").some((message) => message.includes("/hostnet"))).toBe(false);
  });

  it("does not mention the host network when the LHM card has no Network card or the host network is on", async () => {
    for (const [env, layout] of [
      [{}, ["cpu"]],
      [{ HOST_NETWORK: "true" }, ["network"]],
    ] as const) {
      const { value, records } = deps(env, {
        files: {
          [path.join(DATA, "settings.json")]: JSON.stringify({ screenMode: "lhm", lhmLayout: layout }),
        },
      });
      const server = await openServer(value);
      expect(messages(records, "info").some((message) => message.includes("/hostnet"))).toBe(false);
      await server.stop();
    }
  });

  it("keeps running without the clock when Chromium cannot start", async () => {
    const { value, records } = deps(
      { TZ: "" },
      {
        launchBrowser: async () => {
          throw new Error("no sandbox");
        },
      },
    );
    running = await openServer(value);
    expect(messages(records, "error").join("\n")).toContain("no sandbox");
    expect((await visit(`http://127.0.0.1:${running.port}/healthz`)).status).toBe(200);
    // Nothing was drawn yet: no picture, and no failed request either.
    expect((await visit(`http://127.0.0.1:${running.port}/preview.png`)).status).toBe(404);
    expect(await shownMode(running.port)).toBeNull();

    const odd = deps(
      {},
      {
        launchBrowser: () => Promise.reject("odd"),
      },
    );
    const second = await openServer(odd.value);
    expect(messages(odd.records, "error").join("\n")).toContain("odd");
    await second.stop();
  });

  it("waits for a missing panel on a device path and stays healthy", async () => {
    const { value, browser } = deps({ DISPLAY_PATH: "/dev/ttyACM0", TZ: "" });
    running = await openServer(value);
    expect(browser.launched).toStrictEqual([{ locale: "en" }]);
    await eventually(() => expect(running!.engine.state).toBe("missing"));
    const health = await (await visit(`http://127.0.0.1:${running.port}/healthz`)).json();
    expect(health).toEqual({ status: "ok" });
  });
});

/**
 * The state the configuration page asks for.
 * @param port the port of the server
 * @returns the parsed answer
 */
async function stateOf(port: number) {
  return (await (await visit(`http://127.0.0.1:${port}/api/state`)).json()) as {
    display: { width: number; height: number; state: string; retentionRemainingMs: number | null };
    modes: { mode: string; usable: boolean }[];
    galleryRoots: string[];
    transfers: unknown[];
    updates: unknown;
  };
}

// A black picture for the 3.5" display whose first pixel has some red.
function picture(red: number) {
  const data = new Uint8Array(320 * 480 * 4);
  data[0] = red;
  return { data, width: 320, height: 480 };
}

/**
 * The line of a problem report about the connection.
 * @param text the report
 * @returns that line
 */
function connectionLine(text: string): string | undefined {
  return text.split("\n").find((line) => line.startsWith("Connection:"));
}

describe("what the server hands to its parts", () => {
  it("runs against image retention for the page and tells every open page", async () => {
    const { value } = deps({});
    running = await openServer(value);
    const { port } = running;
    await eventually(async () => expect((await stateOf(port)).display.state).toBe("connected"));
    expect((await stateOf(port)).display.retentionRemainingMs).toBeNull();
    const events = await visit(`http://127.0.0.1:${port}/api/events`);
    const reader = events.body!.pipeThrough(new TextDecoderStream()).getReader();
    let heard = "";
    const answer = await visit(`http://127.0.0.1:${port}/api/retention`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: '{"running":true}',
    });
    expect(answer.status).toBe(200);
    while (!heard.includes("event: display")) heard += (await reader.read()).value ?? "";
    await reader.cancel();
    expect((await stateOf(port)).display.retentionRemainingMs).toBeGreaterThan(0);
  });

  it("tells every open page which regions are sent, and the transfer once it has ended", async () => {
    const { value } = deps({});
    running = await openServer(value);
    const { port, engine } = running;
    await eventually(() => expect(engine.state).toBe("connected"));
    for (const shade of [0, 100]) {
      engine.submit(picture(shade));
      await eventually(() => expect(engine.busy).toBe(false));
    }
    const events = await visit(`http://127.0.0.1:${port}/api/events`);
    const reader = events.body!.pipeThrough(new TextDecoderStream()).getReader();
    engine.submit(picture(255));
    let heard = "";
    while (!heard.includes('"kind":"region"')) heard += (await reader.read()).value ?? "";
    await reader.cancel();
    expect(heard).toContain('event: regions\ndata: {"areas":[{"x":0,"y":0,');
    expect(heard.indexOf("event: regions")).toBeLessThan(heard.indexOf("event: transfer"));
    expect(heard).toContain(JSON.stringify((await stateOf(port)).transfers.at(-1)));
    // The problem report counts the pictures that were sent.
    expect(await (await visit(`http://127.0.0.1:${port}/api/report`)).text()).toMatch(/Pictures: sent [1-9]/);
  });

  it("offers a newer version on every open page and keeps the choice of the automatic check", async () => {
    const { value, records } = deps({});
    const fetchFn = vi.fn<ServerDeps["fetchFn"]>(
      async () => new Response(JSON.stringify({ tag_name: "v10.0.0" })),
    );
    running = await openServer({ ...value, fetchFn });
    const { port } = running;
    const post = async (body: unknown) =>
      (
        await visit(`http://127.0.0.1:${port}/api/update`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        })
      ).json();
    expect((await stateOf(port)).updates).toEqual({ automatic: true, available: null });
    const events = await visit(`http://127.0.0.1:${port}/api/events`);
    const reader = events.body!.pipeThrough(new TextDecoderStream()).getReader();
    expect(await post({ check: true })).toEqual({ ok: true, result: "available" });
    let heard = "";
    while (!heard.includes("event: state")) heard += (await reader.read()).value ?? "";
    await reader.cancel();
    expect(messages(records, "info").some((message) => message.includes("10.0.0"))).toBe(true);
    // However many pages ask: GitHub is not asked again at once.
    expect(await post({ check: true })).toEqual({ ok: true, result: "available" });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(await post({ automatic: false })).toEqual({ ok: true });
    expect((await stateOf(port)).updates).toEqual({ automatic: false, available: "10.0.0" });
  });

  it.each([
    ["9.9.9", 1],
    ["dev", 0],
  ])("looks for a newer version by itself, but not in development (%s)", async (version, starts) => {
    const start = vi.spyOn(UpdateCheck.prototype, "start");
    const stop = vi.spyOn(UpdateCheck.prototype, "stop");
    running = await openServer({ ...deps({}).value, version });
    expect(start).toHaveBeenCalledTimes(starts);
    expect(stop).not.toHaveBeenCalled();
    await running.stop();
    expect(stop).toHaveBeenCalledTimes(1);
    start.mockRestore();
    stop.mockRestore();
  });

  it("makes a problem report of the versions, the display and the end of the log", async () => {
    const { value } = deps({});
    running = await openServer(value);
    const { port, engine } = running;
    await eventually(() => expect(engine.state).toBe("connected"));
    await eventually(async () => expect(await shownMode(port)).toBe("clock"));
    const report = async () => (await visit(`http://127.0.0.1:${port}/api/report`)).text();
    const text = await report();
    for (const fact of [
      "9.9.9",
      "160.0",
      process.versions.node,
      "linux 6.12.0 x64",
      ": clock",
      "something broke",
    ])
      expect(text).toContain(fact);
    expect(text).toContain("(Docker)");
    const issue = (await visit(`http://127.0.0.1:${port}/api/report`)).headers.get("x-issue-url") ?? "";
    expect(new URL(issue).searchParams.get("variant")).toBe("Docker");
    expect(new URL(issue).searchParams.get("display")).toContain("Simulated display");
    expect(text).toContain("Connection: connected");
    expect(text).toContain("display path simulated");
    await engine.stop();
    expect(await report()).not.toBe(text);
    expect(connectionLine(await report())).not.toBe(connectionLine(text));
  });

  it("names the display and the kind of a configured path in the report", async () => {
    const { value } = deps({ DISPLAY_PATH: "/dev/ttyACM0" });
    running = await openServer(value);
    const { port, engine } = running;
    await eventually(() => expect(engine.state).not.toBe("connecting"));
    const text = await (await visit(`http://127.0.0.1:${port}/api/report`)).text();
    expect(text).toContain("display path path");
    expect(text).toMatch(/protocol: revA|Last failure: /);
  });

  it("makes a problem report without a browser too", async () => {
    const { value } = deps({}, { launchBrowser: () => Promise.reject(new Error("no Chromium")) });
    running = await openServer(value);
    const text = await (await visit(`http://127.0.0.1:${running.port}/api/report`)).text();
    expect(text).not.toMatch(/null|undefined/);
    expect(text).toMatch(/^Chromium [^,]+, Node/m);
  });

  it("tells the page that the maker's software of the found display must be closed", async () => {
    // A cooler of the maker that cannot be opened: the note must come all the same.
    const cooler = Object.assign(new FakeUsbDevice(), {
      productId: 0xa021,
      open: () => Promise.reject(new Error("LIBUSB_ERROR_ACCESS")),
    });
    const { value } = deps({ DISPLAY_PATH: "auto" });
    const server = await openServer({ ...value, usbDevices: async () => [cooler] });
    running = server;
    await eventually(async () =>
      expect((await stateOf(server.port)).display).toMatchObject({ makerSoftware: true }),
    );
  });

  it("leaves the dark screen of the simulated display in its file when it stops", async () => {
    const { value } = deps({});
    const pictures: Uint8Array[] = [];
    const fs: ServerDeps["fs"] = {
      ...value.fs,
      writeFile: async (file: string, data: Uint8Array) => {
        if (file.endsWith("simulated.png.tmp")) pictures.push(data);
      },
    } as ServerDeps["fs"];
    const server = await openServer({ ...value, fs });
    await eventually(() => expect(server.engine.state).toBe("connected"));
    await server.stop();
    const last = decodePng(pictures.at(-1)!);
    expect(last.data.every((byte, index) => index % 4 === 3 || byte === 0)).toBe(true);
  });

  it("ends the sessions, the display link and the live pages when it stops", async () => {
    const login = vi.spyOn(PageLogin.prototype, "close");
    const events = vi.spyOn(EventHub.prototype, "close");
    const { value } = deps({});
    const server = await openServer(value);
    await server.stop();
    expect(login).toHaveBeenCalledTimes(1);
    expect(events).toHaveBeenCalledTimes(1);
    login.mockRestore();
    events.mockRestore();
  });

  it("takes the size of the simulated display from its name", async () => {
    const { value } = deps({ DISPLAY_PATH: "simulated:5" });
    running = await openServer(value);
    expect((await stateOf(running.port)).display).toMatchObject({ width: 480, height: 800 });
  });

  it("tells the page that a simulated display is round", async () => {
    const { value } = deps({ DISPLAY_PATH: "simulated:2.8" });
    const server = await openServer(value);
    running = server;
    await eventually(async () =>
      expect((await stateOf(server.port)).display).toMatchObject({ state: "connected", round: true }),
    );
  });

  it("lets a real panel use hardware flow control unless SERIAL_RTSCTS is off", async () => {
    for (const [setting, expected] of [
      ["auto", true],
      ["on", true],
      ["off", false],
    ] as const) {
      const { value, portOptions } = deps({ DISPLAY_PATH: "/dev/ttyACM0", SERIAL_RTSCTS: setting });
      const server = await openServer(value);
      await eventually(() => expect(portOptions.length).toBeGreaterThan(0));
      expect(portOptions[0]!.rtscts).toBe(expected);
      await server.stop();
    }
  });

  it("speaks to a display whose identity fits two models as the settings say", async () => {
    const device = "/sys/class/tty/ttyACM0";
    const ids: Record<string, string> = { idVendor: "1a86", idProduct: "5722" };
    const sysfs: ServerDeps["sysfs"] = {
      readText: (file) => ids[file.replace(`${device}/device/../`, "")] ?? null,
      list: (folder) => (folder === "/sys/class/tty" ? ["ttyACM0"] : []),
      exists: (file) => file === device || file === "/dev/ttyACM0",
      realpath: () => null,
    };
    for (const [displayModel, bytes] of [
      ["turing-3.5", 6],
      ["xuanfang-3.5", 10],
    ] as const) {
      const { value } = deps(
        { DISPLAY_PATH: "/dev/ttyACM0", RESET_ON_STARTUP: "false" },
        { files: { [path.join(DATA, "settings.json")]: JSON.stringify({ displayModel }) }, sysfs },
      );
      const written: number[] = [];
      const portFactory: ServerDeps["portFactory"] = () => ({
        isOpen: true,
        open: (callback) => callback(null),
        write: (data, callback) => {
          written.push(data.length);
          callback(null);
          return true;
        },
        drain: (callback) => callback(null),
        close: (callback) => callback(null),
        on: () => undefined,
      });
      const server = await openServer({ ...value, portFactory });
      await eventually(() => expect(written[0]).toBe(bytes));
      await server.stop();
    }
  });

  it("reports the gallery folders, which sources can start and the transfers to the page", async () => {
    const { value, browser } = deps({});
    running = await openServer(value);
    await eventually(() => expect(browser.pages).toHaveLength(1));
    browser.pages[0]!.onRendered();
    await eventually(async () => expect((await stateOf(running!.port)).transfers.length).toBeGreaterThan(0));
    const state = await stateOf(running.port);
    expect(state.galleryRoots).toEqual([DATA, "/media"]);
    expect(state.modes.find((mode) => mode.mode === "clock")?.usable).toBe(true);
  });

  it("offers no source as usable while the sources do not run, and stopping then is no failure", async () => {
    const { value, records } = deps(
      {},
      {
        launchBrowser: async () => {
          throw new Error("no sandbox");
        },
      },
    );
    running = await openServer(value);
    expect((await stateOf(running.port)).modes.some((mode) => mode.usable)).toBe(false);
    await running.stop();
    running = null;
    // Only the start's own error: no source ran, so none failed to stop.
    expect(messages(records, "error")).toHaveLength(1);
  });

  it("shows the gallery of a folder under the allowed roots", async () => {
    const folder = await nodeFs.mkdtemp(path.join(os.tmpdir(), "glimmer-gallery-"));
    try {
      await nodeFs.writeFile(
        path.join(folder, "one.png"),
        encodePng({ width: 1, height: 1, data: new Uint8Array([1, 2, 3, 255]) }),
      );
      const { value, records } = deps(
        {},
        {
          files: {
            [path.join(DATA, "settings.json")]: JSON.stringify({
              screenMode: "gallery",
              galleryFolder: folder,
            }),
          },
          galleryRoots: [folder],
        },
      );
      running = await openServer(value);
      expect(messages(records, "error")).toEqual([]);
      expect(await shownMode(running.port)).toBe("gallery");
    } finally {
      await nodeFs.rm(folder, { recursive: true, force: true });
    }
  });

  it("writes the picture of the simulated display while it runs, not only at the stop", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const { value, browser, written } = deps({});
      running = await openServer(value);
      await eventually(() => expect(browser.pages).toHaveLength(1));
      browser.pages[0]!.onRendered();
      await eventually(() => expect(running!.engine.latestFrame()).not.toBeNull());
      await eventually(() => expect(running!.engine.busy).toBe(false));
      await vi.advanceTimersByTimeAsync(1000);
      await eventually(() => expect(written.some((file) => file.includes("simulated.png"))).toBe(true));
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not talk about the Network card while another source is shown", async () => {
    const { value, records } = deps(
      {},
      {
        files: {
          [path.join(DATA, "settings.json")]: JSON.stringify({ screenMode: "clock", lhmLayout: ["network"] }),
        },
      },
    );
    running = await openServer(value);
    expect(await shownMode(running.port)).toBe("clock");
    expect(messages(records, "info").some((message) => message.includes("/hostnet"))).toBe(false);
  });

  it("gives the LHM card the sensor tree of the host", async () => {
    const { value, browser } = deps(
      {},
      {
        files: {
          [path.join(DATA, "settings.json")]: JSON.stringify({ screenMode: "lhm", lhmLayout: ["ram"] }),
        },
        sysfs: {
          readText: (file) =>
            file === "/proc/meminfo" ? "MemTotal: 1048576 kB\nMemAvailable: 524288 kB" : null,
          list: () => [],
          exists: () => false,
          realpath: () => null,
        },
      },
    );
    running = await openServer(value);
    // The RAM of /proc/meminfo reaches the card (an empty tree would show a message instead).
    await eventually(() =>
      expect(browser.cards).toContainEqual(
        expect.objectContaining({
          body: expect.objectContaining({ kind: "status", ram: expect.objectContaining({ percent: 50 }) }),
        }),
      ),
    );
  });
});

describe("the stop", () => {
  it("stops the sources, and ends the streams of the pages with the end of the display", async () => {
    const { value, browser, records } = deps({});
    running = await openServer(value);
    await eventually(() => expect(browser.pages).toHaveLength(1));
    const received: string[] = [];
    let ended = false;
    const outgoing = request(
      { host: "127.0.0.1", port: running.port, path: "/api/events", headers: { Cookie: session } },
      (response) => {
        response.on("data", (chunk: Buffer) => received.push(chunk.toString()));
        response.on("end", () => (ended = true));
      },
    );
    outgoing.on("error", () => undefined);
    outgoing.end();
    await eventually(() => expect(received.join("")).toContain("retry"));
    await running.stop();
    running = null;
    expect(browser.closedPages.count).toBeGreaterThan(0);
    expect(messages(records, "info").every((message) => message.length > 0)).toBe(true);
    expect(messages(records, "error")).toEqual([]);
    await eventually(() => expect(received.join("")).toContain("event: display"));
    await eventually(() => expect(ended).toBe(true));
  });

  it("calls off the deadline of the sources once they stopped, and counts no failed step", async () => {
    const { value, records } = deps({});
    running = await openServer(value);
    const timers = vi.spyOn(globalThis, "setTimeout");
    const cleared = vi.spyOn(globalThis, "clearTimeout");
    try {
      await running.stop();
      const index = timers.mock.calls.findIndex(([, ms]) => ms === 5000);
      expect(index).toBeGreaterThanOrEqual(0);
      expect(cleared).toHaveBeenCalledWith(timers.mock.results[index]!.value);
      expect(messages(records, "info").at(-1)).not.toMatch(/\d/);
    } finally {
      timers.mockRestore();
      cleared.mockRestore();
    }
  });

  it("takes no change from the API once it began, and says so", async () => {
    const { value, browser } = deps({});
    running = await openServer(value);
    let release!: () => void;
    browser.closing.gate = new Promise<void>((resolve) => (release = resolve));
    const stopping = running.stop();
    await eventually(() => expect(browser.close).toHaveBeenCalled());
    const base = `http://127.0.0.1:${running.port}`;
    const headers = { "Content-Type": "application/json" };
    const settings = await visit(`${base}/api/settings`, {
      method: "POST",
      headers,
      body: JSON.stringify({ brightness: 20 }),
    });
    expect(settings.status).toBe(503);
    const call = await visit(`${base}/api/steam:status`, { method: "POST", headers, body: "[]" });
    expect(call.status).toBe(503);
    release();
    await stopping;
    running = null;
  });
});

describe("startServer without an injected listener", () => {
  it("listens on PORT on all addresses", async () => {
    const probe = await startHttpServer(() => undefined, 0, "127.0.0.1");
    const port = probe.port;
    await probe.close();
    const { value } = deps({ PORT: String(port) }, { listen: false });
    running = await openServer(value);
    expect(running.port).toBe(port);
    expect((await visit(`http://127.0.0.1:${port}/healthz`)).status).toBe(200);
  });
});
