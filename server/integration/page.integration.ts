/**
 * The configuration page in a real browser against the built server with a simulated display (`npm run
 * test:integration`, in the image). The unit tests cover what the page decides; this covers that it is on the screen
 * and connected.
 */

import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import * as path from "node:path";
import { chromium } from "playwright-core";
import type { Browser, BrowserContext, Locator, Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { LANGUAGES } from "../../src/shared/i18n/languages";
import type { MessageKey } from "../../src/shared/i18n/messages";
import { DEFAULT_STARTUP_CONFIG, serializeStartupConfig } from "../../src/shared/app/startupConfig";
import { setLanguage, t } from "../../src/shared/i18n/translate";
import { connectionText } from "../../src/sources/customapi/connection";
import { newerCard, ownCard } from "../../src/sources/customapi/testData";
import type { StateReport } from "../src/http/stateReport";
import { isBlockedWebsiteHost } from "../src/sources/websiteAddress";
import { eventually } from "../src/testUtils";
import { SOURCE_GROUPS } from "../web/formModes";
import type { PageMode } from "../web/formModes";

const PASSWORD = "integration-test-password";
const PIN = "904512";
let server: ChildProcess;
let output = "";
let dataDir: string;
let origin: string;
let browser: Browser;
/** The cookie of the login that is made with the PIN (`setUpPin`), as the tests send it without a page. */
let cookie: { name: string; value: string };

/** @returns a port that is free now */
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
function ask(route: string, init: RequestInit = {}): Promise<Response> {
  const headers = { "content-type": "application/json", cookie: `${cookie.name}=${cookie.value}` };
  return fetch(`${origin}${route}`, { ...init, headers });
}

/** @returns the text of the settings file */
function settingsFile(): Promise<string> {
  return readFile(path.join(dataDir, "settings.json"), "utf8");
}

/** @returns the state the server reports */
async function stateOf(): Promise<StateReport> {
  return (await (await ask("/api/state")).json()) as StateReport;
}

/**
 * @param page the page with the login window
 * @param label the accessible name of the field
 * @returns a field for digits
 */
function digits(page: Page, label: string): Locator {
  return page.getByLabel(label, { exact: true });
}

/**
 * Enter the PIN in the login window.
 * @param page the page that shows it
 * @param pin the PIN
 */
async function enterPin(page: Page, pin: string): Promise<void> {
  await digits(page, t("web.login.pinLabel", { digits: PIN.length })).pressSequentially(pin);
}

/**
 * Set the PIN up in the browser, as after the first start: the code of the log, then the PIN twice.
 * @returns the cookie of the login
 */
async function setUpPin(): Promise<{ name: string; value: string }> {
  const context = await browser.newContext({ locale: "en-US" });
  const page = await context.newPage();
  await page.goto(origin);
  const codeField = digits(page, t("web.login.codeLabel", { digits: 6 }));
  await codeField.waitFor();
  const code = await eventually(() => {
    const [, found] = /configuration page is (\d{6}) /.exec(output) ?? [];
    expect(found, output).toBeDefined();
    return found!;
  });
  await codeField.pressSequentially(code);
  const name = t("web.login.digits", { digits: PIN.length });
  await digits(page, `${t("web.login.newPin")}, ${name}`).pressSequentially(PIN);
  await digits(page, `${t("web.login.repeatPin")}, ${name}`).pressSequentially(PIN);
  await page.getByRole("button", { name: t("web.login.savePin") }).click();
  await page.locator("#source-form form").waitFor();
  const [made] = await context.cookies(origin);
  await context.close();
  return made!;
}

/**
 * Make a context of the browser that is logged in.
 * @param locale the language of the browser
 * @returns the context
 */
async function loggedIn(locale = "en-US"): Promise<BrowserContext> {
  const context = await browser.newContext({ locale });
  await context.addCookies([{ name: cookie.name, value: cookie.value, url: origin }]);
  return context;
}

/**
 * Open the page and collect everything that goes wrong in it.
 * @param locale the language of the browser
 * @returns the loaded page and its problems
 */
async function openPage(locale = "en-US"): Promise<{ page: Page; problems: string[] }> {
  const page = await (await loggedIn(locale)).newPage();
  page.setDefaultTimeout(8000);
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") problems.push(message.text());
  });
  page.on("request", (request) => {
    if (!request.url().startsWith(origin) && !request.url().startsWith("data:"))
      problems.push(`request to ${request.url()}`);
  });
  await page.goto(origin);
  await page.locator("#source-form form").waitFor();
  return { page, problems };
}

/**
 * Choose a source in the dropdown; its form appears.
 * @param page the page
 * @param mode the source
 */
async function choose(page: Page, mode: PageMode): Promise<void> {
  await page.locator("#screen-mode").selectOption(mode);
}

/**
 * Press the button of the form.
 * @param page the page
 */
async function submit(page: Page): Promise<void> {
  await page.locator("#source-form button[type=submit]").click();
}

/**
 * @param page the page with the form of the clock
 * @returns the checkbox for the clock without details
 */
function minimal(page: Page): Locator {
  return page.getByLabel(t("clock.minimal"));
}

/**
 * Save settings without the page.
 * @param patch the settings
 */
async function saveSettings(patch: Record<string, unknown>): Promise<void> {
  const answer = await ask("/api/settings", { method: "POST", body: JSON.stringify(patch) });
  expect(answer.status).toBe(200);
}

/**
 * Call a channel without the page.
 * @param channel the channel
 * @param args its arguments
 */
async function callChannel(channel: string, args: readonly unknown[]): Promise<void> {
  const answer = await ask(`/api/${channel}`, { method: "POST", body: JSON.stringify(args) });
  expect(answer.status).toBe(200);
}

/**
 * A server on this machine that refuses every login and keeps what it was sent.
 * @returns its address, the bodies it got and how to end it
 */
async function fakePihole(): Promise<{ url: string; bodies: string[]; close: () => void }> {
  const bodies: string[] = [];
  const http = createHttpServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += String(chunk)));
    request.on("end", () => {
      bodies.push(body);
      response.writeHead(401, { "content-type": "application/json" }).end("{}");
    });
  });
  await new Promise<void>((resolve) => {
    http.listen(0, "127.0.0.1", resolve);
  });
  return {
    url: `http://127.0.0.1:${(http.address() as AddressInfo).port}`,
    bodies,
    close: () => void http.close(),
  };
}

/**
 * The website mode and the Custom API refuse loopback and link-local addresses.
 * @returns an address of this machine that they do not refuse
 */
function networkAddress(): string {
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
async function fakeApi(more = {}): Promise<{ url: string; close: () => void }> {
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
async function addOwnCard(id: string, title: string, address: string): Promise<void> {
  const { setup } = ownCard(id, title);
  const login = { type: "header", name: "X-API-Key", value: PASSWORD } as const;
  const change = { action: "save", id, isNew: true, setup, connection: connectionText({ address, login }) };
  const answer = await ask("/api/own-card", { method: "POST", body: JSON.stringify(change) });
  expect(answer.status).toBe(200);
}

/** Delete every own card without the page. */
async function removeOwnCards(): Promise<void> {
  for (const { id } of (await stateOf()).settings.customapiCards) {
    const body = JSON.stringify({ action: "remove", id });
    expect((await ask("/api/own-card", { method: "POST", body })).status).toBe(200);
  }
  await saveSettings({ screenMode: "clock", switcherOrder: [] });
}

/**
 * A webpage with a login.
 * @returns its address, the names that logged in and how to end it
 */
async function loginPage(): Promise<{ url: string; users: string[]; close: () => void }> {
  const address = networkAddress();
  const users: string[] = [];
  // Cookies do not tell ports apart: the login of one test must not count in the next one.
  const login = `login-${randomUUID()}=yes`;
  const http = createHttpServer((request, response) => {
    const user = new URL(request.url ?? "/", "http://localhost").searchParams.get("user");
    if (user !== null) {
      users.push(user);
      response.writeHead(302, { "set-cookie": `${login}; Max-Age=600`, location: "/" }).end();
      return;
    }
    const known = request.headers.cookie?.includes(login) === true;
    const form =
      '<form><input name="user" style="position:absolute;left:0;top:0;width:200px;height:40px"></form>';
    response.writeHead(200, { "content-type": "text/html" });
    response.end(
      `<body style="margin:0;height:3000px;background:${known ? "#00ff00" : "#ff0000"}">${known ? "" : form}</body>`,
    );
  });
  await new Promise<void>((resolve) => {
    http.listen(0, address, resolve);
  });
  return {
    url: `http://${address}:${(http.address() as AddressInfo).port}/`,
    users,
    close: () => void http.close(),
  };
}

/**
 * Put a webpage on the display and open its setup.
 * @param page the page
 * @param url the address of the webpage
 */
async function openSetup(page: Page, url: string): Promise<void> {
  await choose(page, "website");
  await page.getByLabel(t("website.url"), { exact: true }).fill(url);
  await page.getByRole("button", { name: t("website.setup") }).click();
  const picture = page.locator("#website-setup-picture");
  await eventually(async () => expect((await picture.getAttribute("src")) ?? "").toMatch(/^data:/));
}

/**
 * End the setup and wait until the server lets the next one begin.
 * @param page the page with the open setup
 */
async function closeSetup(page: Page): Promise<void> {
  const closed = page.waitForResponse(
    (response) => response.request().postData()?.includes('"action":"close"') === true,
  );
  await page.locator("#website-setup-close").click();
  await closed;
}

/**
 * @param page the page with the open setup
 * @returns red, green and blue of the last pixel of the picture
 */
async function cornerColour(page: Page): Promise<unknown> {
  return page.evaluate(`(() => {
    const image = document.getElementById("website-setup-picture");
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    return [...context.getImageData(canvas.width - 1, canvas.height - 1, 1, 1).data.slice(0, 3)];
  })()`);
}

/**
 * The answer of the server with a list of Discord.
 * @param items the servers or channels
 * @returns the answer for `route.fulfill`
 */
function discordList(items: { id: string; name: string }[]): { json: unknown } {
  return { json: { ok: true, result: { ok: true, items } } };
}

/**
 * @param page the page
 * @returns the line below the form that says how the last save went
 */
function formMessage(page: Page): Locator {
  return page.locator("#source-form form > [role=status]");
}

/**
 * Let the page work through an answer that has arrived.
 * @param page the page
 */
async function handled(page: Page): Promise<void> {
  await page.evaluate("new Promise((resolve) => setTimeout(resolve, 0))");
}

beforeAll(async () => {
  setLanguage("en");
  dataDir = await mkdtemp(path.join(tmpdir(), "glimmer-page-"));
  // No test asks GitHub.
  await writeFile(
    path.join(dataDir, "startup.json"),
    serializeStartupConfig({ ...DEFAULT_STARTUP_CONFIG, updateCheck: false }),
  );
  await writeFile(
    path.join(dataDir, "settings.json"),
    JSON.stringify({ customapiCards: [newerCard("0000000e", "Garden")] }),
  );
  const port = await freePort();
  origin = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ["dist/server.mjs"], {
    env: {
      ...process.env,
      DATA_DIR: dataDir,
      PORT: String(port),
      DISPLAY_PATH: "simulated:3.5",
      TZ: "Europe/Berlin",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout?.on("data", (chunk) => (output += String(chunk)));
  server.stderr?.on("data", (chunk) => (output += String(chunk)));
  await eventually(() =>
    expect(output).toMatch(/Display: connected[^]*Clock started|Clock started[^]*Display: connected/),
  );
  browser = await chromium.launch({ chromiumSandbox: true });
  cookie = await setUpPin();
  await eventually(async () => {
    const state = await stateOf();
    expect(state.display.state, output).toBe("connected");
    expect(state.mode, output).toBe("clock");
  });
});

afterAll(async () => {
  await browser?.close();
  const ended = new Promise((resolve) => server?.once("exit", resolve));
  server?.kill("SIGTERM");
  await ended;
  await rm(dataDir, { recursive: true, force: true });
});

afterEach(async () => {
  // Every open page holds one of the few places of the event stream.
  await Promise.all(browser.contexts().map((context) => context.close()));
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

it("keeps an own content source that a newer version saved, until it is deleted", async () => {
  const { page, problems } = await openPage();
  const kept = page.locator(".kept-card");
  await kept.waitFor();
  expect(await kept.textContent()).toContain("Garden");
  const erase = kept.getByRole("button", { name: t("customapi.remove") });
  await erase.click();
  await kept.getByRole("button", { name: t("customapi.keep") }).click();
  await saveSettings({ clockMinimal: true });
  // As it was saved, with what this version does not know.
  expect(await settingsFile()).toContain('"visual": "bars"');
  await erase.click();
  // The question has a button of the same name.
  await erase.click();
  await eventually(async () => expect(await kept.count()).toBe(0));
  expect(await settingsFile()).not.toContain("Garden");
  expect(problems).toEqual([]);
});

describe("the editor of the Custom API", () => {
  it("moves a key out of the address into the hidden field and asks with it", async () => {
    const api = await fakeApi();
    try {
      const { page, problems } = await openPage();
      const dialog = page.locator(".capi-dialog");
      await page.locator("#own-card-new").click();
      const address = dialog.locator(".capi-address input");
      const move = dialog.getByRole("button", { name: t("customapi.moveToken") });
      await address.fill(api.url);
      expect(await move.isVisible()).toBe(false);
      await address.fill(`${api.url}?key=${PASSWORD}`);
      await move.click();
      expect(await move.isVisible()).toBe(false);
      expect(await address.inputValue()).toBe(`${api.url}?key={token}`);
      expect(await dialog.locator(".capi-source select").first().inputValue()).toBe("address");
      const token = dialog.locator('.capi-source .field:not([hidden]) input[type="password"]');
      expect(await token.count()).toBe(1);
      expect(await token.inputValue()).toBe(PASSWORD);
      expect(await dialog.getByText(t("customapi.loginOpen")).isVisible()).toBe(true);
      await dialog.locator(".capi-source button[type=submit]").click();
      await dialog.locator('.capi-row [data-focus^="add"]').first().click();
      // Without the place for the token nothing is asked; it is said at the address.
      await address.fill(api.url);
      await dialog.locator(".capi-source button[type=submit]").click();
      const state = dialog.locator(".capi-state.form-status-error");
      await eventually(async () => expect(await state.textContent()).toBe(t("customapi.tokenPlaceMissing")));
      await address.fill(`${api.url}?key={token}`);
      await dialog.getByLabel(t("customapi.name"), { exact: true }).fill("Keyed");
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () => {
        const now = await stateOf();
        expect(now.settings.customapiCards.map(({ setup }) => setup.title)).toEqual(["Keyed"]);
        expect(JSON.stringify(now)).not.toMatch(/private-path|integration-test-password/);
      });
      expect(problems).toEqual([]);
    } finally {
      await removeOwnCards();
      api.close();
    }
  });

  it("turns the texts of a list into coloured dots, also behind an expression", async () => {
    const titles = ["[NEW] [HIGH] a", "[NEW] [CRITICAL] b", "[NEW] [HIGH] c", "[NEW] [LOW] d"];
    const api = await fakeApi({ reports: titles.map((title, index) => ({ name: `R${index}`, title })) });
    try {
      const { page, problems } = await openPage();
      const dialog = page.locator(".capi-dialog");
      await page.locator("#own-card-new").click();
      await dialog.getByLabel(t("customapi.name"), { exact: true }).fill("Reports");
      await dialog.locator(".capi-address input").fill(`${api.url}?key=${PASSWORD}`);
      await dialog.locator(".capi-source button[type=submit]").click();
      await dialog.locator(".capi-row", { hasText: "reports" }).locator('[data-focus^="add"]').click();
      const list = dialog.locator(".capi-field.is-list");
      if ((await list.locator(".capi-part").count()) === 0)
        await list.locator('[data-focus$="more"]').first().click();
      // The same list once more is said and can be taken back: the copy looks like the list itself.
      await list.locator('[data-focus$="duplicate"]').click();
      expect(await list.count()).toBe(2);
      const message = dialog.locator(".capi-footer .form-status");
      expect(await message.textContent()).toBe(t("customapi.duplicated"));
      await dialog.getByRole("button", { name: t("customapi.undo"), exact: true }).click();
      expect(await list.count()).toBe(1);
      const column = list.locator(".capi-field").first();
      await column.locator('[data-focus$=" look"]').selectOption("colors");
      if ((await column.locator(".capi-colors").count()) === 0)
        await column.locator('[data-focus$="more"]').click();
      const texts = column.locator('[data-focus$="customapi.colorText"]');
      await column.locator('[data-focus$="customapi.pattern"]').fill("\\] \\[(\\w+)");
      // What was filled in are the whole titles; they are of no use any more.
      while ((await texts.count()) > 0) await column.locator('[data-focus$="0 remove"]').click();
      expect(await dialog.locator(".capi-hint.is-error").count()).toBeGreaterThan(0);
      for (let index = 0; index < 3; index += 1) await column.locator('[data-focus$="addColor"]').click();
      const found = await Promise.all([0, 1, 2].map((index) => texts.nth(index).inputValue()));
      expect(found).toEqual(["HIGH", "CRITICAL", "LOW"]);
      const pick = (at: number, color: string) =>
        column.locator('[data-focus$="customapi.color"]').nth(at).selectOption(color);
      await pick(0, "orange");
      await pick(1, "red");
      await pick(2, "green");
      expect(await column.locator(".capi-now .capi-dot").getAttribute("data-tone")).toBe("orange");
      expect(await dialog.locator(".capi-hint.is-error").count()).toBe(0);
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () => {
        const [saved] = (await stateOf()).settings.customapiCards;
        expect(JSON.stringify(saved?.setup)).toContain('{"text":"CRITICAL","color":"red"}');
      });
      expect(problems).toEqual([]);
    } finally {
      await removeOwnCards();
      api.close();
    }
  });

  it("saves a source as a file without anything private, and loads it into a new one", async () => {
    const api = await fakeApi();
    try {
      const { page, problems } = await openPage();
      const dialog = page.locator(".capi-dialog");
      const named = (key: MessageKey) => dialog.getByRole("button", { name: t(key), exact: true });
      const card = dialog.locator(".capi-file");
      const message = dialog.locator(".capi-footer .form-status");
      await page.locator("#own-card-new").click();
      const address = dialog.locator(".capi-address input");
      // Without a sample there is nothing to copy.
      expect(await named("customapi.aiOpen").isDisabled()).toBe(true);
      await address.fill(`${api.url}?key={token}`);
      await dialog.locator(".capi-source select").first().selectOption("address");
      await dialog.locator('.capi-source .field:not([hidden]) input[type="password"]').fill(PASSWORD);
      await dialog.locator(".capi-source button[type=submit]").click();
      await dialog.locator('.capi-row [data-focus^="add"]').first().click();
      // The text for an AI has the values of the sample, but not where they are from.
      await named("customapi.aiOpen").click();
      const text = await card.locator("textarea").inputValue();
      expect(text).toContain("Cellar");
      expect(text).not.toMatch(/private-path|integration-test-password|\d+\.\d+\.\d+\.\d+/);
      // A page without https has no clipboard.
      await page.evaluate('Object.defineProperty(navigator, "clipboard", { value: undefined })');
      await named("customapi.aiCopy").click();
      await eventually(async () => expect(await card.textContent()).toContain(t("customapi.aiCopied")));

      await named("customapi.fileSave").click();
      await card.locator("textarea").fill("First\nsecond <b>line</b>");
      await card.locator('input[type="text"]').fill(`${api.url}?city=London&key=${PASSWORD}`);
      // The host is one of a home network and the key is the token of the login; the city can be shown.
      const city = card.locator(".capi-parts label", { hasText: "city=London" }).locator("input");
      expect(await city.isChecked()).toBe(true);
      expect(await card.locator(".capi-result").textContent()).toContain("?city={city}&key={token}");
      // Without a name it is not saved.
      await named("customapi.fileSaveNow").click();
      await eventually(async () => expect(await message.textContent()).toBe(t("customapi.nameMissing")));
      await dialog.getByLabel(t("customapi.name"), { exact: true }).fill("Café");
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        named("customapi.fileSaveNow").click(),
      ]);
      expect(download.suggestedFilename()).toMatch(/^Cafe_Glimmer-[\w-]+\.json$/);
      const written = await readFile(await download.path(), "utf8");
      expect(written).not.toMatch(/integration-test-password|London|Cellar|\d+\.\d+\.\d+\.\d+/);
      const file = JSON.parse(written) as { setup: { cards: object[] } };
      expect(file).toMatchObject({ placeholders: ["host", "city"], login: { type: "token" } });

      // Loaded into another source: something of it is not known, and the address still has gaps.
      await page.keyboard.press("Escape");
      await named("customapi.discard").click();
      await dialog.waitFor({ state: "detached" });
      await page.locator("#own-card-new").click();
      file.setup.cards.push({ type: "map", title: "Later" });
      const upload = (content: string): Promise<void> =>
        dialog.locator('input[type="file"]').setInputFiles({
          name: "source.json",
          mimeType: "application/json",
          buffer: Buffer.from(content),
        });
      await upload("{");
      await eventually(async () =>
        expect(await message.textContent()).toBe(t("customapi.fileProblem.noJson")),
      );
      await upload(JSON.stringify(file));
      expect(await card.locator(".capi-note").textContent()).toBe("First\nsecond <b>line</b>");
      expect(await card.locator("li").allTextContents()).toEqual([expect.stringContaining("Later")]);
      const name = dialog.getByLabel(t("customapi.name"), { exact: true });
      expect(await name.inputValue()).toBe("Café");
      expect(await dialog.locator(".capi-field").count()).toBe(1);
      await dialog.locator(".capi-source button[type=submit]").click();
      const state = dialog.locator(".capi-state.form-status-error");
      await eventually(async () => expect(await state.textContent()).toContain("{host}, {city}"));
      await named("customapi.undo").click();
      expect([await name.inputValue(), await address.inputValue()]).toEqual(["", ""]);
      expect(await dialog.locator(".capi-field").count()).toBe(0);

      // An address the user typed stays, also when the file is undone.
      await address.fill("https://mine.example/");
      await upload(JSON.stringify(file));
      await eventually(async () => expect(await name.inputValue()).toBe("Café"));
      await named("customapi.undo").click();
      expect([await name.inputValue(), await address.inputValue()]).toEqual(["", "https://mine.example/"]);
      await address.fill("");

      // Filled in, it says where the token goes until the address has answered.
      await upload(JSON.stringify(file));
      await eventually(async () => expect(await address.inputValue()).toContain("{host}"));
      await address.fill(`${api.url}?city=London&key={token}`);
      const hint = dialog.locator(".capi-origin");
      expect(await hint.textContent()).toContain(new URL(api.url).host);
      await dialog.locator('.capi-source .field:not([hidden]) input[type="password"]').fill(PASSWORD);
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () => {
        const [saved] = (await stateOf()).settings.customapiCards;
        expect(saved?.setup).toMatchObject({ title: "Café", note: "First\nsecond <b>line</b>" });
      });
      await eventually(async () => expect(await hint.isVisible()).toBe(false));
      expect(problems).toEqual([]);
    } finally {
      await removeOwnCards();
      api.close();
    }
  });

  it("loads a sample, puts values on cards, saves them and never shows the address or the token again", async () => {
    const api = await fakeApi();
    try {
      const { page, problems } = await openPage();
      const open = page.locator("#own-card-new");
      const dialog = page.locator(".capi-dialog");
      const load = dialog.locator(".capi-source button[type=submit]");
      const message = dialog.locator(".capi-footer .form-status");
      await open.click();
      const name = dialog.getByLabel(t("customapi.name"), { exact: true });
      await dialog.locator(".capi-address input").fill(api.url);
      await load.click();
      // Refused: said right below the address.
      await dialog.locator(".capi-state.form-status-error").waitFor();
      await dialog.locator(".capi-source select").first().selectOption("header");
      const login = dialog.locator(".capi-source .field:not([hidden]) input");
      await login.nth(2).fill("X-API-Key");
      await login.nth(3).fill(PASSWORD);
      await load.click();
      // A value, and the list on a second card; its options are open at once.
      await dialog.locator('.capi-row [data-focus^="add"]').first().click();
      await dialog.locator(".capi-tab-new").click();
      await dialog.locator(".capi-row", { hasText: "rooms" }).locator('[data-focus^="add"]').click();
      expect(await dialog.locator(".capi-part").count()).toBe(2);
      expect(await dialog.locator(".capi-part .capi-field").count()).toBe(1);
      // Without a name it is not saved: the menus show it.
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () => expect(await message.textContent()).toBe(t("customapi.nameMissing")));
      expect((await stateOf()).settings.customapiCards).toEqual([]);
      await name.fill("House");
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () => {
        const state = await stateOf();
        const [card] = state.settings.customapiCards;
        expect(state.mode).toBe(`customapi:${card?.id}`);
        expect(card?.setup.title).toBe("House");
        expect(card?.setup.cards).toMatchObject([
          { type: "values", fields: [{ label: "Level", path: [{ key: "battery" }, { key: "level" }] }] },
          {
            fields: [
              {
                label: "Rooms",
                display: { kind: "entries", show: "table", columns: [{ path: [{ key: "humidity" }] }] },
              },
            ],
          },
        ]);
        expect(JSON.stringify(state)).not.toMatch(/private-path|integration-test-password/);
      });
      await eventually(async () => expect(await message.textContent()).toBe(t("customapi.savedAndShown")));
      // Options that contradict each other are not saved, whichever card is open: the wrong one is shown.
      await dialog.locator('[data-focus="tab 0"]').click();
      await dialog.locator('.capi-field [data-focus$=" look"]').selectOption("bar");
      await dialog.locator('.capi-field [data-focus$=" more"]').click();
      const empty = dialog.locator('[data-focus$=" customapi.barEmpty"]');
      await empty.fill("100");
      await dialog.locator('[data-focus$=" customapi.barFull"]').fill("50");
      const wrong = dialog.locator('.capi-field [aria-invalid="true"]');
      expect(await wrong.count()).toBe(2);
      await dialog.locator('[data-focus="tab 1"]').click();
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () =>
        expect(await message.textContent()).toBe(t("customapi.barRange", { from: 100, to: 50 })),
      );
      expect(await dialog.locator('[data-focus="tab 0"]').getAttribute("aria-pressed")).toBe("true");
      expect((await stateOf()).settings.customapiCards[0]?.setup.cards).toMatchObject([
        { fields: [{ display: { show: "figure" } }] },
        { fields: [{ display: { kind: "entries" } }] },
      ]);
      // A mark ends with the mistake, also after a text that is no number.
      await empty.fill("x");
      await empty.fill("0");
      expect(await wrong.count()).toBe(0);
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () => expect(await message.textContent()).toBe(t("customapi.savedAndShown")));
      // A number that cannot be used stays marked, whatever else is clicked, and is never saved over.
      const warn = dialog.locator('[data-focus$=" customapi.warn"]');
      const unusable = dialog.locator("[data-unusable]");
      await warn.fill("8x");
      await dialog.locator('.capi-field [data-focus$=" look"]').selectOption("graph");
      expect([await warn.inputValue(), await unusable.count()]).toEqual(["8x", 1]);
      await dialog.locator('.capi-field [data-focus$=" more"]').click();
      expect(await unusable.count()).toBe(1);
      await dialog.locator(".capi-footer .btn-primary").click();
      expect(await message.textContent()).toBe(t("customapi.numberInvalid"));
      // What was typed just before goes along to another look.
      await warn.fill("80");
      await dialog.locator('.capi-field [data-focus$=" look"]').selectOption("bar");
      expect(await warn.inputValue()).toBe("80");
      await warn.fill("");
      // An attribute of a list that is taken off can be had back.
      await dialog.locator('[data-focus="tab 1"]').click();
      const attribute = dialog.locator(".capi-part .capi-field");
      await attribute.locator('[data-focus$=" remove"]').click();
      expect(await attribute.count()).toBe(0);
      await dialog.getByRole("button", { name: t("customapi.undo") }).click();
      expect(await attribute.count()).toBe(1);
      // An expression takes a part out of a text, for the name of an entry and for a value; a wrong one is not saved.
      await dialog.locator('[data-focus$=" entryName customapi.pattern"]').fill("^(.)");
      expect(await dialog.locator(".capi-name-now").textContent()).toBe("C");
      await dialog.locator('[data-focus="tab 0"]').click();
      await dialog.locator(".capi-row", { hasText: "step" }).locator('[data-focus^="add"]').click();
      const text = dialog.locator(".capi-field").last();
      await text.locator('[data-focus$=" more"]').click();
      const pattern = text.locator('[data-focus$=" customapi.pattern"]');
      await pattern.fill("(");
      expect(await pattern.getAttribute("aria-invalid")).toBe("true");
      await dialog.locator(".capi-footer .btn-primary").click();
      expect(await message.textContent()).toBe(t("customapi.patternInvalid"));
      await pattern.fill("Phase (\\d+)");
      expect(await text.locator(".capi-hint").first().textContent()).toBe(t("customapi.patternMissed"));
      await pattern.fill("Phase (\\w+)");
      expect(await text.locator(".capi-now").textContent()).toBe("Rinse");
      expect(await text.locator(".capi-hint").first().isHidden()).toBe(true);
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () => expect(await message.textContent()).toBe(t("customapi.savedAndShown")));
      expect((await stateOf()).settings.customapiCards[0]?.setup.cards).toMatchObject([
        { fields: [{}, { display: { kind: "text", pattern: "Phase (\\w+)" } }] },
        { fields: [{ display: { name: { display: { pattern: "^(.)" } } } }] },
      ]);
      // A state can have a history, which stays while its other options change; a number has it as a look.
      await text.locator('[data-focus$=" look"]').selectOption("status");
      await text.locator('[data-focus$=" customapi.history"]').selectOption("on");
      await text.locator('[data-focus$=" customapi.goodText"]').fill("Spin");
      await dialog.locator('.capi-field [data-focus$=" look"]').first().selectOption("history");
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () =>
        expect((await stateOf()).settings.customapiCards[0]?.setup.cards[0]).toMatchObject({
          fields: [
            { display: { kind: "number", show: "history" } },
            { display: { kind: "status", good: "Spin", pattern: "Phase (\\w+)", history: true } },
          ],
        }),
      );
      await eventually(async () => expect(await message.textContent()).toBe(t("customapi.savedAndShown")));
      // A ring has the ends of a bar; a list as columns keeps its attributes and says which of them it draws.
      await dialog.locator('.capi-field [data-focus$=" look"]').first().selectOption("ring");
      expect(await dialog.locator('[data-focus$=" customapi.barFull"]').first().count()).toBe(1);
      await dialog.locator('[data-focus="tab 1"]').click();
      await dialog.locator('.capi-field [data-focus$=" look"]').first().selectOption("chart");
      expect(await dialog.getByText(t("customapi.chartInfo")).count()).toBe(1);
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () =>
        expect((await stateOf()).settings.customapiCards[0]?.setup.cards).toMatchObject([
          { fields: [{ display: { show: "ring" } }, {}] },
          { fields: [{ display: { show: "chart", columns: [{ path: [{ key: "humidity" }] }] } }] },
        ]),
      );
      await eventually(async () => expect(await message.textContent()).toBe(t("customapi.savedAndShown")));
      // The layout can be asked for: the size of a value, the width of a section and the number of columns.
      await dialog.locator('[data-focus="card 1 width"]').selectOption("wide");
      const columns = dialog.locator('[data-focus="columns"]');
      const refused = dialog.locator(".capi-pane-display .capi-hint");
      // Two columns are too narrow on this display, which is said at the choice.
      await columns.selectOption("2");
      expect(await refused.textContent()).toBe(
        t("customapi.wishRefused", { wish: t("customapi.columnsTwo") }),
      );
      expect(await columns.getAttribute("aria-describedby")).toBe(await refused.getAttribute("id"));
      await columns.selectOption("1");
      expect(await refused.isHidden()).toBe(true);
      await dialog.locator('[data-focus="tab 0"]').click();
      const size = text.locator('[data-focus$=" size"]');
      await size.selectOption("large");
      // A ring has no size, and what the display has room for is not complained about.
      expect(await dialog.locator('[data-focus$=" size"]').count()).toBe(1);
      expect(await size.getAttribute("aria-describedby")).toBeNull();
      await dialog.locator(".capi-footer .btn-primary").click();
      await eventually(async () =>
        expect((await stateOf()).settings.customapiCards[0]?.setup).toMatchObject({
          columns: 1,
          cards: [{ fields: [{}, { size: "large" }] }, { wide: true }],
        }),
      );
      await eventually(async () => expect(await message.textContent()).toBe(t("customapi.savedAndShown")));
      // Nothing is unsaved: Esc closes. A change is not lost by it.
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached" });
      // The form of the new card is there; its button opens the editor again.
      await page.getByRole("button", { name: t("customapi.edit") }).click();
      await dialog.locator('[data-focus="card 0 name"]').fill("Changed");
      await page.keyboard.press("Escape");
      await dialog.locator(".capi-question").waitFor();
      // Esc takes the question back, it does not answer it.
      await page.keyboard.press("Escape");
      await dialog.locator(".capi-question").waitFor({ state: "detached" });
      expect(await dialog.count()).toBe(1);
      await page.keyboard.press("Escape");
      await dialog.locator(".capi-danger").click();
      await dialog.waitFor({ state: "detached" });
      expect((await stateOf()).settings.customapiCards[0]?.setup.cards[0]?.title).toBe("");
      expect(problems).toEqual([]);
      expect(output).not.toMatch(/private-path|integration-test-password/);
    } finally {
      api.close();
      await removeOwnCards();
    }
  });
});

/**
 * The names in the group of the own cards.
 * @param page the page
 * @returns the names, in order
 */
function listed(page: Page): Promise<string[]> {
  return page.locator(`#screen-mode optgroup[label="${t("customapi.group")}"] option`).allTextContents();
}

describe("the own cards", () => {
  it("are added, renamed, coloured, rotated and deleted like sources of their own", async () => {
    const api = await fakeApi();
    try {
      await addOwnCard("00000001", "Solar", api.url);
      const { page, problems } = await openPage();
      const other = await openPage();
      expect(await listed(page)).toEqual(["Solar"]);
      // Another page adds one; it appears here as well.
      await addOwnCard("00000002", "Heating", api.url);
      await eventually(async () => expect(await listed(page)).toEqual(["Solar", "Heating"]));
      // The colours of one leave the other alone, and loading shows it.
      await choose(page, "customapi:00000001");
      await page.locator("#source-form select").selectOption("light");
      await submit(page);
      await eventually(async () => {
        const { mode, settings } = await stateOf();
        expect(mode).toBe("customapi:00000001");
        expect(settings.customapiCards.map(({ theme }) => theme)).toEqual(["light", "dark"]);
      });
      await eventually(async () => expect(await page.locator("#preview-title").textContent()).toBe("Solar"));
      // A new name appears in every page; one that is taken is refused.
      const dialog = page.locator(".capi-dialog");
      const save = dialog.locator(".capi-footer .btn-primary");
      const message = dialog.locator(".capi-footer .form-status");
      await page.getByRole("button", { name: t("customapi.edit") }).click();
      const name = dialog.getByLabel(t("customapi.name"), { exact: true });
      await name.fill("heating");
      await save.click();
      await eventually(async () => expect(await message.textContent()).toBe(t("customapi.nameTaken")));
      await name.fill("Roof");
      await save.click();
      await eventually(async () => expect(await listed(other.page)).toEqual(["Roof", "Heating"]));
      // It has its place in the rotation, until it is deleted. The clock is shown then.
      await saveSettings({ switcherOrder: ["customapi:00000001", "customapi:00000002", "clock"] });
      await dialog
        .locator(".capi-footer")
        .getByRole("button", { name: t("customapi.remove") })
        .click();
      await dialog.locator(".capi-danger").click();
      await dialog.waitFor({ state: "detached" });
      await eventually(async () => {
        const { mode, settings, secrets } = await stateOf();
        expect(mode).toBe("clock");
        expect(settings.switcherOrder).toEqual(["customapi:00000002", "clock"]);
        expect(secrets.customapi?.stored).toEqual(["00000002"]);
      });
      expect(await listed(page)).toEqual(["Heating"]);
      await eventually(async () => expect(await listed(other.page)).toEqual(["Heating"]));
      expect(await readdir(dataDir)).not.toContain("customapi-00000001.bin");
      expect([...problems, ...other.problems]).toEqual([]);
      // No name in the log.
      expect(output).not.toMatch(/Solar|Roof|Heating/);
    } finally {
      api.close();
      await removeOwnCards();
    }
  });
});

describe("the login", () => {
  it("shows nothing but the login window until the PIN is entered", async () => {
    const page = await (await browser.newContext({ locale: "en-US" })).newPage();
    await page.goto(origin);
    await enterPin(page, "000000");
    await page.getByText(t("web.login.wrongPin")).waitFor();
    expect(await page.locator("#source-form").count()).toBe(0);
    expect((await page.request.get(`${origin}/preview.png`)).status()).toBe(401);
    await enterPin(page, PIN);
    await page.locator("#source-form form").waitFor();
    // Logging out leads back to the window.
    await page.locator("#log-out").click();
    await digits(page, t("web.login.pinLabel", { digits: PIN.length })).waitFor();
    expect((await page.request.get(`${origin}/api/state`)).status()).toBe(401);
  });

  it("covers the page when the login ends, and what was typed is still there after the next one", async () => {
    const context = await browser.newContext({ locale: "en-US" });
    const page = await context.newPage();
    await page.goto(origin);
    await enterPin(page, PIN);
    await choose(page, "pihole");
    const address = page.locator("#source-form input").first();
    await address.fill("http://pi.example");
    // Another tab of the same browser logs out.
    await page.request.post(`${origin}/login`, { data: { action: "logout" } });
    const cover = page.locator("dialog.login-screen");
    await cover.waitFor();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    expect(await cover.isVisible()).toBe(true);
    await enterPin(page, PIN);
    await cover.waitFor({ state: "detached" });
    expect(await address.inputValue()).toBe("http://pi.example");
    await page.locator("#offline").waitFor({ state: "hidden" });
  });

  it("covers the editor of the Custom API as well, which stays as it is", async () => {
    const context = await browser.newContext({ locale: "en-US" });
    const page = await context.newPage();
    await page.goto(origin);
    await enterPin(page, PIN);
    await page.locator("#own-card-new").click();
    const editor = page.locator(".capi-dialog");
    await page.request.post(`${origin}/login`, { data: { action: "logout" } });
    const cover = page.locator("dialog.login-screen");
    await cover.waitFor();
    // Nothing is typed yet, so Esc would close the editor.
    await page.keyboard.press("Escape");
    expect(await cover.isVisible()).toBe(true);
    await enterPin(page, PIN);
    await cover.waitFor({ state: "detached" });
    expect(await editor.isVisible()).toBe(true);
    await page.keyboard.press("Escape");
    await editor.waitFor({ state: "detached" });
  });

  it("changes the PIN in the settings, which ends the other logins", async () => {
    const context = await browser.newContext({ locale: "en-US" });
    const page = await context.newPage();
    await page.goto(origin);
    await enterPin(page, PIN);
    await page.locator("#settings-open").click();
    const change = async (from: string, to: string): Promise<void> => {
      await page.locator("#pin-change-open").click();
      await page.locator("#pin-current").fill(from);
      await page.locator("#pin-new").fill(to);
      await page.locator("#pin-repeat").fill(to);
      await page.locator("#pin-repeat").press("Enter");
      await page.locator("#pin-change").waitFor({ state: "hidden" });
    };
    await change(PIN, "7351");
    expect((await ask("/api/state")).status).toBe(401);
    expect((await page.request.get(`${origin}/api/state`)).status()).toBe(200);
    await change("7351", PIN);
    // The name of the cookie follows the PIN, so the browser still has those of the logins before: the newest counts.
    cookie = (await context.cookies(origin)).at(-1)!;
    expect((await ask("/api/state")).status).toBe(200);
    expect(output).not.toMatch(/7351|904512/);
  });
});

describe("the configuration page", () => {
  it("shows the connection and the picture on the display", async () => {
    const { page, problems } = await openPage();
    expect(await page.locator("#connection-badge").getAttribute("data-state")).toBe("connected");
    await eventually(async () => {
      const width = await page
        .locator("#preview")
        .evaluate((image: unknown) => (image as { naturalWidth: number }).naturalWidth);
      expect(width).toBe(320);
    });
    expect(problems).toEqual([]);
  });

  it("has a form for every source the server offers", async () => {
    const { page, problems } = await openPage();
    const offered = (await stateOf()).modes.map(({ mode }) => mode);
    expect(offered.toSorted()).toEqual(SOURCE_GROUPS.flatMap(({ modes }) => modes).toSorted());
    for (const mode of offered) {
      await choose(page, mode as PageMode);
      expect(await page.locator("#source-form").locator("input, select").count(), mode).toBeGreaterThan(0);
      expect(await page.locator("#screen-mode").inputValue()).toBe(mode);
    }
    expect(problems).toEqual([]);
    // Looking at the forms changes nothing.
    expect((await stateOf()).mode).toBe("clock");
  });

  it("saves a setting, keeps it after a reload and tells another open page", async () => {
    const { page, problems } = await openPage();
    const other = await openPage();
    expect(await minimal(page).isChecked()).toBe(false);
    await minimal(page).check();
    await submit(page);
    await eventually(async () => expect((await stateOf()).settings.clockMinimal).toBe(true));
    await eventually(async () => expect(await minimal(other.page).isChecked()).toBe(true));
    await page.reload();
    await page.locator("#source-form form").waitFor();
    expect(await minimal(page).isChecked()).toBe(true);
    expect([...problems, ...other.problems]).toEqual([]);
  });

  it("refuses a wrong entry with a message and saves nothing", async () => {
    const { page } = await openPage();
    await choose(page, "steam");
    await page.getByLabel(t("web.steamId"), { exact: true }).fill("not a number");
    await submit(page);
    await page.locator("#source-form [role=alert]").first().waitFor();
    const state = await stateOf();
    expect(state.settings.steamId).toBe("");
    expect(state.mode).toBe("clock");
  });

  it("stores a password without ever showing it again, and removes it", async () => {
    const { page } = await openPage();
    await choose(page, "pihole");
    // Nobody listens there: the card shows that, the password stays on this machine.
    await page.getByLabel(t("pihole.urlLabel"), { exact: true }).fill("http://127.0.0.1:9");
    const password = page.getByLabel(t("common.password"), { exact: true });
    expect(await password.getAttribute("type")).toBe("password");
    await password.fill(PASSWORD);
    await submit(page);
    await eventually(async () => expect((await stateOf()).secrets.pihole?.hasKey).toBe(true));

    const remove = page.getByRole("button", { name: t("common.removeStoredPassword") });
    await remove.waitFor();
    expect(await password.inputValue()).toBe("");
    expect(JSON.stringify(await stateOf())).not.toContain(PASSWORD);
    expect(await page.content()).not.toContain(PASSWORD);
    expect(output).not.toContain(PASSWORD);

    await remove.click();
    await eventually(async () => expect((await stateOf()).secrets.pihole?.hasKey).toBe(false));
  });

  it("sends a password typed together with a new address only to the new address, and keeps it", async () => {
    const before = await fakePihole();
    const after = await fakePihole();
    try {
      await saveSettings({ piholeUrl: before.url });
      await callChannel("pihole:saveSecret", ["old-password"]);
      await saveSettings({ screenMode: "pihole" });
      await eventually(() => expect(before.bodies.join()).toContain("old-password"));

      const { page } = await openPage();
      await page.getByLabel(t("pihole.urlLabel"), { exact: true }).fill(after.url);
      await page.getByLabel(t("common.password"), { exact: true }).fill(PASSWORD);
      await submit(page);
      await eventually(() => expect(after.bodies.join()).toContain(PASSWORD));
      expect(before.bodies.join()).not.toContain(PASSWORD);
      expect((await stateOf()).secrets.pihole?.hasKey).toBe(true);
    } finally {
      await saveSettings({ screenMode: "clock" });
      await callChannel("pihole:clearSecret", []);
      before.close();
      after.close();
    }
  });

  it("keeps the message of the last save until another source is chosen", async () => {
    const { page } = await openPage();
    await minimal(page).check();
    await submit(page);
    await eventually(async () => expect(await formMessage(page).textContent()).not.toBe(""));
    // Long enough for the events of the save itself.
    await page.waitForTimeout(1000);
    expect(await formMessage(page).textContent()).not.toBe("");
    await choose(page, "website");
    expect(await formMessage(page).textContent()).toBe("");
  });

  it.each([
    ["rss", "rss.feedLabel"],
    ["weather", "weather.place"],
  ] as const)(
    "keeps what is typed in the form of %s when another page changes something",
    async (mode, label) => {
      const { page } = await openPage();
      await choose(page, mode);
      const field = page.getByLabel(t(label), { exact: true });
      await field.fill("half typed");
      await saveSettings({ orientation: "landscape" });
      await eventually(async () => expect(await page.locator("#orientation").inputValue()).toBe("landscape"));
      expect(await field.inputValue()).toBe("half typed");
    },
  );

  it("adds a feed once when Enter is pressed twice", async () => {
    const { page } = await openPage();
    await page.route("**/api/rss:check", async (route) => {
      await page.waitForTimeout(300);
      await route.fulfill({ json: { ok: true, result: { ok: true, title: "A", entries: 1 } } });
    });
    await choose(page, "rss");
    const field = page.getByLabel(t("rss.feedLabel"), { exact: true });
    await field.fill("https://feeds.example/a.xml");
    await field.press("Enter");
    await field.press("Enter");
    await page.locator("#source-form .feed-item").first().waitFor();
    await page.waitForTimeout(500);
    expect(await page.locator("#source-form .feed-item").count()).toBe(1);
  });

  it("imports a calendar file, shows it, never gives its text away and removes it", async () => {
    const { page, problems } = await openPage();
    await choose(page, "calendar");
    // Larger than the body any other call may have, and with an event that takes place every day.
    const text = [
      "BEGIN:VCALENDAR",
      `X-FILLER:${"x".repeat(200_000)}`,
      "BEGIN:VEVENT",
      "UID:1",
      "SUMMARY:private-event",
      "DTSTART;VALUE=DATE:20200101",
      "RRULE:FREQ=DAILY",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    await page
      .locator("#source-form input[type=file]")
      .setInputFiles({ name: "Waste 2026.ics", mimeType: "text/calendar", buffer: Buffer.from(text) });
    await page.locator("#source-form .feed-item").waitFor();
    // Saved at once, before the form is loaded.
    const [saved] = (await stateOf()).settings.calendarList;
    expect(saved).toMatchObject({ kind: "file", name: "Waste 2026" });
    await submit(page);
    await eventually(async () => expect((await stateOf()).mode).toBe("calendar"));
    expect(JSON.stringify(await stateOf())).not.toContain("private-event");
    const stored = path.join(dataDir, `calendar-${saved?.id}.bin`);
    expect((await readFile(stored)).includes("private-event")).toBe(false);
    await page.locator("#source-form .feed-item button").click();
    await eventually(async () => expect((await stateOf()).settings.calendarList).toEqual([]));
    await eventually(async () =>
      expect((await readdir(dataDir)).includes(path.basename(stored))).toBe(false),
    );
    expect(output).not.toMatch(/private-event|Waste 2026/);
    expect(problems).toEqual([]);
  });

  it("shows the channels of the Discord server that is picked, whichever answer comes last", async () => {
    const [first, second] = ["100000000000000001", "100000000000000002"];
    await callChannel("discord:saveSecret", [`${"A".repeat(26)}.${"B".repeat(6)}.${"C".repeat(38)}`]);
    try {
      const { page } = await openPage();
      await page.route("**/api/discord:guilds", (route) =>
        route.fulfill(
          discordList([
            { id: first, name: "First" },
            { id: second, name: "Second" },
          ]),
        ),
      );
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route("**/api/discord:channels", async (route) => {
        const guild = (route.request().postDataJSON() as string[])[0];
        // The answer for the first server comes after the one for the second, and it is a failure.
        if (guild === first) {
          await held;
          return route.fulfill({ json: { ok: true, result: { ok: false, reason: "unauthorized" } } });
        }
        return route.fulfill(discordList([{ id: `${guild}9`, name: `channel of ${guild}` }]));
      });
      await choose(page, "discord");
      const guilds = page.getByLabel(t("discord.server"), { exact: true });
      await guilds.locator("option", { hasText: "Second" }).waitFor({ state: "attached" });
      const late = page.waitForResponse(
        (answer) =>
          answer.url().endsWith("discord:channels") && (answer.request().postData() ?? "").includes(first!),
      );
      await guilds.selectOption(first!);
      await guilds.selectOption(second!);
      const channels = page.getByLabel(t("discord.newestFrom"), { exact: true });
      await channels.locator("option", { hasText: second! }).waitFor({ state: "attached" });
      release();
      await (await late).finished();
      await handled(page);
      expect(await channels.textContent()).toContain(second);
      expect((await page.locator("#source-form [role=status]").allTextContents()).join("")).toBe("");
    } finally {
      await callChannel("discord:clearSecret", []);
    }
  });

  it("says in the settings dialog that a change was not saved, and shows the saved value again", async () => {
    const { page } = await openPage();
    await page.locator("#settings-open").click();
    const orientation = page.locator("#orientation");
    const saved = await orientation.inputValue();
    await page.route("**/api/settings", (route) =>
      route.fulfill({ status: 500, json: { ok: false, error: "writeFailed" } }),
    );
    await orientation.selectOption("landscape");
    await eventually(async () => expect(await page.locator("#settings-error").textContent()).not.toBe(""));
    expect(await orientation.inputValue()).toBe(saved);
  });

  it("starts a run against image retention, counts down in every open page and ends it", async () => {
    const { page } = await openPage();
    const { page: other } = await openPage();
    await page.locator("#settings-open").click();
    await other.locator("#settings-open").click();
    const button = page.locator("#retention-btn");
    const idle = await button.textContent();
    await button.click();
    await eventually(async () => {
      expect(await button.textContent()).not.toBe(idle);
      expect(await other.locator("#retention-btn").textContent()).not.toBe(idle);
    });
    const running = await button.textContent();
    await eventually(async () => expect(await button.textContent()).not.toBe(running));
    expect((await stateOf()).display.retentionRemainingMs).not.toBeNull();
    await other.locator("#retention-btn").click();
    await eventually(async () => expect(await button.textContent()).toBe(idle));
    expect((await stateOf()).display.retentionRemainingMs).toBeNull();
  });

  it("says when a stored password could not be removed", async () => {
    await callChannel("pihole:saveSecret", [PASSWORD]);
    const { page } = await openPage();
    await page.route("**/api/pihole:clearSecret", (route) =>
      route.fulfill({ status: 422, json: { ok: false, error: "locked" } }),
    );
    await choose(page, "pihole");
    await page.getByRole("button", { name: t("common.removeStoredPassword") }).click();
    await eventually(async () =>
      expect((await page.locator("#source-form [role=alert]").allTextContents()).join("")).not.toBe(""),
    );
  });

  it("opens the event stream again after an HTTP error", async () => {
    const page = await (await loggedIn()).newPage();
    let requests = 0;
    await page.route("**/api/events", (route) => {
      requests++;
      return requests === 1 ? route.fulfill({ status: 502, body: "bad gateway" }) : route.continue();
    });
    await page.goto(origin);
    await page.locator("#offline").waitFor({ state: "visible" });
    await page.locator("#offline").waitFor({ state: "hidden" });
    expect(requests).toBe(2);
  });

  it("loads no picture while the tab is in the background, and the newest one when it is back", async () => {
    const { page } = await openPage();
    const show = (hidden: boolean): Promise<void> =>
      page.evaluate(`(() => {
        Object.defineProperty(document, "hidden", { value: ${hidden}, configurable: true });
        document.dispatchEvent(new Event("visibilitychange"));
      })()`);
    // The server does send pictures.
    await page.waitForRequest((request) => request.url().includes("preview.png"));
    await page.waitForRequest((request) => request.url().includes("preview.png"));
    await show(true);
    // A picture that was asked for before may still be on its way.
    await page.waitForTimeout(300);
    let pictures = 0;
    page.on("request", (request) => {
      if (request.url().includes("preview.png")) pictures++;
    });
    // The clock paints every second.
    await page.waitForTimeout(2500);
    expect(pictures).toBe(0);
    await show(false);
    await eventually(() => expect(pictures).toBeGreaterThan(0));
  });

  it("leaves the form alone when only the state was read again", async () => {
    const { page } = await openPage();
    const form = await page.locator("#source-form form").elementHandle();
    const read = page.waitForResponse("**/api/state");
    await page.locator("#refresh-preview-btn").click();
    await (await read).finished();
    await handled(page);
    expect(await form!.evaluate((node: unknown) => (node as { isConnected: boolean }).isConnected)).toBe(
      true,
    );
  });

  it("drops a state that was overtaken by a newer one", async () => {
    const { page } = await openPage();
    const old = await stateOf();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let reads = 0;
    await page.route("**/api/state", async (route) => {
      if (++reads > 1) return route.continue();
      await held;
      await route.fulfill({ json: old });
    });
    await page.locator("#refresh-preview-btn").click();
    await eventually(() => expect(reads).toBe(1));
    await saveSettings({ clockMinimal: true });
    await eventually(async () => expect(await minimal(page).isChecked()).toBe(true));
    const late = page.waitForResponse("**/api/state");
    release();
    await (await late).finished();
    await handled(page);
    expect(await minimal(page).isChecked()).toBe(true);
  });

  it("searches the same place once when Enter is pressed twice, and shows the answer of the newest search", async () => {
    const { page } = await openPage();
    const searches: string[] = [];
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/api/weather:search", async (route) => {
      const text = (route.request().postDataJSON() as string[])[0]!;
      searches.push(text);
      if (text === "Berlin") await held;
      const place = { name: text, detail: "", latitude: 1, longitude: 2, timeZone: "UTC" };
      await route.fulfill({ json: { ok: true, result: { ok: true, places: [place] } } });
    });
    await choose(page, "weather");
    const field = page.getByLabel(t("weather.place"), { exact: true });
    await field.fill("Berlin");
    await field.press("Enter");
    await field.press("Enter");
    await field.fill("London");
    await field.press("Enter");
    const places = page.getByLabel(t("weather.result"), { exact: true });
    await places.locator("option", { hasText: "London" }).waitFor({ state: "attached" });
    const late = page.waitForResponse("**/api/weather:search");
    release();
    await (await late).finished();
    await handled(page);
    expect(searches).toEqual(["Berlin", "London"]);
    expect(await places.textContent()).toContain("London");
  });

  it("keeps a feed address that is typed while another one is checked", async () => {
    const { page } = await openPage();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/api/rss:check", async (route) => {
      await held;
      await route.fulfill({ json: { ok: true, result: { ok: true, title: "A", entries: 1 } } });
    });
    await choose(page, "rss");
    const field = page.getByLabel(t("rss.feedLabel"), { exact: true });
    await field.fill("https://feeds.example/a.xml");
    await field.press("Enter");
    await field.fill("https://feeds.example/b.xml");
    release();
    await page.locator("#source-form .feed-item").first().waitFor();
    expect(await field.inputValue()).toBe("https://feeds.example/b.xml");
  });

  it("clears the message of the settings dialog with the next change that is saved", async () => {
    const { page } = await openPage();
    await page.locator("#settings-open").click();
    const error = page.locator("#settings-error");
    await page.route("**/api/settings", (route) =>
      route.fulfill({ status: 500, json: { ok: false, error: "writeFailed" } }),
    );
    await page.locator("#orientation").selectOption("landscape");
    await eventually(async () => expect(await error.textContent()).not.toBe(""));
    await page.unroute("**/api/settings");
    await page.locator("#orientation").selectOption("landscape");
    await eventually(async () => expect(await error.textContent()).toBe(""));
  });

  it("does not repeat that a source is shown after its password was removed", async () => {
    await saveSettings({ piholeUrl: "http://127.0.0.1:9" });
    await callChannel("pihole:saveSecret", [PASSWORD]);
    const { page } = await openPage();
    await choose(page, "pihole");
    await submit(page);
    await eventually(async () => expect(await formMessage(page).textContent()).not.toBe(""));
    await page.getByRole("button", { name: t("common.removeStoredPassword") }).click();
    await eventually(async () => expect(await formMessage(page).textContent()).toBe(""));
  });

  it("finishes a picture on a slow connection before it asks for the next one", async () => {
    const { page } = await openPage();
    let running = 0;
    let most = 0;
    let finished = 0;
    await page.route("**/preview.png*", async (route) => {
      most = Math.max(most, ++running);
      // Longer than the time between two pictures of the clock.
      await new Promise((resolve) => setTimeout(resolve, 1300));
      await route.continue().catch(() => undefined);
      running--;
      finished++;
    });
    await eventually(() => expect(finished).toBeGreaterThan(1));
    expect(most).toBe(1);
  });

  it.each(LANGUAGES)("follows the language of the browser: %s", async (language) => {
    const { page, problems } = await openPage(language);
    expect(await page.locator("html").getAttribute("lang")).toBe(language);
    const key: MessageKey = "content.title";
    setLanguage(language);
    try {
      expect(await page.locator("#card-content-title").textContent()).toBe(t(key));
    } finally {
      setLanguage("en");
    }
    // Every element that names a text got one.
    const empty = await page.locator("[data-i18n]:empty").count();
    expect(empty).toBe(0);
    expect(problems).toEqual([]);
  });
});

describe("the setup of the webpage", () => {
  it("logs in with clicks and keys, and keeps the login and the scroll position", async () => {
    const site = await loginPage();
    try {
      const { page, problems } = await openPage();
      await openSetup(page, site.url);
      const picture = page.locator("#website-setup-picture");
      await picture.click({ position: { x: 50, y: 20 } });
      await page.keyboard.type("anna@example");
      await page.keyboard.press("Enter");
      await eventually(() => expect(site.users).toEqual(["anna@example"]));
      // The page behind the login is green. What is entered before it is there is lost with the page of the login.
      await eventually(async () => expect(await cornerColour(page)).toEqual([0, 255, 0]));
      await picture.hover();
      await page.mouse.wheel(0, 200);
      await page.locator("#website-setup-text").fill("more");
      await page.locator("#website-setup-form button").click();
      await page.waitForTimeout(1500);
      await closeSetup(page);
      await eventually(async () =>
        expect((await stateOf()).settings.websiteScroll).toEqual({ x: 0, y: 200, url: site.url }),
      );
      await eventually(async () => expect((await stateOf()).mode).toBe("website"));
      expect(output).not.toContain("anna");
      expect(problems).toEqual([]);
    } finally {
      site.close();
    }
  });

  it("does not hold back what is entered while a picture is on its way", async () => {
    const site = await loginPage();
    try {
      const { page } = await openPage();
      await openSetup(page, site.url);
      let enteredAt = 0;
      let sentAt = 0;
      await page.route("**/api/website-setup", async (route) => {
        const { action } = route.request().postDataJSON() as { action: string };
        if (action === "input" && sentAt === 0) sentAt = performance.now();
        if (action === "look" && enteredAt === 0) {
          await page.keyboard.press("Tab");
          enteredAt = performance.now();
        }
        await route.continue();
      });
      await eventually(() => expect(sentAt).toBeGreaterThan(0));
      // The page waits a second between two pictures.
      expect(sentAt - enteredAt).toBeLessThan(700);
      await closeSetup(page);
    } finally {
      site.close();
    }
  });

  it("enters everything once when the connection fails before and after the server has an input", async () => {
    const site = await loginPage();
    try {
      const { page } = await openPage();
      await openSetup(page, site.url);
      await page.locator("#website-setup-picture").click({ position: { x: 50, y: 20 } });
      let inputs = 0;
      await page.route("**/api/website-setup", async (route) => {
        const { action } = route.request().postDataJSON() as { action: string };
        if (action !== "input") return route.continue();
        inputs += 1;
        // The first one never arrives; of the second one only the answer gets lost.
        if (inputs === 2) await route.fetch();
        return inputs <= 2 ? route.abort() : route.continue();
      });
      await page.keyboard.type("anna");
      await page.keyboard.press("Enter");
      await eventually(() => expect(site.users).toEqual(["anna"]));
      expect(inputs).toBeGreaterThan(2);
      await closeSetup(page);
    } finally {
      site.close();
    }
  });
});

describe("the update check and the problem report", () => {
  it("offers a newer version and saves the choice of the automatic check", async () => {
    const { page } = await openPage();
    expect(await page.locator("#update-open").isHidden()).toBe(true);
    await page.locator("#settings-open").click();
    const automatic = page.locator("#update-automatic");
    expect(await automatic.isChecked()).toBe(false);
    await automatic.check();
    await eventually(async () => expect((await stateOf()).updates.automatic).toBe(true));
    await automatic.uncheck();
    await eventually(async () => expect((await stateOf()).updates.automatic).toBe(false));
    await page.route("**/api/state", async (route) => {
      const state = (await (await route.fetch()).json()) as object;
      await route.fulfill({ json: { ...state, updates: { automatic: false, available: "99.0.0" } } });
    });
    await page.route("**/api/update", (route) => route.fulfill({ json: { ok: true, result: "available" } }));
    await page.locator("#update-check").click();
    await eventually(async () =>
      expect(await page.locator("#update-open-dialog").textContent()).toContain("99.0.0"),
    );
    expect(await page.locator("#update-open").textContent()).toContain("99.0.0");
    // The page may just be reading the state again: closing it in the middle of the answer would be an error.
    await page.unrouteAll({ behavior: "wait" });
  });

  it("saves the report as a file where the browser has no clipboard", async () => {
    const { page } = await openPage();
    await page.evaluate('Object.defineProperty(navigator, "clipboard", { value: undefined })');
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.locator("#report-open").click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/\.txt$/);
    await eventually(async () => expect(await page.locator("#report-status").isVisible()).toBe(true));
  });
});
