import { randomBytes } from "node:crypto";
import { request } from "node:http";
import * as nodeFs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Orientation } from "../../src/shared/display/panelDriver";
import { Cmd } from "../../src/shared/display/drivers/lcdRevA";
import { getLanguage, setLanguage, t } from "../../src/shared/i18n/translate";
import { BRIGHTNESS_MAX } from "../../src/shared/settings";
import { Logger } from "../../src/shared/diagnostics/logger";
import type { LogRecord } from "../../src/shared/diagnostics/logger";
import { SimulatedPanel } from "./display/simulatedPanel";
import type { NodePort } from "./display/nodeSerialLink";
import { SetupCodeView } from "./auth/setupCodeView";
import { startHttpServer } from "./http/httpServer";
import { ContentController } from "./sources/contentController";
import { ContentRuntime } from "./sources/contentRuntime";
import { startServer } from "./main";
import type { RunningServer } from "./main";
import type { ServerDeps } from "./serverDeps";
import type { RunningCardBrowser } from "./render/chromiumBrowser";
import { decodePng, encodePng } from "./render/pngFrame";
import { imageToRgb565LE } from "../../src/shared/display/rgb565";
import { eventually, logIn, offlineUpdates, pinFiles } from "./testUtils";

const DATA = path.resolve("glimmer-api-data");
const STEAM_KEY = "0123456789ABCDEF0123456789ABCDEF";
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

afterEach(async () => {
  vi.useRealTimers();
  await running?.stop();
  running = null;
  setLanguage("en");
});

/** A file system in memory that behaves like the parts of fs/promises the server uses. */
class MemoryFs {
  readonly files = new Map<string, Buffer>(Object.entries(PIN_FILES));

  private missing(): Error {
    return Object.assign(new Error("ENOENT"), { code: "ENOENT" });
  }

  mkdir = async (): Promise<void> => undefined;
  chmod = async (): Promise<void> => undefined;
  access = async (): Promise<void> => undefined;
  rm = async (file: string): Promise<void> => {
    this.files.delete(file);
  };
  stat = async (file: string) => {
    const content = this.files.get(file);
    if (!content) throw this.missing();
    return { size: content.length, isFile: () => true };
  };
  readFile = async (file: string, encoding?: "utf8"): Promise<string | Buffer> => {
    const content = this.files.get(file);
    if (!content) throw this.missing();
    return encoding ? content.toString("utf8") : content;
  };
  writeFile = async (file: string, data: string | Uint8Array, options?: { flag?: string }): Promise<void> => {
    if (options?.flag === "wx" && this.files.has(file))
      throw Object.assign(new Error("EEXIST"), { code: "EEXIST" });
    this.files.set(file, Buffer.from(data));
  };
  rename = async (from: string, to: string): Promise<void> => {
    const content = this.files.get(from);
    if (!content) throw this.missing();
    this.files.set(to, content);
    this.files.delete(from);
  };
  copyFile = async (from: string, to: string): Promise<void> => {
    const content = this.files.get(from);
    if (!content) throw this.missing();
    this.files.set(to, content);
  };
  open = async (file: string) => {
    let content = "";
    return {
      writeFile: async (data: string) => {
        content = data;
      },
      sync: async () => undefined,
      close: async () => {
        this.files.set(file, Buffer.from(content));
      },
    };
  };
}

/**
 * A screenshot in one grey.
 * @param size the size of the page
 * @returns the PNG
 */
function shotOf(size: { width: number; height: number }) {
  const { width, height } = size;
  return encodePng({ width, height, data: new Uint8Array(width * height * 4).fill(200) });
}

/** A serial port that is wired to a simulated panel. */
class PanelPort implements NodePort {
  isOpen = false;
  private readonly panel: SimulatedPanel;
  private readonly answer: number;
  private onData: ((data: Uint8Array) => void) | null = null;
  /**
   * @param panel the simulated panel
   * @param answer the byte it repeats as the answer to HELLO (1: a 3.5", 2: a 5")
   */
  constructor(panel: SimulatedPanel, answer: number) {
    this.panel = panel;
    this.answer = answer;
  }
  open(callback: (error: Error | null) => void): void {
    this.isOpen = true;
    callback(null);
  }
  write(data: Buffer, callback: (error: Error | null) => void): boolean {
    if (data[0] === Cmd.HELLO && data.length === 6) this.onData?.(new Uint8Array(6).fill(this.answer));
    else this.panel.receive(new Uint8Array(data));
    callback(null);
    return true;
  }
  drain(callback: (error: Error | null) => void): void {
    callback(null);
  }
  close(callback: (error: Error | null) => void): void {
    this.isOpen = false;
    callback(null);
  }
  on(event: string, listener: (arg: never) => void): this {
    if (event === "data") this.onData = listener as unknown as (data: Uint8Array) => void;
    return this;
  }
}

/**
 * A server on a real-looking device path whose panel is simulated, with files in memory.
 * @param fs the files (shared between two starts to test a restart)
 * @param options what differs
 * @param options.browser false: Chromium cannot start
 * @param options.env more variables
 * @param options.fiveInch the panel is a 5" that names its size
 * @returns the dependencies, the panel and what was recorded
 */
function setup(
  fs: object = new MemoryFs(),
  options: { browser?: boolean; env?: Record<string, string>; fiveInch?: boolean } = {},
) {
  const records: LogRecord[] = [];
  const logger = new Logger();
  logger.addSink((record) => records.push(record));
  const panel = new SimulatedPanel(
    options.fiveInch ? { width: 480, height: 800 } : { width: 320, height: 480 },
  );
  const pages: unknown[] = [];
  const cards: unknown[] = [];
  const browser: RunningCardBrowser = {
    version: "160.0",
    close: async () => undefined,
    newPage: async (size, events) => {
      pages.push(events);
      let shot = shotOf(size);
      return {
        goto: async () => undefined,
        deliver: async (card) => {
          cards.push(card);
        },
        screenshot: async () => shot,
        setViewport: async (next) => {
          shot = shotOf(next);
        },
        close: async () => undefined,
      };
    },
  };
  const value: ServerDeps = {
    env: {
      DATA_DIR: DATA,
      TZ: "Europe/Berlin",
      DISPLAY_PATH: "/dev/ttyACM0",
      RESET_ON_STARTUP: "false",
      ...options.env,
    },
    logger,
    recentLog: () => "[t] [WARN] something broke",
    system: "linux 6.12.0 x64",
    fs: fs as unknown as ServerDeps["fs"],
    ...offlineUpdates(),
    randomBytes,
    version: "9.9.9",
    onSignal: () => undefined,
    exit: vi.fn(),
    portFactory: () => new PanelPort(panel, options.fiveInch ? 2 : 1),
    usbDevices: async () => [],
    runProgram: async () => 0,
    sysfs: { readText: () => null, list: () => [], exists: () => false, realpath: () => null },
    statfs: () => null,
    runForOutput: () => Promise.reject(Object.assign(new Error("ENOENT"), { code: "ENOENT" })),
    // As in the real server: the clock of the sensors is monotonic and counts from the start of the process.
    now: () => performance.now(),
    wallClock: () => Date.now(),
    // The display engine's waits (after the reset, between attempts) do not take real time.
    sleep: async () => undefined,
    hostname: () => "testhost",
    launchBrowser:
      options.browser === false ? () => Promise.reject(new Error("no Chromium")) : async () => browser,
    templatesDir: path.resolve("dist", "templates"),
    webAssets: { html: "<!doctype html>", script: "", styles: "", loginHtml: "", loginScript: "" },
    launchWebsite: async () => {
      throw new Error("no website browser in this test");
    },
    galleryFs: nodeFs,
    listen: (handler) => startHttpServer(handler, 0, "127.0.0.1"),
  };
  return { value, panel, pages, cards, records, fs: fs as MemoryFs };
}

/**
 * Send a JSON request the way the page does.
 * @param server the server
 * @param method the method
 * @param route the path
 * @param body the value to send as JSON
 * @param headers more headers
 * @returns the status and the parsed answer
 */
async function api(
  server: RunningServer,
  method: "GET" | "POST",
  route: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; json: Record<string, unknown>; text: string }> {
  const response = await fetch(`http://127.0.0.1:${server.port}${route}`, {
    method,
    headers: {
      Cookie: session,
      ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return {
    status: response.status,
    json: text.startsWith("{") ? (JSON.parse(text) as Record<string, unknown>) : {},
    text,
  };
}

describe("the language", () => {
  it("is the one of LANG, for the texts of the modules", async () => {
    const { value } = setup(undefined, { env: { LANG: "de_DE.UTF-8" } });
    running = await openServer(value);
    expect(getLanguage()).toBe("de");
    const state = await api(running, "GET", "/api/state");
    expect(state.json.language).toBe("de");
  });
});

describe("the setup code", () => {
  it("is drawn again when the panel names another size than expected", async () => {
    const redraw = vi.spyOn(SetupCodeView.prototype, "redraw");
    const { value } = setup(new MemoryFs(), { fiveInch: true });
    running = await openServer(value);
    // Once when Chromium has started, and once when the panel has named its size.
    await eventually(() => expect(redraw).toHaveBeenCalledTimes(2));
    redraw.mockRestore();
  });
});

describe("the preview", () => {
  it("shows exactly what the panel shows", async () => {
    const { value, panel, pages } = setup();
    running = await openServer(value);
    await eventually(() => expect(pages).toHaveLength(1));
    (pages[0] as { onRendered: () => void }).onRendered();
    await eventually(() => expect(panel.state().rgb565[0]).not.toBe(0));
    await eventually(() => expect(running!.engine.busy).toBe(false));
    const response = await fetch(`http://127.0.0.1:${running.port}/preview.png`, {
      headers: { Cookie: session },
    });
    const preview = decodePng(new Uint8Array(await response.arrayBuffer()));
    expect(imageToRgb565LE(preview)).toEqual(panel.state().rgb565);
  });
});

describe("the settings API on a running server", () => {
  it("applies a change at once: brightness 100 arrives as 60 % at the panel, and the file is written", async () => {
    const { value, panel, fs } = setup();
    running = await openServer(value);
    await eventually(() => expect(running!.engine.state).toBe("connected"));
    expect(panel.state().brightness).toBe(15);
    const answer = await api(running, "POST", "/api/settings", { brightness: 100 });
    expect(answer.status).toBe(200);
    expect(answer.json).toMatchObject({ ok: true, changed: ["brightness"] });
    expect(panel.state().brightness).toBe(BRIGHTNESS_MAX);
    const saved = JSON.parse((fs.files.get(path.join(DATA, "settings.json")) ?? "{}").toString()) as Record<
      string,
      unknown
    >;
    expect(saved.brightness).toBe(BRIGHTNESS_MAX);
    expect((await api(running, "GET", "/api/state")).json).toMatchObject({
      settings: { brightness: BRIGHTNESS_MAX },
    });
  });

  it("draws the content at the size a bigger panel names", async () => {
    const { value, panel, pages } = setup(new MemoryFs(), { fiveInch: true });
    running = await openServer(value);
    const server = running;
    await eventually(() => {
      (pages.at(-1) as { onRendered: () => void }).onRendered();
      expect(server.engine.state).toBe("connected");
      expect(Object.values(server.engine.frameSize()).toSorted((a, b) => a - b)).toEqual([480, 800]);
      expect(server.engine.latestFrame()).toMatchObject(server.engine.frameSize());
      expect(panel.state().rgb565).toEqual(imageToRgb565LE(server.engine.latestFrame()!));
    });
  });

  it("turns the display for a new orientation and reports the new frame size", async () => {
    const { value, panel } = setup();
    running = await openServer(value);
    await eventually(() => expect(running!.engine.state).toBe("connected"));
    await api(running, "POST", "/api/settings", { orientation: "landscape" });
    await eventually(() => expect(panel.state().orientation).toBe(Orientation.LANDSCAPE));
    await eventually(() => expect(running!.engine.state).toBe("connected"));
    expect((await api(running, "GET", "/api/state")).json).toMatchObject({
      display: { width: 480, height: 320 },
    });
  });

  it("keeps the settings over a restart", async () => {
    const first = setup();
    running = await openServer(first.value);
    await api(running, "POST", "/api/settings", { orientation: "reverse_portrait", clockMinimal: true });
    await running.stop();
    running = await openServer(setup(first.fs).value);
    expect((await api(running, "GET", "/api/state")).json).toMatchObject({
      settings: { orientation: "reverse_portrait", clockMinimal: true },
    });
  });

  it("starts the shown source again when a setting of it changes", async () => {
    const { value, pages } = setup();
    running = await openServer(value);
    await eventually(() => expect(pages).toHaveLength(1));
    await api(running, "POST", "/api/settings", { clockMinimal: true });
    await eventually(() => expect(pages).toHaveLength(2));
    // A setting of another source leaves the clock alone.
    await api(running, "POST", "/api/settings", { rssTheme: "light" });
    expect(pages).toHaveLength(2);
  });

  it("refuses wrong settings with their names and writes nothing", async () => {
    const { value, fs } = setup();
    running = await openServer(value);
    const answer = await api(running, "POST", "/api/settings", {
      brightness: "max",
      appUseWindowColors: true,
    });
    expect(answer.status).toBe(400);
    expect(answer.json).toEqual({
      ok: false,
      error: "invalidSettings",
      invalid: ["brightness", "appUseWindowColors"],
    });
    expect(fs.files.has(path.join(DATA, "settings.json"))).toBe(false);
  });

  it("answers 500 when the settings file cannot be written", async () => {
    const { value, fs } = setup();
    fs.open = async () => {
      throw new Error("EROFS");
    };
    running = await openServer(value);
    expect((await api(running, "POST", "/api/settings", { clockMinimal: true })).json).toEqual({
      ok: false,
      error: "writeFailed",
    });
  });
});

describe("secrets through the API", () => {
  it("stores a key encrypted, answers with two booleans, and never gives it back", async () => {
    // The key store of the modules writes to the real file system, so this test uses a real folder.
    const folder = await nodeFs.mkdtemp(path.join(os.tmpdir(), "glimmer-secrets-"));
    try {
      for (const [file, content] of Object.entries(await pinFiles(folder)))
        await nodeFs.writeFile(file, content);
      const { value } = setup(nodeFs, { env: { DATA_DIR: folder } });
      running = await openServer(value);
      const saved = await api(running, "POST", "/api/steam:saveSecret", [STEAM_KEY]);
      expect(saved.status).toBe(200);
      expect(saved.text).not.toContain(STEAM_KEY);
      expect((await api(running, "POST", "/api/steam:status", [])).json).toEqual({
        ok: true,
        result: { hasKey: true, encryptionAvailable: true },
      });
      const state = await api(running, "GET", "/api/state");
      expect(state.text).not.toContain(STEAM_KEY);
      expect((state.json.secrets as Record<string, unknown>).steam).toEqual({
        hasKey: true,
        encryptionAvailable: true,
      });
      const files = await nodeFs.readdir(folder);
      expect(files).toContain("steam-key.bin");
      for (const file of files) {
        const content = await nodeFs.readFile(path.join(folder, file));
        expect(content.toString("latin1")).not.toContain(STEAM_KEY);
      }
      await api(running, "POST", "/api/steam:clearSecret", []);
      expect((await api(running, "GET", "/api/state")).json).toMatchObject({
        secrets: { steam: { hasKey: false } },
      });
    } finally {
      await running?.stop();
      running = null;
      await nodeFs.rm(folder, { recursive: true, force: true });
    }
  });

  it("masks the path in the error of a module that could not write", async () => {
    const { value } = setup(new MemoryFs());
    running = await openServer(value);
    // The module writes to the real file system, where the data folder of this test does not exist.
    const answer = await api(running, "POST", "/api/steam:saveSecret", [STEAM_KEY]);
    expect(answer.status).toBe(422);
    expect(answer.text).not.toContain("glimmer-api-data");
    expect(answer.text).not.toContain("steam-key");
  });

  it("rejects a key of the wrong shape like the exe's IPC handler does", async () => {
    const { value } = setup();
    running = await openServer(value);
    expect((await api(running, "POST", "/api/steam:saveSecret", ["too short"])).json).toEqual({
      ok: false,
      error: "invalidArguments",
    });
  });

  it("moves the colours of the clock on every second while the colour cycle is on, and ends with the own ones", async () => {
    // The clock and the timers are the test's, so the seconds of the cycle do not take real time.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const { value, pages, cards } = setup();
    running = await openServer(value);
    await eventually(() => expect(cards).toHaveLength(1));
    const first = cards[0] as { style: { primary: number; secondary: number } };
    const own = first.style;

    // Turned on: the clock starts again, at the colour the user picked, and moves on without a new page.
    await api(running, "POST", "/api/settings", { appColorCycleSince: Date.now() });
    await eventually(() => expect(pages).toHaveLength(2));
    await eventually(() => expect(cards).toHaveLength(2));
    await eventually(() => {
      const primaries = (cards as { style: { primary: number } }[]).map((card) => card.style.primary);
      expect(primaries).toContain((own.primary + 1) % 256);
    });
    expect(pages).toHaveLength(2);
    const moved = cards.at(-1) as { style: { primary: number; secondary: number } };
    expect((moved.style.secondary - moved.style.primary + 256) % 256).toBe(128);
    // The settings keep the user's own colours.
    expect((await api(running, "GET", "/api/state")).json).toMatchObject({
      settings: { appHuePrimary: own.primary },
    });

    // Turned off: the clock starts again with the own colours, and nothing moves any more.
    await api(running, "POST", "/api/settings", { appColorCycleSince: null });
    await eventually(() => expect(pages).toHaveLength(3));
    await eventually(() => expect((cards.at(-1) as { style: unknown }).style).toEqual(own));
    const count = cards.length;
    await vi.advanceTimersByTimeAsync(1300);
    expect(cards).toHaveLength(count);
  });

  it("does not offer what starts or stops a source", async () => {
    const { value } = setup();
    running = await openServer(value);
    expect((await api(running, "POST", "/api/steam:start", ["76561198000000000"])).status).toBe(404);
    expect((await api(running, "POST", "/api/clock:stop", [])).status).toBe(404);
  });

  it("starts the shown source again after its secret changed", async () => {
    const { value, pages } = setup();
    running = await openServer(value);
    await eventually(() => expect(pages).toHaveLength(1));
    // The clock has no secret: another source's key does not touch it.
    await api(running, "POST", "/api/steam:saveSecret", [STEAM_KEY]);
    expect(pages).toHaveLength(1);
  });
});

describe("the API without sources", () => {
  it("still changes the display, and says the sources do not run", async () => {
    const { value, panel } = setup(new MemoryFs(), { browser: false });
    running = await openServer(value);
    await eventually(() => expect(running!.engine.state).toBe("connected"));
    expect((await api(running, "POST", "/api/steam:status", [])).json).toEqual({
      ok: false,
      error: "sourcesNotRunning",
    });
    await api(running, "POST", "/api/settings", { brightness: 40 });
    expect(panel.state().brightness).toBe(40);
    // The rotation has no sources to switch between: switching it on starts nothing.
    expect((await api(running, "POST", "/api/settings", { switcherEnabled: true })).json).toMatchObject({
      ok: true,
    });
    // Even a change of the source finds nothing to start, and says so.
    const stopped = vi.spyOn(ContentRuntime.prototype, "stopSwitcher");
    const restarted = vi.spyOn(ContentRuntime.prototype, "restartSwitcher");
    const change = await api(running, "POST", "/api/settings", { screenMode: "weather" });
    // The rotation is held before the picked source starts, not only when it is started again.
    expect(stopped.mock.invocationCallOrder[0]).toBeLessThan(restarted.mock.invocationCallOrder[0]!);
    stopped.mockRestore();
    restarted.mockRestore();
    expect(change.json).toMatchObject({
      ok: true,
      outcome: { shown: null, error: t("web.error.sourcesNotRunning") },
    });
    const state = await api(running, "GET", "/api/state");
    expect(state.status).toBe(200);
    expect(state.json).toMatchObject({
      mode: null,
      secrets: { steam: { hasKey: false, encryptionAvailable: false } },
    });
  });
});

describe("who may use the API", () => {
  it("refuses a foreign Host and a foreign Origin", async () => {
    const { value } = setup();
    running = await openServer(value);
    const port = running.port;
    const status = await new Promise<number>((resolve, reject) => {
      const outgoing = request(
        { host: "127.0.0.1", port, path: "/api/state", headers: { Host: "evil.example" } },
        (response) => {
          response.resume();
          resolve(response.statusCode ?? 0);
        },
      );
      outgoing.on("error", reject);
      outgoing.end();
    });
    expect(status).toBe(403);
    const foreign = await api(
      running,
      "POST",
      "/api/settings",
      { brightness: 1 },
      { Origin: "http://evil.example" },
    );
    expect(foreign.status).toBe(403);
    expect((await api(running, "GET", "/api/state")).json).toMatchObject({ settings: { brightness: 15 } });
  });

  it("accepts the public name of a reverse proxy", async () => {
    const { value } = setup(new MemoryFs(), {
      env: { PUBLIC_URL: "https://glimmer.example.org", ALLOWED_HOSTS: "glimmer.example.org" },
    });
    running = await openServer(value);
    const port = running.port;
    const status = await new Promise<number>((resolve, reject) => {
      const outgoing = request(
        { host: "127.0.0.1", port, path: "/healthz", headers: { Host: "glimmer.example.org" } },
        (response) => {
          response.resume();
          resolve(response.statusCode ?? 0);
        },
      );
      outgoing.on("error", reject);
      outgoing.end();
    });
    expect(status).toBe(200);
  });
});

describe("the reset of a real panel", () => {
  it("watches whether the panel left the bus after the reset and reports one that did not", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { value } = setup(undefined, { env: { RESET_ON_STARTUP: "true" } });
      // The tty stays on the bus: the panel ignored the reset.
      running = await openServer({
        ...value,
        sysfs: { readText: () => null, list: () => [], exists: () => true, realpath: () => null },
      });
      for (let i = 0; i < 100 && running.engine.state !== "notResponding"; i++) {
        await vi.advanceTimersByTimeAsync(250);
      }
      expect(running.engine.state).toBe("notResponding");
    } finally {
      vi.useRealTimers();
    }
  });
});

/**
 * The settings file of a start.
 * @param patch the settings that differ
 * @returns the files of the memory file system
 */
function withSettings(patch: Record<string, unknown>): MemoryFs {
  const fs = new MemoryFs();
  fs.files.set(path.join(DATA, "settings.json"), Buffer.from(JSON.stringify(patch)));
  return fs;
}

describe("what the server starts", () => {
  it("arms the Content Source Switcher at the start, and again when the page switches it on", async () => {
    const timers = vi.spyOn(globalThis, "setTimeout");
    try {
      const interval = 5 * 60_000;
      const { value } = setup(withSettings({ switcherEnabled: true, switcherIntervalMin: 5 }));
      running = await openServer(value);
      expect(timers.mock.calls.some(([, ms]) => ms === interval)).toBe(true);
      await running.stop();
      running = null;

      timers.mockClear();
      const off = setup();
      running = await openServer(off.value);
      expect(timers.mock.calls.some(([, ms]) => ms === 2 * 60_000)).toBe(false);
      await api(running, "POST", "/api/settings", { switcherEnabled: true, switcherIntervalMin: 2 });
      expect(timers.mock.calls.some(([, ms]) => ms === 2 * 60_000)).toBe(true);
    } finally {
      timers.mockRestore();
    }
  });

  it("moves the colours from the start when the colour cycle was on before", async () => {
    const since = 1_700_000_000_000;
    // The next step is at most a second away (a slow start only moves it), and the clock runs on from there.
    const begin = Date.now();
    const { value, cards } = setup(withSettings({ appColorCycleSince: since }));
    running = await openServer({ ...value, wallClock: () => since + 960 + (Date.now() - begin) });
    await eventually(() => expect(cards.length).toBeGreaterThanOrEqual(2));
  });

  it("lets the colour cycle run without sources and does not fail", async () => {
    const since = 1_700_000_000_000;
    const timers = vi.spyOn(globalThis, "setTimeout");
    try {
      const { value } = setup(new MemoryFs(), { browser: false });
      running = await openServer({ ...value, wallClock: () => since + 960 });
      await api(running, "POST", "/api/settings", { appColorCycleSince: since });
      // The server stamps the start with its own clock, so the first step is due in 1,001 ms; with no source to repaint, running it does nothing (and throws nothing).
      const step = timers.mock.calls.find(([, ms]) => ms === 1001)?.[0] as (() => void) | undefined;
      expect(step).toBeDefined();
      expect(() => step!()).not.toThrow();
    } finally {
      timers.mockRestore();
    }
  });
});

describe("events", () => {
  it("tells a listening page when the state changed", async () => {
    const { value } = setup();
    running = await openServer(value);
    const port = running.port;
    const received: string[] = [];
    const listening = new Promise<() => void>((resolve, reject) => {
      const outgoing = request(
        { host: "127.0.0.1", port, path: "/api/events", headers: { Cookie: session } },
        (response) => {
          response.on("data", (chunk: Buffer) => received.push(chunk.toString()));
          resolve(() => outgoing.destroy());
        },
      );
      outgoing.on("error", reject);
      outgoing.end();
    });
    const close = await listening;
    await api(running, "POST", "/api/settings", { clockMinimal: true });
    await eventually(() => expect(received.join("")).toContain("event: state"));
    close();
  });

  it("tells a listening page when the rotation put another source on the display", async () => {
    const timers = vi.spyOn(globalThis, "setTimeout");
    try {
      const { value } = setup(
        withSettings({ switcherEnabled: true, switcherIntervalMin: 5, switcherOrder: ["clock", "lhm"] }),
      );
      running = await openServer(value);
      await eventually(() => expect(running!.engine.state).toBe("connected"));
      await eventually(() => expect(running!.engine.busy).toBe(false));
      const received: string[] = [];
      const outgoing = request(
        { host: "127.0.0.1", port: running.port, path: "/api/events", headers: { Cookie: session } },
        (response) => {
          response.on("data", (chunk: Buffer) => received.push(chunk.toString()));
        },
      );
      outgoing.on("error", () => undefined);
      outgoing.end();
      await eventually(() => expect(received.join("")).toContain("retry"));
      // The interval is over.
      const step = timers.mock.calls.find(([, ms]) => ms === 5 * 60_000)?.[0] as (() => void) | undefined;
      expect(step).toBeDefined();
      step!();
      await eventually(() => expect(received.join("")).toContain("event: state"));
      expect((await api(running, "GET", "/api/state")).json.mode).toBe("lhm");
      outgoing.destroy();
    } finally {
      timers.mockRestore();
    }
  });

  it("tells a listening page when the display changed and when there is a new picture", async () => {
    const { value, pages } = setup();
    running = await openServer(value);
    const port = running.port;
    await eventually(() => expect(running!.engine.state).toBe("connected"));
    const received: string[] = [];
    const outgoing = request(
      { host: "127.0.0.1", port, path: "/api/events", headers: { Cookie: session } },
      (response) => {
        response.on("data", (chunk: Buffer) => received.push(chunk.toString()));
      },
    );
    outgoing.on("error", () => undefined);
    outgoing.end();
    await eventually(() => expect(received.join("")).toContain("retry"));
    // A turn of the display connects again (the display event) and the source draws at the new size (the frame event).
    await api(running, "POST", "/api/settings", { orientation: "landscape" });
    await eventually(() => expect(received.join("")).toContain("event: display"));
    await eventually(() => expect(pages.length).toBeGreaterThanOrEqual(2));
    (pages.at(-1) as { onRendered: () => void }).onRendered();
    await eventually(() => expect(received.join("")).toContain("event: frame"));
    outgoing.destroy();
  });
});

describe("the setup of the webpage", () => {
  it("enters into the webpage on the display, and loads it again where it was left", async () => {
    const { value, records } = setup();
    const inputs: unknown[] = [];
    const scrolls: [number, number][] = [];
    const load = vi.fn(async () => undefined);
    const picture = encodePng({ width: 1, height: 1, data: new Uint8Array([1, 2, 3, 255]) });
    running = await openServer({
      ...value,
      launchWebsite: async () => ({
        newPage: async () => ({
          goto: load,
          scrollTo: async (x, y) => void scrolls.push([x, y]),
          scrollPosition: async () => ({ x: 0, y: 250 }),
          input: async (input) => void inputs.push(input),
          screenshot: async () => picture,
          reachedBlockedAddress: () => false,
          close: async () => undefined,
        }),
        close: async () => undefined,
      }),
    });
    const server = running;
    const act = (body: object) => api(server, "POST", "/api/website-setup", body);
    expect((await act({ action: "open" })).json).toEqual({ ok: false, error: "websiteNotShown" });
    await eventually(async () =>
      expect((await api(server, "GET", "/api/state")).json).toMatchObject({ mode: "clock" }),
    );
    const websiteUrl = "https://example.com/login";
    await api(server, "POST", "/api/settings", { websiteUrl, screenMode: "website" });
    const holdRotation = vi.spyOn(ContentRuntime.prototype, "holdRotation");
    const { id } = (await act({ action: "open" })).json;
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect((await act({ action: "open" })).json).toEqual({ ok: false, error: "setupBusy" });
    expect((await act({ action: "look", id })).json.picture).toBe(Buffer.from(picture).toString("base64"));
    await act({ action: "input", id, number: 1, input: { type: "text", text: "pass phrase" } });
    expect(inputs).toEqual([{ type: "text", text: "pass phrase" }]);
    expect(load).toHaveBeenCalledTimes(1);
    // Another source is picked, but not on the display yet, when the setup ends.
    const applyChange = vi
      .spyOn(ContentController.prototype, "applyChange")
      .mockResolvedValueOnce({ shown: null });
    await api(server, "POST", "/api/settings", { screenMode: "clock" });
    applyChange.mockRestore();
    expect((await act({ action: "close", id })).json).toEqual({ ok: true });
    expect(holdRotation.mock.calls).toEqual([[true], [false]]);
    expect((await api(server, "POST", "/api/editor", { open: true })).json).toEqual({ ok: true });
    expect((await api(server, "POST", "/api/editor", { open: false })).json).toEqual({ ok: true });
    expect(holdRotation.mock.calls.slice(2)).toEqual([
      [true, "editor"],
      [false, "editor"],
    ]);
    holdRotation.mockRestore();
    const gone = await api(server, "POST", "/api/own-card", { action: "remove", id: "main" });
    expect(gone.json).toMatchObject({ ok: true });
    expect(load).toHaveBeenCalledTimes(2);
    expect(scrolls).toEqual([[0, 250]]);
    expect((await api(server, "GET", "/api/state")).json).toMatchObject({
      mode: "website",
      websiteRetrying: false,
      settings: { screenMode: "clock", websiteScroll: { x: 0, y: 250, url: websiteUrl } },
    });
    expect(JSON.stringify(records)).not.toContain("pass phrase");
  });

  it("loads the webpage again without a position when the page does not tell one", async () => {
    const { value } = setup();
    const load = vi.fn(async () => undefined);
    running = await openServer({
      ...value,
      launchWebsite: async () => ({
        newPage: async () => ({
          goto: load,
          scrollTo: async () => undefined,
          scrollPosition: () => Promise.reject(new Error("closed")),
          input: async () => undefined,
          screenshot: () => Promise.reject(new Error("closed")),
          reachedBlockedAddress: () => false,
          close: async () => undefined,
        }),
        close: async () => undefined,
      }),
    });
    const server = running;
    await eventually(async () =>
      expect((await api(server, "GET", "/api/state")).json).toMatchObject({ mode: "clock" }),
    );
    await api(server, "POST", "/api/settings", { websiteUrl: "https://example.com/", screenMode: "website" });
    const { id } = (await api(server, "POST", "/api/website-setup", { action: "open" })).json;
    await api(server, "POST", "/api/website-setup", { action: "close", id });
    expect(load).toHaveBeenCalledTimes(2);
    expect((await api(server, "GET", "/api/state")).json).toMatchObject({
      settings: { websiteScroll: null },
    });
  });
});
