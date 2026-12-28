/** Records what the page runs during the browser tests; `coverageReport.ts` evaluates it at the end of the run. */

import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import * as path from "node:path";
import type { Page } from "playwright-core";
import { inject } from "vitest";

/** The functions of a script with their ranges, as V8 counts them. */
type ScriptFunctions = Awaited<ReturnType<Page["coverage"]["stopJSCoverage"]>>[number]["functions"];
/** What a page has run: the functions for every time it was loaded. */
export type PageRecord = readonly ScriptFunctions[];

const recorded: Page[] = [];

/**
 * Start to record what a page runs.
 * @param page the page, before it is loaded
 */
export async function startCoverage(page: Page): Promise<void> {
  await page.coverage.startJSCoverage({ resetOnNavigation: false });
  recorded.push(page);
}

/** Keep what the pages of a test have run. A page that the test has closed itself does not count. */
export async function endCoverage(): Promise<void> {
  const pages = recorded.splice(0).filter((page) => !page.isClosed());
  await Promise.all(
    pages.map(async (page) => {
      const scripts = await page.coverage.stopJSCoverage();
      const record: PageRecord = scripts
        .filter(({ url }) => new URL(url).pathname === "/web.js")
        .map(({ functions }) => functions);
      await writeFile(path.join(inject("coverageFolder"), `${randomUUID()}.json`), JSON.stringify(record));
    }),
  );
}
