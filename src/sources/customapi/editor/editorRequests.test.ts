import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../shared/i18n/translate";
import { numberDisplay, pathOf, valuesSetup } from "../testData";
import { NO_CONNECTION } from "./connectionForm";
import { EditorSession } from "./dialogLogic";
import type { SaveResult } from "./dialogLogic";
import type { SampleAnswer } from "../sample";
import { editorRequests } from "./editorRequests";
import type { RequestParts } from "./editorRequests";

const SETUP = valuesSetup([{ label: "Power", path: pathOf("power"), display: numberDisplay("figure") }]);

beforeEach(() => vi.stubGlobal("document", { activeElement: null, body: null }));
afterEach(() => vi.unstubAllGlobals());

/** @returns as much of a button as the requests use */
const button = (): HTMLButtonElement => ({ disabled: false, focus: vi.fn() }) as unknown as HTMLButtonElement;

/**
 * The requests with a save that is answered by hand.
 * @param changes the parts that differ
 * @returns the requests and what they work with
 */
function setup(changes: Partial<RequestParts> = {}) {
  const world: { typed: string | undefined; open: boolean } = { typed: "", open: true };
  const pending: ((result: SaveResult) => void)[] = [];
  const session = new EditorSession("requests", SETUP);
  const buttons = { load: button(), save: button(), remove: button() };
  const saved = vi.fn();
  const loadSample = vi.fn(async (): Promise<SampleAnswer | string> => "offline");
  const parts: RequestParts = {
    host: {
      loadSample,
      save: () => new Promise((resolve) => pending.push(resolve)),
      otherNames: () => [],
    },
    session,
    buttons,
    typedStamp: () => world.typed ?? "",
    isOpen: () => world.open,
    readTyped: () => (world.typed === "" ? null : world.typed),
    mustStay: () => false,
    focusName: vi.fn(),
    say: vi.fn(),
    tell: vi.fn(),
    tellSample: vi.fn(),
    showContradiction: vi.fn(),
    loaded: vi.fn(),
    saved,
    ...changes,
  };
  const requests = editorRequests(parts);
  return {
    parts,
    requests,
    world,
    session,
    buttons,
    saved,
    loadSample,
    answer: (result: SaveResult = { saved: true, problem: null }) => pending.shift()?.(result),
  };
}

describe("saving in the editor", () => {
  it("does not save twice at once", async () => {
    const { requests, parts, answer } = setup();
    const first = requests.saveAll();
    await requests.saveAll();
    answer();
    await first;
    expect(parts.saved).toHaveBeenCalledOnce();
  });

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
    const { requests, world, session, saved, loadSample, answer } = setup();
    world.typed = "first";
    const running = requests.saveAll();
    world.typed = "second";
    expect(requests.isAllSent()).toBe(false);
    world.typed = "first";
    expect(requests.isAllSent()).toBe(true);
    session.change({ ...session.draft, title: "Roof" });
    expect(requests.isAllSent()).toBe(false);
    world.typed = "second";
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

  it("does not start with a number that cannot be used, or an unfinished address", async () => {
    const stuck = setup({ mustStay: () => true });
    await stuck.requests.saveAll();
    const unfinished = setup();
    unfinished.world.typed = undefined;
    await unfinished.requests.saveAll();
    expect([stuck.buttons.save.disabled, unfinished.buttons.save.disabled]).toEqual([false, false]);
  });

  it("goes to the name when it is missing or taken, and only then", async () => {
    const unnamed = setup();
    unnamed.session.change({ ...unnamed.session.draft, title: "" });
    await unnamed.requests.saveAll();
    expect(unnamed.parts.say).toHaveBeenCalledWith(expect.any(String), true);
    expect(unnamed.parts.focusName).toHaveBeenCalledOnce();
    const host = { ...unnamed.parts.host, otherNames: () => [SETUP.title] };
    const taken = setup({ host });
    await taken.requests.saveAll();
    expect(taken.parts.focusName).toHaveBeenCalledOnce();
    const empty = setup();
    empty.session.change({ ...empty.session.draft, cards: [{ type: "values", title: "", fields: [] }] });
    await empty.requests.saveAll();
    expect(empty.parts.say).toHaveBeenCalledWith(t("customapi.empty"), true);
    expect(empty.parts.focusName).not.toHaveBeenCalled();
  });

  it("goes to options that contradict each other", async () => {
    const { requests, session, parts } = setup();
    const display = numberDisplay("bar", { min: 80, max: 20 });
    session.change(valuesSetup([{ label: "Power", path: pathOf("power"), display }]));
    await requests.saveAll();
    expect(parts.showContradiction).toHaveBeenCalledOnce();
  });

  it("says why it is not saved", async () => {
    const { requests, buttons, parts, saved, answer } = setup();
    const running = requests.saveAll();
    answer({ saved: false, problem: "full" });
    await running;
    expect(parts.say).toHaveBeenLastCalledWith("full", true);
    expect([buttons.save.disabled, saved.mock.calls.length]).toEqual([false, 0]);
  });

  it("keeps the changes when it fails after the dialog was closed", async () => {
    const { requests, world, session, parts, answer } = setup();
    const running = requests.saveAll();
    const savedClosed = vi.spyOn(session, "savedClosed");
    world.open = false;
    answer({ saved: false, problem: "full" });
    await running;
    expect(savedClosed).not.toHaveBeenCalled();
    expect(parts.say).toHaveBeenLastCalledWith("");
  });

  it("tells that it is saved but not shown, and that empty sections were left out", async () => {
    const { requests, session, parts, saved, answer } = setup();
    session.change({ ...SETUP, cards: [...SETUP.cards, { type: "values", title: "", fields: [] }] });
    const first = requests.saveAll();
    answer();
    await first;
    expect(saved).toHaveBeenLastCalledWith(true, false);
    // Good news, and nothing new about the sample.
    expect(vi.mocked(parts.say).mock.lastCall).toEqual([t("customapi.savedWithoutEmpty")]);
    expect(parts.tellSample).not.toHaveBeenCalled();
    const second = requests.saveAll();
    answer({ saved: true, problem: "offline" });
    await second;
    const reason = t("customapi.savedNotShown", { reason: "offline" });
    expect(parts.say).toHaveBeenLastCalledWith(reason, true);
    expect(reason).toContain("offline");
  });

  it("loads a sample of a new address, and drops the one of the old address that is on its way", async () => {
    const { requests, world, parts, loadSample, answer } = setup();
    let arrive: (answer: SampleAnswer) => void = vi.fn();
    loadSample.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)));
    const loading = requests.loadSample();
    world.typed = "new";
    const running = requests.saveAll();
    answer();
    await running;
    expect(parts.tellSample).toHaveBeenCalledOnce();
    expect(loadSample).toHaveBeenLastCalledWith("new", []);
    arrive({
      ok: true,
      data: { power: 1 },
      format: "json",
      cut: false,
      partial: [],
      slow: [],
      host: "a.example",
    });
    await loading;
    expect(parts.loaded).not.toHaveBeenCalled();
  });
});

it("says what is wrong with a draft that is to be saved as a file", () => {
  const { requests, session, parts } = setup();
  expect(requests.checked()).toEqual(SETUP);
  session.change({ ...session.draft, title: "" });
  expect(requests.checked()).toBeNull();
  expect(parts.focusName).toHaveBeenCalledOnce();
  expect(setup({ mustStay: () => true }).requests.checked()).toBeNull();
});

it("frees the buttons when nobody waits for the sample any more", () => {
  const { requests, session, buttons } = setup();
  void requests.loadSample();
  expect(buttons.load.disabled).toBe(true);
  session.takeFile(SETUP, [], NO_CONNECTION, false);
  requests.release();
  expect(buttons.load.disabled).toBe(false);
});

describe("loading a sample in the editor", () => {
  it("remembers how the stored connection logs in, also when there is no sample", async () => {
    const { requests, session, loadSample } = setup();
    loadSample.mockResolvedValue({ ok: false, problem: "refused", status: 401, login: { type: "basic" } });
    await requests.loadSample();
    expect(session.storedLogin).toEqual({ type: "basic" });
  });

  it("lists the values of the answer", async () => {
    const { requests, session, parts, loadSample } = setup();
    loadSample.mockResolvedValue({
      ok: true,
      data: { power: 1 },
      format: "json",
      cut: false,
      partial: [],
      slow: [],
      host: "a.example",
    });
    await requests.loadSample();
    expect(session.sample?.data).toEqual({ power: 1 });
    expect([parts.tellSample, parts.loaded].map((each) => vi.mocked(each).mock.calls.length)).toEqual([1, 1]);
  });

  it("says why there is none", async () => {
    const { requests, parts, loadSample } = setup();
    await requests.loadSample();
    expect(parts.tell).toHaveBeenLastCalledWith("offline", true);
    loadSample.mockResolvedValue({ ok: false, problem: "server", status: 500 });
    await requests.loadSample();
    expect(parts.tell).toHaveBeenLastCalledWith(expect.stringContaining("500"), true);
    expect(parts.loaded).not.toHaveBeenCalled();
  });

  it("does not ask twice, nor with an unfinished address", async () => {
    const { requests, world, loadSample } = setup();
    world.typed = undefined;
    await requests.loadSample();
    expect(loadSample).not.toHaveBeenCalled();
    world.typed = "";
    await Promise.all([requests.loadSample(), requests.loadSample()]);
    expect(loadSample).toHaveBeenCalledOnce();
  });

  it.each([
    ["back to the button", true, 1],
    ["not back when the user went on elsewhere", false, 0],
  ])("gives the focus %s", async (_name, isLost, times) => {
    const body = {} as HTMLElement;
    const { requests, buttons } = setup();
    vi.stubGlobal("document", { activeElement: buttons.load, body });
    const running = requests.loadSample();
    vi.stubGlobal("document", { activeElement: isLost ? body : {}, body });
    await running;
    expect(buttons.load.focus).toHaveBeenCalledTimes(times);
  });

  it("gives the focus back to the button that had it", async () => {
    const body = {} as HTMLElement;
    const { requests, buttons, answer } = setup();
    vi.stubGlobal("document", { activeElement: buttons.save, body });
    const running = requests.saveAll();
    vi.stubGlobal("document", { activeElement: body, body });
    answer();
    await running;
    expect([buttons.save.focus, buttons.load.focus].map((each) => vi.mocked(each).mock.calls.length)).toEqual(
      [1, 0],
    );
  });
});

it("tells why a sample could not be asked for", async () => {
  const { requests, parts } = setup();
  await requests.loadSample();
  expect(parts.tell).toHaveBeenLastCalledWith("offline", true);
});
