/**
 * The built server with a simulated display and a real browser, for the tests of the configuration page (`npm run
 * test:integration`, in the image). Every test file starts its own.
 */

import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import * as path from "node:path";
import { chromium } from "playwright-core";
import type { Browser, BrowserContext, Locator, Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, beforeEach, expect } from "vitest";
import { DEFAULT_STARTUP_CONFIG, serializeStartupConfig } from "../../src/shared/app/startupConfig";
import { setLanguage, t } from "../../src/shared/i18n/translate";
import { connectionText } from "../../src/sources/customapi/connection";
import { newerCard, ownCard } from "../../src/sources/customapi/testData";
import type { StateReport } from "../src/http/stateReport";
import { isBlockedWebsiteHost } from "../src/sources/websiteAddress";
import { eventually } from "../src/testUtils";
import type { PageMode } from "../web/formModes";
import { endCoverage, startCoverage } from "./pageCoverage";

export const PASSWORD = "integration-test-password";
export const PIN = "904512";

/** What runs while the tests of a file do; filled by {@link useServer}. */
interface Site {
  /** The address of the page. */
  origin: string;
  /** Everything the server logged. */
  output: string;
  dataDir: string;
  browser: Browser;
  /** The cookie of the login that is made with the PIN, as the tests send it without a page. */
  cookie: { name: string; value: string };
}

export const site = { origin: "", output: "", dataDir: "" } as Site;

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => {
    probe.listen(0, "127.0.0.1", resolve);
  });
  const { port } = probe.address() as AddressInfo;
  await new Promise((resolve) => {
    probe.close(resolve);
  });
  return port;
}

/**
 * Ask the server as somebody who is logged in.
 * @param route the route
 * @param init the request
 * @returns the answer
 */
export function ask(route: string, init: RequestInit = {}): Promise<Response> {
  const headers = { "content-type": "application/json", cookie: `${site.cookie.name}=${site.cookie.value}` };
  return fetch(`${site.origin}${route}`, { ...init, headers });
}

export function settingsFile(): Promise<string> {
  return readFile(path.join(site.dataDir, "settings.json"), "utf8");
}

export async function stateOf(): Promise<StateReport> {
  return (await (await ask("/api/state")).json()) as StateReport;
}

/**
 * @param page the page with the login window
 * @param label the accessible name of the field
 * @returns a field for digits
 */
export function digits(page: Page, label: string): Locator {
  return page.getByLabel(label, { exact: true });
}

/**
 * Enter the PIN in the login window.
 * @param page the page that shows it
 * @param pin the PIN
 */
export async function enterPin(page: Page, pin: string): Promise<void> {
  await digits(page, t("web.login.pinLabel", { digits: PIN.length })).pressSequentially(pin);
}

/**
 * Set the PIN up in the browser, as after the first start: the code of the log, then the PIN twice.
 * @returns the cookie of the login
 */
async function setUpPin(): Promise<{ name: string; value: string }> {
  const context = await site.browser.newContext({ locale: "en-US" });
  const page = await context.newPage();
  await page.goto(site.origin);
  const codeField = digits(page, t("web.login.codeLabel", { digits: 6 }));
  await codeField.waitFor();
  const code = await eventually(() => {
    const [, found] = /configuration page is (\d{6}) /.exec(site.output) ?? [];
    expect(found, site.output).toBeDefined();
    return found!;
  });
  await codeField.pressSequentially(code);
  const name = t("web.login.digits", { digits: PIN.length });
  await digits(page, `${t("web.login.newPin")}, ${name}`).pressSequentially(PIN);
  await digits(page, `${t("web.login.repeatPin")}, ${name}`).pressSequentially(PIN);
  await page.getByRole("button", { name: t("web.login.savePin") }).click();
  await page.locator("#source-form form").waitFor();
  const [made] = await context.cookies(site.origin);
  await context.close();
  return made!;
}

/**
 * Make a context of the browser that is logged in.
 * @param locale the language of the browser
 * @returns the context
 */
export async function loggedIn(locale = "en-US"): Promise<BrowserContext> {
  const context = await site.browser.newContext({ locale });
  await context.addCookies([{ name: site.cookie.name, value: site.cookie.value, url: site.origin }]);
  return context;
}

/**
 * Open the page and collect everything that goes wrong in it.
 * @param locale the language of the browser
 * @returns the loaded page and its problems
 */
export async function openPage(locale = "en-US"): Promise<{ page: Page; problems: string[] }> {
  const page = await (await loggedIn(locale)).newPage();
  page.setDefaultTimeout(8000);
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") problems.push(message.text());
  });
  page.on("request", (request) => {
    if (!request.url().startsWith(site.origin) && !request.url().startsWith("data:"))
      problems.push(`request to ${request.url()}`);
  });
  await startCoverage(page);
  await page.goto(site.origin);
  await page.locator("#source-form form").waitFor();
  return { page, problems };
}

/**
 * Choose a source in the dropdown; its form appears.
 * @param page the page
 * @param mode the source
 */
export async function choose(page: Page, mode: PageMode): Promise<void> {
  await page.locator("#screen-mode").selectOption(mode);
}

/**
 * Press the button of the form.
 * @param page the page
 */
export async function submit(page: Page): Promise<void> {
  await page.locator("#source-form button[type=submit]").click();
}

/**
 * Save settings without the page.
 * @param patch the settings
 */
export async function saveSettings(patch: Record<string, unknown>): Promise<void> {
  const answer = await ask("/api/settings", { method: "POST", body: JSON.stringify(patch) });
  expect(answer.status).toBe(200);
}

/**
 * Call a channel without the page.
 * @param channel the channel
 * @param args its arguments
 */
export async function callChannel(channel: string, args: readonly unknown[]): Promise<void> {
  const answer = await ask(`/api/${channel}`, { method: "POST", body: JSON.stringify(args) });
  expect(answer.status).toBe(200);
}

/**
 * The website mode and the Custom API refuse loopback and link-local addresses.
 * @returns an address of this machine that they do not refuse
 */
export function networkAddress(): string {
  const address = Object.values(networkInterfaces())
    .flatMap((entries) => entries ?? [])
    .find((entry) => entry.family === "IPv4" && !isBlockedWebsiteHost(entry.address))?.address;
  if (address === undefined) throw new Error("This machine has no address in a network.");
  return address;
}

/**
 * An API that wants a token in a header.
 * @param more what its answer has besides the usual
 * @returns its address and how to end it
 */
export async function fakeApi(more = {}): Promise<{ url: string; close: () => void }> {
  const http = createHttpServer((request, response) => {
    const key = new URL(request.url ?? "/", "http://localhost").searchParams.get("key");
    const known = request.headers["x-api-key"] === PASSWORD || key === PASSWORD;
    response.writeHead(known ? 200 : 401, { "content-type": "application/json" });
    response.end(
      known
        ? JSON.stringify({
            battery: { level: 76 },
            rooms: [{ name: "Cellar", humidity: 71 }],
            step: "Phase Rinse, 12 min",
            ...more,
          })
        : "{}",
    );
  });
  const address = networkAddress();
  await new Promise<void>((resolve) => {
    http.listen(0, address, resolve);
  });
  return {
    url: `http://${address}:${(http.address() as AddressInfo).port}/private-path`,
    close: () => void http.close(),
  };
}

/**
 * Add an own card with one value without the page.
 * @param id its id
 * @param title its name
 * @param address the address of its API
 */
export async function addOwnCard(id: string, title: string, address: string): Promise<void> {
  const { setup } = ownCard(id, title);
  const login = { type: "header", name: "X-API-Key", value: PASSWORD } as const;
  const change = { action: "save", id, isNew: true, setup, connection: connectionText({ address, login }) };
  const answer = await ask("/api/own-card", { method: "POST", body: JSON.stringify(change) });
  expect(answer.status).toBe(200);
}

export async function removeOwnCards(): Promise<void> {
  for (const { id } of (await stateOf()).settings.customapiCards) {
    const body = JSON.stringify({ action: "remove", id });
    expect((await ask("/api/own-card", { method: "POST", body })).status).toBe(200);
  }
  await saveSettings({ screenMode: "clock", switcherOrder: [] });
}

/** Start the server and the browser before the tests of the file, and end them after. Every test starts with the clock. */
export function useServer(): void {
  let server: ChildProcess;
  beforeAll(async () => {
    setLanguage("en");
    site.dataDir = await mkdtemp(path.join(tmpdir(), "glimmer-page-"));
    // No test asks GitHub.
    await writeFile(
      path.join(site.dataDir, "startup.json"),
      serializeStartupConfig({ ...DEFAULT_STARTUP_CONFIG, updateCheck: false }),
    );
    await writeFile(
      path.join(site.dataDir, "settings.json"),
      JSON.stringify({ customapiCards: [newerCard("0000000e", "Garden")] }),
    );
    const port = await freePort();
    site.origin = `http://127.0.0.1:${port}`;
    server = spawn(process.execPath, ["dist/server.mjs"], {
      env: {
        ...process.env,
        DATA_DIR: site.dataDir,
        PORT: String(port),
        DISPLAY_PATH: "simulated:3.5",
        TZ: "Europe/Berlin",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    server.stdout?.on("data", (chunk) => (site.output += String(chunk)));
    server.stderr?.on("data", (chunk) => (site.output += String(chunk)));
    await eventually(() =>
      expect(site.output).toMatch(/Display: connected[^]*Clock started|Clock started[^]*Display: connected/),
    );
    site.browser = await chromium.launch({ chromiumSandbox: true });
    site.cookie = await setUpPin();
    await eventually(async () => {
      const state = await stateOf();
      expect(state.display.state, site.output).toBe("connected");
      expect(state.mode, site.output).toBe("clock");
    });
  });

  afterAll(async () => {
    await site.browser?.close();
    const ended = new Promise((resolve) => server?.once("exit", resolve));
    server?.kill("SIGTERM");
    await ended;
    await rm(site.dataDir, { recursive: true, force: true });
  });

  afterEach(async () => {
    await endCoverage();
    // Every open page holds one of the few places of the event stream.
    await Promise.all(site.browser.contexts().map((context) => context.close()));
  });

  beforeEach(async () => {
    await saveSettings({
      screenMode: "clock",
      clockMinimal: false,
      orientation: "portrait",
      switcherEnabled: false,
    });
    await callChannel("pihole:clearSecret", []);
  });
}
