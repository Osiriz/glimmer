import * as path from "node:path";
import { describe, expect, it } from "vitest";
import {
  APP_ICON_PATH,
  APP_NAME,
  PRELOAD_PATH,
  RENDERER_INDEX,
  SETUP_FRAME_INDEX,
  SETUP_FRAME_PRELOAD_PATH,
  TEMPLATE_PRELOAD_PATH,
  templateIndexPath,
} from "./appInfo";

describe("appInfo", () => {
  it("names the product", () => {
    expect(APP_NAME).not.toBe("");
  });

  it("points at the bundled files", () => {
    expect(path.basename(APP_ICON_PATH)).toBe("app-icon.ico");
    expect(path.basename(RENDERER_INDEX)).toBe("index.html");
    expect(path.basename(PRELOAD_PATH)).toBe("preload.js");
    expect(path.basename(TEMPLATE_PRELOAD_PATH)).toBe("templatePreload.js");
    expect(path.basename(SETUP_FRAME_INDEX)).toBe("index.html");
    expect(path.basename(path.dirname(SETUP_FRAME_INDEX))).toBe("setupFrame");
    expect(path.basename(SETUP_FRAME_PRELOAD_PATH)).toBe("setupFramePreload.js");
  });

  it("keeps the icon in assets next to the bundle folder and the renderer page in a folder of the bundle", () => {
    const bundle = path.dirname(PRELOAD_PATH);
    expect(path.dirname(APP_ICON_PATH)).toBe(path.join(path.dirname(bundle), "assets"));
    expect(path.dirname(RENDERER_INDEX)).toBe(path.join(bundle, "renderer"));
  });

  it("finds the template page of a source by its directory", () => {
    expect(templateIndexPath("steam")).toBe(
      path.join(path.dirname(PRELOAD_PATH), "templates", "steam", "index.html"),
    );
  });
});
