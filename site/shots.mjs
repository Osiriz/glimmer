// Takes the pictures of the website again: the frames of the comparison, the pictures of docs/images as WebP and the
// picture for links. Needs `npm ci` in server/ (Playwright) and `node site/build.mjs --serve` in another terminal.
//
// Usage: node site/shots.mjs
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const site = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(site, "..");
const images = path.join(site, "public", "images");
const { chromium } = createRequire(path.join(root, "server", "package.json"))("playwright-core");
const ADDRESS = "http://127.0.0.1:4173/";
const FRAMES = 8;

const { outputFiles } = await build({
  stdin: { contents: 'export { CARDS } from "./src/demo";', resolveDir: site },
  bundle: true,
  write: false,
  format: "iife",
  globalName: "demo",
});
const browser = await chromium.launch({ channel: process.env["SHOTS_CHANNEL"] ?? "chrome" });
mkdirSync(path.join(images, "frames"), { recursive: true });

// The sensor card at eight moments, two seconds apart.
const card = await browser.newPage({ viewport: { width: 320, height: 480 } });
await card.goto(`${ADDRESS}cards/lhm/index.html`);
await card.evaluate(outputFiles[0].text + "; window.demo = demo;");
// The first two only warm the page up: the first pictures of a page differ in the finest shades.
for (let i = -2; i < FRAMES; i++) {
  await card.evaluate((step) => {
    const look = { hue: 78, hue2: 140, theme: "dark" };
    window.postMessage(window.demo.CARDS.lhm(look, Date.now(), step + 5), location.origin);
  }, i);
  await card.waitForTimeout(500);
  const picture = await card.screenshot();
  if (i >= 0) writeFileSync(path.join(images, "frames", `${i}.png`), picture);
}

// Smaller files of the pictures the README shows as well.
for (const [from, to] of [
  ["display-photo.jpg", "display-photo.webp"],
  ["app-window.png", "app-window.webp"],
]) {
  const type = from.endsWith("png") ? "png" : "jpeg";
  const url = `data:image/${type};base64,${readFileSync(path.join(root, "docs", "images", from)).toString("base64")}`;
  const webp = await card.evaluate(async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext("2d").drawImage(image, 0, 0);
    return canvas.toDataURL("image/webp", 0.86).split(",")[1];
  }, url);
  writeFileSync(path.join(images, to), Buffer.from(webp, "base64"));
}

// The picture for links: the top of the page without its bar.
const social = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await social.goto(ADDRESS);
await social.addStyleTag({ url: `${ADDRESS}social.css` });
await social.waitForTimeout(3000);
await social.screenshot({ path: path.join(images, "social.png") });
await browser.close();
