/**
 * The configuration page in a real browser against the built server with a simulated display (`npm run
 * test:integration`, in the image). The unit tests cover what the page decides; this covers that it is on the screen
 * and connected.
 */

import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { chromium } from "playwright-core";
import type { Browser, Locator, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { LANGUAGES } from "../../src/shared/i18n/languages";
import type { MessageKey } from "../../src/shared/i18n/messages";
import { setLanguage, t } from "../../src/shared/i18n/translate";
import type { StateReport } from "../src/http/stateReport";
import { eventually } from "../src/testUtils";
import { SOURCE_GROUPS } from "../web/formModes";
import type { FormMode } from "../web/formModes";

const PASSWORD = "integration-test-password";
let server: ChildProcess;
let output = "";
let dataDir: string;
let origin: string;
let browser: Browser;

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

/** @returns the state the server reports */
async function stateOf(): Promise<StateReport> {
  return (await (await fetch(`${origin}/api/state`)).json()) as StateReport;
}

/**
 * Open the page and collect everything that goes wrong in it.
 * @param locale the language of the browser
 * @returns the loaded page and its problems
 */
async function openPage(locale = "en-US"): Promise<{ page: Page; problems: string[] }> {
  const context = await browser.newContext({ locale });
  const page = await context.newPage();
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
async function choose(page: Page, mode: FormMode): Promise<void> {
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
  const answer = await fetch(`${origin}/api/settings`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(patch),
  });
  expect(answer.status).toBe(200);
}

beforeAll(async () => {
  setLanguage("en");
  dataDir = await mkdtemp(path.join(tmpdir(), "glimmer-page-"));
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
  await eventually(async () => {
    const state = await stateOf();
    expect(state.display.state, output).toBe("connected");
    expect(state.mode, output).toBe("clock");
  });
  browser = await chromium.launch({ chromiumSandbox: true });
});

afterAll(async () => {
  await browser?.close();
  const ended = new Promise((resolve) => server?.once("exit", resolve));
  server?.kill("SIGTERM");
  await ended;
  await rm(dataDir, { recursive: true, force: true });
});

beforeEach(async () => {
  await saveSettings({ screenMode: "clock", clockMinimal: false });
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
      await choose(page, mode as FormMode);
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
