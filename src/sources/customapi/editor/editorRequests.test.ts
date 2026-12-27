import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { numberDisplay, pathOf, valuesSetup } from "../testData";
import { EditorSession } from "./dialogLogic";
import type { SaveResult } from "./dialogLogic";
import { editorRequests } from "./editorRequests";
import type { RequestParts } from "./editorRequests";

const SETUP = valuesSetup([{ label: "Power", path: pathOf("power"), display: numberDisplay("figure") }]);

beforeEach(() => vi.stubGlobal("document", { activeElement: null, body: null }));
afterEach(() => vi.unstubAllGlobals());

/** @returns as much of a button as the requests use */
const button = (): HTMLButtonElement => ({ disabled: false }) as HTMLButtonElement;

/** @returns the requests with a save that is answered by hand */
function setup() {
  const world = { typed: "", open: true };
  const pending: ((result: SaveResult) => void)[] = [];
  const session = new EditorSession("requests", SETUP);
  const buttons = { load: button(), save: button(), remove: button() };
  const saved = vi.fn();
  const loadSample = vi.fn(async () => "offline");
  const parts: RequestParts = {
    host: {
      loadSample,
      save: () => new Promise((resolve) => pending.push(resolve)),
      otherNames: () => [],
    },
    session,
    buttons,
    typedStamp: () => world.typed,
    isOpen: () => world.open,
    readTyped: () => world.typed || null,
    mustStay: () => false,
    focusName: vi.fn(),
    say: vi.fn(),
    tell: vi.fn(),
    tellSample: vi.fn(),
    showContradiction: vi.fn(),
    loaded: vi.fn(),
    saved,
  };
  const requests = editorRequests(parts);
  return {
    requests,
    world,
    session,
    buttons,
    saved,
    loadSample,
    answer: () => pending.shift()?.({ saved: true, problem: null }),
  };
}

describe("saving in the editor", () => {
  it("locks deleting while it runs and knows that closing loses nothing", async () => {
    const { requests, buttons, answer } = setup();
    const running = requests.saveAll();
    expect([buttons.save.disabled, buttons.remove.disabled, requests.isAllSent()]).toEqual([
      true,
      true,
      true,
    ]);
    answer();
    await running;
    expect([buttons.save.disabled, buttons.remove.disabled, requests.isAllSent()]).toEqual([
      false,
      false,
      false,
    ]);
  });

  it("tells what was typed while it ran, and does not load a sample with it", async () => {
    const { requests, world, saved, loadSample, answer } = setup();
    world.typed = "first";
    const running = requests.saveAll();
    world.typed = "second";
    expect(requests.isAllSent()).toBe(false);
    answer();
    await running;
    expect(saved).toHaveBeenCalledWith(false, true);
    expect(loadSample).not.toHaveBeenCalled();
  });

  it("forgets the kept changes when it is answered after the dialog was closed", async () => {
    const { requests, world, session, answer } = setup();
    session.change({ ...session.draft, title: "Roof" });
    const running = requests.saveAll();
    world.open = false;
    session.close();
    answer();
    await running;
    expect(new EditorSession("requests", SETUP).draft).toEqual(SETUP);
  });
});
