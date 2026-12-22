// Renders assets/app-icon.svg into assets/app-icon-256.png and the multi-size assets/app-icon.ico
// (tray, window/taskbar and the exe/installer icon). Run it after changing the SVG:
//
//   npm run build:icons
//
// It runs inside Electron (not node) because Chromium is the one renderer the project already has;
// no image library is needed. Every size is drawn once at 1024 px and scaled down.
"use strict";

import { app, BrowserWindow } from "electron";
import { readFileSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const assets = path.join(root, "assets");
const SIZES = [16, 24, 32, 48, 64, 128, 256];
const SOURCE_SIZE = 1024;

app.commandLine.appendSwitch("force-device-scale-factor", "1");
app.disableHardwareAcceleration();

/**
 * Draw the SVG on a transparent page and grab it.
 * @param svg the SVG source
 * @returns the rendering as a NativeImage of SOURCE_SIZE x SOURCE_SIZE pixels
 */
async function render(svg) {
  const window = new BrowserWindow({
    width: SOURCE_SIZE,
    height: SOURCE_SIZE,
    useContentSize: true,
    show: false,
    frame: false,
    transparent: true,
    webPreferences: { offscreen: true },
  });
  const page = `<!doctype html><style>html,body{margin:0;background:transparent;overflow:hidden}svg{display:block;width:${SOURCE_SIZE}px;height:${SOURCE_SIZE}px}</style>${svg}`;
  // An offscreen page reports its frames through "paint" (capturePage() never answers for it); the
  // last frame after the page settled is the finished drawing.
  let image = null;
  window.webContents.on("paint", (_event, _dirty, frame) => {
    image = frame;
  });
  await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page)}`);
  await new Promise((resolve) => setTimeout(resolve, 500));
  window.destroy();
  if (!image) throw new Error("the page was not painted");
  const { width, height } = image.getSize();
  return width === SOURCE_SIZE && height === SOURCE_SIZE
    ? image
    : image.resize({ width: SOURCE_SIZE, height: SOURCE_SIZE, quality: "best" });
}

/**
 * Pack PNG images into an ICO file.
 * @param entries the sizes with their PNG bytes
 * @returns the ICO file
 */
function buildIco(entries) {
  const header = Buffer.alloc(6 + 16 * entries.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  let offset = header.length;
  entries.forEach(({ size, png }, i) => {
    const at = 6 + 16 * i;
    header.writeUInt8(size === 256 ? 0 : size, at);
    header.writeUInt8(size === 256 ? 0 : size, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(png.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...entries.map((entry) => entry.png)]);
}

/** Render the icons once Electron is ready. */
async function main() {
  const svg = readFileSync(path.join(assets, "app-icon.svg"), "utf8");
  const big = await render(svg);
  const entries = SIZES.map((size) => ({
    size,
    png: big.resize({ width: size, height: size, quality: "best" }).toPNG(),
  }));
  writeFileSync(path.join(assets, "app-icon-256.png"), entries.find((entry) => entry.size === 256).png);
  writeFileSync(path.join(assets, "app-icon.ico"), buildIco(entries));
  console.log(`[build-icons] assets/app-icon.svg → app-icon-256.png, app-icon.ico (${SIZES.join(", ")} px)`);
}

// No top-level await: Electron's ESM main process must not be blocked before "ready".
app.on("ready", () => {
  main().then(
    () => app.quit(),
    (error) => {
      console.error(error);
      app.exit(1);
    },
  );
});
