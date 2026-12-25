// Copies static renderer assets into dist/ (esbuild only emits the bundles).
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { appPage, appStyles, cardPages } from "./source-pages.mjs";
import { writeThirdPartyNotices } from "./third-party-notices.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const rendererOut = path.join(root, "dist", "renderer");

mkdirSync(rendererOut, { recursive: true });
writeFileSync(path.join(rendererOut, "index.html"), appPage(root));
console.log("[copy-assets] renderer/index.html with the options of the sources → dist/renderer/index.html");
writeFileSync(path.join(rendererOut, "styles.css"), appStyles(root));
console.log("[copy-assets] renderer/styles.css with the editors of the sources → dist/renderer/styles.css");

// Static files of the HTML templates (the page scripts are bundled by build.mjs).
for (const { name, dir } of cardPages(root)) {
  const templateOut = path.join(root, "dist", "templates", name);
  mkdirSync(templateOut, { recursive: true });
  for (const file of ["index.html", "card.css"]) {
    copyFileSync(path.join(dir, file), path.join(templateOut, file));
    console.log(`[copy-assets] ${path.relative(root, dir)}/${file} → dist/templates/${name}/${file}`);
  }
}

// The frame page of the website's setup window (D55): static HTML and CSS, its preload is bundled by build.mjs.
const setupFrameOut = path.join(root, "dist", "setupFrame");
mkdirSync(setupFrameOut, { recursive: true });
for (const file of ["index.html", "frame.css"]) {
  copyFileSync(path.join(root, "src", "setupFrame", file), path.join(setupFrameOut, file));
  console.log(`[copy-assets] setupFrame/${file} → dist/setupFrame/${file}`);
}

// Electron's own licences are added by electron-builder; these are the packages inside the app.
writeThirdPartyNotices(
  root,
  ["zod", "@coooookies/windows-smtc-monitor"],
  path.join(root, "dist", "THIRD-PARTY-NOTICES.txt"),
);
console.log("[copy-assets] licence texts → dist/THIRD-PARTY-NOTICES.txt");
