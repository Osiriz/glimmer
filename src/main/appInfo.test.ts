import * as path from "node:path";
import { describe, expect, it } from "vitest";
import {
  APP_ICON_PATH,
  APP_NAME,
  LEGACY_ORIGIN_PAGE,
  PRELOAD_PATH,
  RENDERER_URL,
  SETUP_FRAME_PRELOAD_PATH,
  SETUP_FRAME_URL,
  TEMPLATE_PRELOAD_PATH,
  templateUrl,
} from "./appInfo";

describe("appInfo", () => {
  it("names the product", () => {
    expect(APP_NAME).not.toBe("");
  });

  it("points at the bundled files", () => {
    expect(path.basename(APP_ICON_PATH)).toBe("app-icon.ico");
    expect(path.basename(PRELOAD_PATH)).toBe("preload.js");
    expect(path.basename(TEMPLATE_PRELOAD_PATH)).toBe("templatePreload.js");
    expect(path.basename(SETUP_FRAME_PRELOAD_PATH)).toBe("setupFramePreload.js");
  });

  it("keeps the icon in assets next to the bundle folder", () => {
    const bundle = path.dirname(PRELOAD_PATH);
    expect(path.dirname(APP_ICON_PATH)).toBe(path.join(path.dirname(bundle), "assets"));
  });

  it("has an address of the app for every page", () => {
    expect(RENDERER_URL).toBe("glimmer://app/renderer/index.html");
    expect(SETUP_FRAME_URL).toBe("glimmer://app/setupFrame/index.html");
    expect(templateUrl("steam")).toBe("glimmer://app/templates/steam/index.html");
  });

  it("finds the page of the old address as a file", () => {
    expect(LEGACY_ORIGIN_PAGE).toBe(path.join(path.dirname(PRELOAD_PATH), "setupFrame", "index.html"));
  });
});
