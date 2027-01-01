import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A 2D context that records its calls (a function declaration: the mock factory below runs hoisted).
 * @returns the fake context
 */
function makeContext() {
  return {
    fillRect: vi.fn(),
    fillText: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    drawImage: vi.fn(),
  };
}

vi.mock("./elements", () => ({
  canvas: { width: 320, height: 480, style: { width: "", height: "", display: "" } },
  ctx: makeContext(),
  previewWrapper: { style: { width: "", height: "", transformOrigin: "", transform: "" } },
  screenViewport: { style: { width: "", height: "" }, toggleAttribute: vi.fn() },
}));
vi.mock("./viewBridge", () => ({
  announceLayoutSize: vi.fn(),
  announceWindowFit: vi.fn(),
}));

import { DEFAULT_CAPABILITIES, Orientation, TURING_3_5_SIZE } from "../shared/display/panelDriver";
import { drawClock, ensureScene, prepareWebsiteScene, resizePreview } from "./scene";
import { canvas, ctx as previewCtx, previewWrapper, screenViewport } from "./elements";
import { sceneState } from "./sceneState";
import { state } from "./state";
import { announceLayoutSize, announceWindowFit } from "./viewBridge";
import { contentWidthFor } from "../shared/display/previewLayout";

/** The window the preview is shown in: a 1920 px wide screen and a window with a 16 px frame. */
const windowStub = { outerWidth: 1196, innerWidth: 1180, screen: { availWidth: 1920 } };
const setProperty = vi.fn();
const documentStub = {
  createElement: vi.fn(),
  documentElement: { style: { setProperty }, toggleAttribute: vi.fn() },
};

/**
 * A canvas element whose context is a recording fake.
 * @returns the fake canvas
 */
function fakeCanvas() {
  const context = makeContext();
  return { width: 0, height: 0, getContext: vi.fn(() => context), context };
}

beforeEach(() => {
  vi.clearAllMocks();
  state.windowVisible = true;
  documentStub.createElement.mockImplementation(fakeCanvas);
  vi.stubGlobal("document", documentStub);
  vi.stubGlobal("window", windowStub);
  Object.assign(windowStub, { outerWidth: 1196, innerWidth: 1180, screen: { availWidth: 1920 } });
  Object.assign(screenViewport.style, { width: "", height: "" });
  Object.assign(canvas, { width: 320, height: 480 });
  Object.assign(state, {
    screenMode: "test",
    currentOrientation: Orientation.PORTRAIT,
    displaySize: TURING_3_5_SIZE,
    capabilities: DEFAULT_CAPABILITIES,
  });
  Object.assign(sceneState, {
    background: null,
    canvas: null,
    context: null,
    viewFrameDrawn: true,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("resizePreview", () => {
  it("announces the frame size the cards are rendered at, even when the preview is scaled down", () => {
    resizePreview(600, 1024);
    expect(announceLayoutSize).toHaveBeenCalledWith(600, 1024, false);
  });

  it("shows the native size 1:1 up to the 5 inch panel", () => {
    resizePreview(320, 480);
    expect(screenViewport.style.width).toBe("320px");
    expect(screenViewport.style.height).toBe("480px");
    expect(previewWrapper.style.transform).toBe("none");
    resizePreview(800, 480);
    expect(screenViewport.style.width).toBe("800px");
    expect(previewWrapper.style.transform).toBe("none");
  });

  it("resizes the canvas only when the frame size changed", () => {
    resizePreview(480, 320);
    expect(canvas.width).toBe(480);
    expect(canvas.height).toBe(320);
    expect(canvas.style.width).toBe("480px");
  });

  it("shows a round display round, and the next one with corners again", () => {
    state.capabilities = { ...DEFAULT_CAPABILITIES, round: true };
    resizePreview(480, 480);
    expect(screenViewport.toggleAttribute).toHaveBeenLastCalledWith("data-round", true);
    // The forms and the card views are told, too.
    const page = documentStub.documentElement.toggleAttribute;
    expect(page).toHaveBeenLastCalledWith("data-round-display", true);
    expect(announceLayoutSize).toHaveBeenLastCalledWith(480, 480, true);
    state.capabilities = DEFAULT_CAPABILITIES;
    resizePreview(480, 480);
    expect(screenViewport.toggleAttribute).toHaveBeenLastCalledWith("data-round", false);
    expect(page).toHaveBeenLastCalledWith("data-round-display", false);
    expect(announceLayoutSize).toHaveBeenLastCalledWith(480, 480, false);
  });

  it("leaves room for the window's frame on a screen that is just wide enough for the picture", () => {
    windowStub.screen = { availWidth: contentWidthFor(800) + 8 };
    resizePreview(800, 480);
    expect(screenViewport.style.width).not.toBe("800px");
  });

  it("shows the 7 inch panel at half size", () => {
    resizePreview(600, 1024);
    expect(screenViewport.style.width).toBe("300px");
    expect(screenViewport.style.height).toBe("512px");
    expect(previewWrapper.style.transform).toBe("scale(0.5)");
  });

  it("takes a smaller scale when the screen cannot hold the window of the bigger one", () => {
    windowStub.screen.availWidth = 1400;
    resizePreview(800, 480);
    expect(screenViewport.style.width).toBe("400px");
    expect(previewWrapper.style.transform).toBe("scale(0.5)");
  });

  it("does not count a window frame that is negative", () => {
    // A window that reports no size (minimized) must not make the screen look wider than it is.
    Object.assign(windowStub, { outerWidth: 0, innerWidth: 100 });
    windowStub.screen.availWidth = 1400;
    resizePreview(800, 480);
    expect(screenViewport.style.width).toBe("400px");
  });

  it("brings a size without a whole-number scale under the limit, too", () => {
    resizePreview(1001, 999);
    expect(screenViewport.style.width).toBe("500.5px");
    expect(previewWrapper.style.transform).toBe("scale(0.5)");
  });

  it("makes room for the box on the page and asks the window to follow it", () => {
    resizePreview(800, 480);
    expect(setProperty).toHaveBeenCalledWith("--preview-w", "800px");
    expect(announceWindowFit).toHaveBeenCalledWith(contentWidthFor(800));
  });

  it("asks for the scaled box, not for the frame", () => {
    resizePreview(1024, 600);
    expect(setProperty).toHaveBeenCalledWith("--preview-w", "512px");
    expect(announceWindowFit).toHaveBeenCalledWith(contentWidthFor(512));
  });

  it("asks only when the box changed, not with every drawn frame", () => {
    resizePreview(800, 480);
    resizePreview(800, 480);
    expect(announceWindowFit).toHaveBeenCalledTimes(1);
    resizePreview(480, 800);
    expect(announceWindowFit).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["width", 480, 320, 320, 320],
    ["height", 480, 320, 480, 480],
  ])("asks when only the box %s changes", (_name, w1, h1, w2, h2) => {
    resizePreview(w1, h1);
    resizePreview(w2, h2);
    expect(announceWindowFit).toHaveBeenCalledTimes(2);
  });
});

describe("prepareWebsiteScene", () => {
  it("builds a black placeholder scene and shows it in the preview", () => {
    prepareWebsiteScene();
    expect(sceneState.background).toBeNull();
    expect(sceneState.viewFrameDrawn).toBe(false);
    expect(sceneState.canvas).toMatchObject({ width: 320, height: 480 });
    expect(sceneState.context?.fillRect).toHaveBeenCalledWith(0, 0, 320, 480);
    expect(previewCtx.drawImage).toHaveBeenCalledTimes(1);
  });

  it("reuses an existing scene canvas and skips the preview while nobody can see the window", () => {
    const existing = fakeCanvas();
    sceneState.canvas = existing as never;
    state.windowVisible = false;
    prepareWebsiteScene();
    expect(documentStub.createElement).not.toHaveBeenCalled();
    expect(sceneState.canvas).toBe(existing);
    expect(previewCtx.drawImage).not.toHaveBeenCalled();
  });
});

describe("ensureScene", () => {
  it("builds the test background once and reuses it", () => {
    expect(ensureScene()).toBe(true);
    const background = sceneState.background;
    expect(background).toMatchObject({ width: 320, height: 480 });
    expect(sceneState.context?.drawImage).toHaveBeenCalledWith(background, 0, 0);
    expect(ensureScene()).toBe(false);
    expect(sceneState.background).toBe(background);
  });

  it("rebuilds the background in place when the orientation changes", () => {
    ensureScene();
    const background = sceneState.background;
    const scene = sceneState.canvas;
    state.currentOrientation = Orientation.LANDSCAPE;
    expect(ensureScene()).toBe(true);
    expect(sceneState.background).toBe(background);
    expect(sceneState.canvas).toBe(scene);
    expect(sceneState.background).toMatchObject({ width: 480, height: 320 });
  });

  it("draws one swatch per colour with its letter", () => {
    ensureScene();
    const context = (sceneState.background as unknown as ReturnType<typeof fakeCanvas>).context;
    const letters = context.fillText.mock.calls.map((call) => call[0]);
    expect(letters).toEqual(expect.arrayContaining(["R", "G", "B", "Y", "C", "M", "W"]));
  });
});

describe("drawClock", () => {
  it("does nothing before the scene exists", () => {
    drawClock();
    expect(previewCtx.drawImage).not.toHaveBeenCalled();
  });

  it("restores the background, draws the time and updates the preview", () => {
    ensureScene();
    vi.setSystemTime(new Date(2026, 0, 1, 12, 34, 56));
    drawClock();
    const scene = sceneState.context as unknown as ReturnType<typeof makeContext>;
    expect(scene.drawImage).toHaveBeenCalledTimes(2);
    expect(scene.fillText).toHaveBeenLastCalledWith("12:34:56", 160, 240);
    expect(previewCtx.drawImage).toHaveBeenCalledTimes(1);
  });

  it("skips the preview while nobody can see the window", () => {
    ensureScene();
    state.windowVisible = false;
    drawClock();
    expect(previewCtx.drawImage).not.toHaveBeenCalled();
  });
});

/** One recorded call on a fake 2D context, with a snapshot of the context properties at that moment. */
interface RecordedCall {
  name: string;
  args: unknown[];
  props: Record<string, unknown>;
}

/**
 * A 2D context that records every method call together with the property values (fillStyle, font, ...) in force then.
 * @returns the recorded calls, the current properties and the context itself
 */
function recordingContext() {
  const calls: RecordedCall[] = [];
  const props: Record<string, unknown> = {};
  const context = new Proxy(
    {},
    {
      get: (_target, name) => {
        if (typeof name !== "string") return undefined;
        if (name in props) return props[name];
        return (...args: unknown[]): void => {
          calls.push({ name, args, props: { ...props } });
        };
      },
      set: (_target, name, value) => {
        if (typeof name === "string") props[name] = value;
        return true;
      },
    },
  );
  return { calls, props, context };
}

/**
 * A canvas element whose context records every call.
 * @returns the fake canvas with its recorded calls and properties
 */
function recordingCanvas() {
  const recorded = recordingContext();
  return {
    width: 0,
    height: 0,
    getContext: vi.fn(() => recorded.context),
    calls: recorded.calls,
    props: recorded.props,
  };
}

/**
 * Select the recorded calls of one method.
 * @param canvasOrCalls the recorded calls
 * @param name the method name
 * @returns the calls of that method
 */
function callsOf(canvasOrCalls: RecordedCall[], name: string): RecordedCall[] {
  return canvasOrCalls.filter((call) => call.name === name);
}

/**
 * Make document.createElement hand out recording canvases and remember them.
 * @returns the canvases created so far, in creation order
 */
function trackCreatedCanvases() {
  const created: Array<ReturnType<typeof recordingCanvas>> = [];
  documentStub.createElement.mockImplementation(() => {
    const created1 = recordingCanvas();
    created.push(created1);
    return created1;
  });
  return created;
}

describe("resizePreview details", () => {
  it("assigns the canvas size only when it changed", () => {
    const sets: Array<[string, number]> = [];
    let width = 320;
    let height = 480;
    Object.defineProperty(canvas, "width", {
      configurable: true,
      get: () => width,
      set: (value: number) => {
        sets.push(["width", value]);
        width = value;
      },
    });
    Object.defineProperty(canvas, "height", {
      configurable: true,
      get: () => height,
      set: (value: number) => {
        sets.push(["height", value]);
        height = value;
      },
    });
    try {
      resizePreview(320, 480);
      expect(sets).toEqual([]);
      resizePreview(480, 320);
      expect(sets).toEqual([
        ["width", 480],
        ["height", 320],
      ]);
    } finally {
      for (const [key, value] of [
        ["width", width],
        ["height", height],
      ] as const) {
        Object.defineProperty(canvas, key, { configurable: true, enumerable: true, writable: true, value });
      }
    }
  });

  it("pins every preview box to the frame size in pixels", () => {
    resizePreview(320, 480);
    expect(canvas.style.width).toBe("320px");
    expect(canvas.style.height).toBe("480px");
    expect(previewWrapper.style.width).toBe("320px");
    expect(previewWrapper.style.height).toBe("480px");
  });

  it("scales both viewport sides and anchors the scaling at the top left", () => {
    resizePreview(600, 1024);
    expect(screenViewport.style.height).toBe("512px");
    expect(previewWrapper.style.transformOrigin).toBe("top left");
  });
});

describe("prepareWebsiteScene details", () => {
  it("sizes the preview for the current orientation", () => {
    state.currentOrientation = Orientation.LANDSCAPE;
    canvas.width = 100;
    screenViewport.style.width = "";
    prepareWebsiteScene();
    expect(canvas.width).toBe(480);
    expect(screenViewport.style.width).toBe("480px");
  });

  it("creates a black canvas with a 2D context that is read back often", () => {
    const created = trackCreatedCanvases();
    prepareWebsiteScene();
    expect(documentStub.createElement).toHaveBeenCalledWith("canvas");
    expect(created.length).toBe(1);
    expect(created[0]?.getContext).toHaveBeenCalledWith("2d", { willReadFrequently: true });
    const fill = callsOf(created[0]?.calls ?? [], "fillRect");
    expect(fill.length).toBe(1);
    expect(fill[0]?.args).toEqual([0, 0, 320, 480]);
    expect(fill[0]?.props["fillStyle"]).toBe("#000000");
  });
});

describe("ensureScene details", () => {
  it("sizes the preview for the current orientation", () => {
    state.currentOrientation = Orientation.LANDSCAPE;
    canvas.width = 100;
    screenViewport.style.width = "";
    ensureScene();
    expect(canvas.width).toBe(480);
    expect(screenViewport.style.width).toBe("480px");
  });

  it.each([
    ["width", { width: 100, height: 480 }],
    ["height", { width: 320, height: 100 }],
  ])("rebuilds a background whose %s differs", (_name, size) => {
    const existing = recordingCanvas();
    Object.assign(existing, size);
    sceneState.background = existing as never;
    expect(ensureScene()).toBe(true);
    expect(sceneState.background).toBe(existing);
    expect(existing.width).toBe(320);
    expect(existing.height).toBe(480);
  });

  it("creates two canvases of type canvas with 2D contexts configured for their use", () => {
    const created = trackCreatedCanvases();
    ensureScene();
    expect(documentStub.createElement).toHaveBeenNthCalledWith(1, "canvas");
    expect(documentStub.createElement).toHaveBeenNthCalledWith(2, "canvas");
    expect(created.length).toBe(2);
    expect(created[0]?.getContext).toHaveBeenCalledWith("2d", { willReadFrequently: false });
    expect(created[1]?.getContext).toHaveBeenCalledWith("2d", { willReadFrequently: true });
  });

  it("paints a black base before anything else", () => {
    const created = trackCreatedCanvases();
    ensureScene();
    const first = created[0]?.calls[0];
    expect(first?.name).toBe("fillRect");
    expect(first?.args).toEqual([0, 0, 320, 480]);
    expect(first?.props["fillStyle"]).toBe("#000000");
  });

  it("draws a grid line every 20 pixels inside the frame, offset by half a pixel", () => {
    const created = trackCreatedCanvases();
    ensureScene();
    const calls = created[0]?.calls ?? [];
    const names = calls.map((call) => call.name);
    expect(names).toContain("beginPath");
    expect(names).toContain("stroke");
    expect(names.indexOf("beginPath")).toBeLessThan(names.indexOf("moveTo"));
    expect(names.indexOf("stroke")).toBeGreaterThan(names.lastIndexOf("lineTo"));
    expect(callsOf(calls, "stroke")[0]?.props["strokeStyle"]).toBe("#333333");
    const move = callsOf(calls, "moveTo").map((call) => call.args);
    const line = callsOf(calls, "lineTo").map((call) => call.args);
    const vertical = Array.from({ length: 15 }, (_, i) => (i + 1) * 20 + 0.5);
    const horizontal = Array.from({ length: 23 }, (_, i) => (i + 1) * 20 + 0.5);
    expect(move).toEqual([...vertical.map((x) => [x, 0]), ...horizontal.map((y) => [0, y])]);
    expect(line).toEqual([...vertical.map((x) => [x, 480]), ...horizontal.map((y) => [320, y])]);
  });

  it("writes the rulers every 40 pixels: left, right and along the top", () => {
    const created = trackCreatedCanvases();
    ensureScene();
    const texts = callsOf(created[0]?.calls ?? [], "fillText");
    const rulers = texts.filter((call) => call.props["font"] === "10px monospace");
    const rows = Array.from({ length: 12 }, (_, i) => i * 40);
    const columns = [40, 80, 120, 160, 200, 240, 280];
    expect(
      rulers.map((call) => ({
        text: call.args[0],
        x: call.args[1],
        y: call.args[2],
        align: call.props["textAlign"],
      })),
    ).toEqual([
      ...rows.map((y) => ({ text: String(y), x: 2, y: y + 1, align: "left" })),
      ...rows.map((y) => ({ text: String(y), x: 318, y: y + 1, align: "right" })),
      ...columns.map((x) => ({ text: String(x), x, y: 26, align: "center" })),
    ]);
    for (const call of rulers) {
      expect(call.props["fillStyle"]).toBe("#c8c8d0");
      expect(call.props["textBaseline"]).toBe("top");
    }
  });

  it("centres seven colour swatches with their black letter at the lower part of the frame", () => {
    const created = trackCreatedCanvases();
    ensureScene();
    const calls = created[0]?.calls ?? [];
    const colours = ["#ff4d4d", "#4dff4d", "#4d4dff", "#ffff4d", "#4dffff", "#ff4dff", "#ffffff"];
    const letters = ["R", "G", "B", "Y", "C", "M", "W"];
    const swatchRects = callsOf(calls, "fillRect").slice(1);
    expect(swatchRects.map((call) => [call.args, call.props["fillStyle"]])).toEqual(
      colours.map((colour, i) => [[22 + i * 40, 374, 36, 36], colour]),
    );
    const swatchTexts = callsOf(calls, "fillText").filter((call) => call.props["font"] === "11px monospace");
    expect(
      swatchTexts.map((call) => [
        call.args,
        call.props["fillStyle"],
        call.props["textAlign"],
        call.props["textBaseline"],
      ]),
    ).toEqual(letters.map((letter, i) => [[letter, 22 + i * 40 + 18, 392], "#000000", "center", "middle"]));
    expect(created[0]?.props["textBaseline"]).toBe("top");
  });
});

describe("drawClock details", () => {
  it.each([
    ["scene canvas", { canvas: null }],
    ["scene context", { context: null }],
    ["background", { background: null }],
  ])("draws nothing when the %s is missing", (_name, missing) => {
    const created = trackCreatedCanvases();
    ensureScene();
    vi.mocked(previewCtx.drawImage).mockClear();
    const sceneCalls = created[1]?.calls ?? [];
    sceneCalls.length = 0;
    Object.assign(sceneState, missing);
    drawClock();
    expect(sceneCalls.length).toBe(0);
    expect(previewCtx.drawImage).not.toHaveBeenCalled();
  });

  it("restores the background strip behind the clock and writes the time in gold", () => {
    const created = trackCreatedCanvases();
    ensureScene();
    const background = sceneState.background;
    vi.setSystemTime(new Date(2026, 0, 1, 12, 34, 56));
    const sceneCalls = created[1]?.calls ?? [];
    sceneCalls.length = 0;
    drawClock();
    const restore = callsOf(sceneCalls, "drawImage");
    expect(restore.length).toBe(1);
    expect(restore[0]?.args).toEqual([background, 90, 220, 140, 40, 90, 220, 140, 40]);
    const text = callsOf(sceneCalls, "fillText");
    expect(text.length).toBe(1);
    expect(text[0]?.args).toEqual(["12:34:56", 160, 240]);
    expect(text[0]?.props["fillStyle"]).toBe("#ffd700");
    expect(text[0]?.props["font"]).toBe("bold 26px monospace");
    expect(text[0]?.props["textAlign"]).toBe("center");
    expect(text[0]?.props["textBaseline"]).toBe("middle");
  });
});
