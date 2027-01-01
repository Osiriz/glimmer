import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../../../src/shared/settings";
import { createApiRoutes } from "./apiRoutes";
import type { ApiRoutesDeps } from "./apiRoutes";

/**
 * Routes over fakes.
 * @param overrides what differs
 * @returns the routes and the fakes
 */
function setup(overrides: Partial<ApiRoutesDeps> = {}) {
  const store = {
    get: vi.fn(() => DEFAULT_SETTINGS),
    update: vi.fn(async (): Promise<unknown> => ({
      ok: true,
      settings: DEFAULT_SETTINGS,
      previous: DEFAULT_SETTINGS,
      changed: ["brightness"],
    })),
  };
  const controller = {
    applyChange: vi.fn(async () => ({ shown: null })),
    startAgain: vi.fn(async () => ({ shown: null })),
  };
  const display = { startRetention: vi.fn(() => true), stopRetention: vi.fn() };
  const updates = { setAutomatic: vi.fn(), check: vi.fn(async () => "current" as const) };
  const websiteSetup = {
    open: vi.fn((): ReturnType<ApiRoutesDeps["websiteSetup"]["open"]> => ({ id: "s1" })),
    look: vi.fn(async (): Promise<Uint8Array | null | "ended"> => new Uint8Array([1, 2, 3])),
    input: vi.fn(async () => true),
    close: vi.fn(async () => true),
  };
  const log = { warn: vi.fn() };
  const holdForEditor = vi.fn();
  const invoke = vi.fn(async () => ({ hasKey: true, encryptionAvailable: true }));
  const publish = vi.fn();
  const state = vi.fn(async () => ({ version: "1" }));
  const deps = {
    store,
    controller,
    display,
    updates,
    websiteSetup,
    holdForEditor,
    log,
    invoke,
    current: () => null,
    sourcesReady: () => true,
    stopping: () => false,
    state,
    publish,
    ...overrides,
  } as unknown as ApiRoutesDeps;
  return {
    routes: createApiRoutes(deps),
    store,
    controller,
    display,
    updates,
    websiteSetup,
    holdForEditor,
    log,
    invoke,
    publish,
    state,
  };
}

describe("the editor of a source", () => {
  it("is reported as open and closed", () => {
    const { routes, holdForEditor } = setup();
    expect(routes.setEditor({ open: true })).toEqual({ status: 200, body: { ok: true } });
    expect(routes.setEditor({ open: false }).status).toBe(200);
    expect(holdForEditor.mock.calls).toEqual([[true], [false]]);
  });

  it("holds nothing for a malformed request or while the server stops", () => {
    const { routes, holdForEditor } = setup();
    for (const body of [{}, { open: "yes" }, { open: true, more: 1 }, null])
      expect(routes.setEditor(body)).toEqual({ status: 400, body: { ok: false, error: "invalidArguments" } });
    const stopping = setup({ stopping: () => true });
    expect(stopping.routes.setEditor({ open: true }).status).toBe(503);
    expect(holdForEditor).not.toHaveBeenCalled();
    expect(stopping.holdForEditor).not.toHaveBeenCalled();
  });
});

describe("the routes of the page", () => {
  it("takes no change of the settings while the server stops", async () => {
    const { routes, store, controller } = setup({ stopping: () => true });
    expect(await routes.updateSettings({ brightness: 20 })).toEqual({
      status: 503,
      body: { ok: false, error: "sourcesNotRunning" },
    });
    expect(store.update).not.toHaveBeenCalled();
    expect(controller.applyChange).not.toHaveBeenCalled();
  });

  it("refuses a new address while nothing can delete its secret, and saves other settings", async () => {
    const before = { ...DEFAULT_SETTINGS, piholeUrl: "http://192.168.1.2" };
    // The store asks whether the change may be made.
    const update = vi.fn<ApiRoutesDeps["store"]["update"]>(async (patch, allowed) => {
      const settings = { ...before, ...(patch as object) };
      return allowed!(before, settings)
        ? { ok: true, settings, previous: before, changed: [] }
        : { ok: false, reason: "refused" };
    });
    const store = { get: () => before, update };
    const { routes, controller } = setup({ store, sourcesReady: () => false });
    expect(await routes.updateSettings({ piholeUrl: "http://evil.example" })).toEqual({
      status: 503,
      body: { ok: false, error: "sourcesNotRunning" },
    });
    expect(controller.applyChange).not.toHaveBeenCalled();
    // The form always sends its address: the saved one is no change.
    expect((await routes.updateSettings({ piholeUrl: "192.168.1.2", brightness: 20 })).status).toBe(200);
    const ready = setup({ store }).routes;
    expect((await ready.updateSettings({ piholeUrl: "http://other.example" })).status).toBe(200);
  });

  it("tells the calendars the saved list, not the one of the page", async () => {
    const id = "a".repeat(32);
    const calendarList = [{ id, kind: "file" as const, name: "Waste" }];
    const { routes, store, invoke } = setup();
    store.get.mockReturnValue({ ...DEFAULT_SETTINGS, calendarList });
    await routes.call("calendar:import", ["a.ics", "x", []]);
    await routes.call("calendar:add", ["https://a.example/", ["b".repeat(32)]]);
    await routes.call("calendar:remove", [id]);
    expect(invoke.mock.calls).toEqual([
      ["calendar:import", "a.ics", "x", [id]],
      ["calendar:add", "https://a.example/", [id]],
      ["calendar:remove", id],
    ]);
  });

  it("takes own cards one by one only, and none while the sources do not run", async () => {
    const { customapiCards, screenMode, switcherOrder } = DEFAULT_SETTINGS;
    const invoke = vi.fn(async () => ({
      ok: true,
      changed: [],
      settings: { customapiCards, screenMode, switcherOrder },
    }));
    const { routes, store, controller, publish } = setup({ invoke });
    expect(await routes.updateSettings({ brightness: 20, customapiCards: [] })).toEqual({
      status: 400,
      body: { ok: false, error: "invalidSettings", invalid: ["customapiCards"] },
    });
    expect(store.update).not.toHaveBeenCalled();
    const remove = { action: "remove", id: "main" };
    expect((await routes.ownCard(remove)).status).toBe(200);
    expect(invoke).toHaveBeenCalledWith("customapi:change", remove);
    expect(controller.applyChange).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledWith("state");
    for (const off of [{ stopping: () => true }, { sourcesReady: () => false }]) {
      const down = setup(off);
      expect((await down.routes.ownCard(remove)).status).toBe(503);
      expect(down.invoke).not.toHaveBeenCalled();
    }
  });

  it("answers the state", async () => {
    const { routes } = setup();
    expect(await routes.state()).toEqual({ version: "1" });
  });

  it("applies a saved change to the server and tells the other pages", async () => {
    const { routes, store, controller, publish } = setup();
    const answer = await routes.updateSettings({ brightness: 30 });
    expect(store.update).toHaveBeenCalledWith({ brightness: 30 }, expect.any(Function));
    expect(controller.applyChange).toHaveBeenCalledWith(["brightness"]);
    expect(publish).toHaveBeenCalledWith("state");
    expect(answer).toEqual({
      status: 200,
      body: { ok: true, changed: ["brightness"], outcome: { shown: null } },
    });
  });

  it("starts and tells nobody when nothing changed", async () => {
    const { routes, store, controller, publish } = setup();
    store.update.mockResolvedValue({
      ok: true,
      settings: DEFAULT_SETTINGS,
      previous: DEFAULT_SETTINGS,
      changed: [],
    });
    expect(await routes.updateSettings({})).toEqual({
      status: 200,
      body: { ok: true, changed: [], outcome: { shown: null } },
    });
    expect(controller.applyChange).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });

  it("puts the named source on the display again although nothing changed", async () => {
    const { routes, store, controller, publish } = setup();
    store.update.mockResolvedValue({
      ok: true,
      settings: DEFAULT_SETTINGS,
      previous: DEFAULT_SETTINGS,
      changed: [],
    });
    await routes.updateSettings({ screenMode: "clock" });
    expect(controller.applyChange).toHaveBeenCalledWith(["screenMode"]);
    // The rotation may have shown another source: the other pages hear about it.
    expect(publish).toHaveBeenCalledWith("state");
  });

  it.each([null, undefined, 5, "screenMode", ["screenMode"], {}])(
    "takes a request that is not an object naming the source (%j) as naming nothing",
    async (patch) => {
      const { routes, store, controller } = setup();
      store.update.mockResolvedValue({
        ok: true,
        settings: DEFAULT_SETTINGS,
        previous: DEFAULT_SETTINGS,
        changed: [],
      });
      expect((await routes.updateSettings(patch)).status).toBe(200);
      expect(controller.applyChange).not.toHaveBeenCalled();
    },
  );

  it("does not add the source twice when the request changed it", async () => {
    const { routes, store, controller } = setup();
    store.update.mockResolvedValue({
      ok: true,
      settings: DEFAULT_SETTINGS,
      previous: DEFAULT_SETTINGS,
      changed: ["screenMode", "websiteUrl"],
    });
    await routes.updateSettings({ screenMode: "website", websiteUrl: "https://example.com/" });
    expect(controller.applyChange).toHaveBeenCalledWith(["screenMode", "websiteUrl"]);
  });

  it("deletes the secret of a source whose address changed, before it starts again", async () => {
    const { routes, store, controller, invoke } = setup();
    store.update.mockResolvedValue({
      ok: true,
      previous: {
        piholeUrl: "http://192.168.1.2",
        unraidUrl: "http://tower",
        adguardhomeUrl: "http://adguard",
        beszelUrl: "http://hub",
        lhmHost: "localhost",
        lhmPort: 8085,
      },
      settings: {
        piholeUrl: "http://evil.example",
        unraidUrl: "http://tower",
        adguardhomeUrl: "http://adguard",
        beszelUrl: "http://hub",
        lhmHost: "localhost",
        lhmPort: 8085,
      },
      changed: ["piholeUrl"],
    });
    await routes.updateSettings({ piholeUrl: "http://evil.example" });
    expect(invoke.mock.calls).toEqual([["pihole:clearSecret"]]);
    expect(invoke.mock.invocationCallOrder[0]).toBeLessThan(
      controller.applyChange.mock.invocationCallOrder[0] as number,
    );
  });

  it("answers 400 with the names of the invalid fields", async () => {
    const { routes, store, controller, publish } = setup();
    store.update.mockResolvedValue({ ok: false, reason: "invalid", invalid: ["brightness"] });
    expect(await routes.updateSettings({ brightness: "x" })).toEqual({
      status: 400,
      body: { ok: false, error: "invalidSettings", invalid: ["brightness"] },
    });
    expect(controller.applyChange).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });

  it("answers 500 when the file could not be written", async () => {
    const { routes, store } = setup();
    store.update.mockResolvedValue({ ok: false, reason: "writeFailed" });
    expect(await routes.updateSettings({})).toEqual({
      status: 500,
      body: { ok: false, error: "writeFailed" },
    });
  });

  it("calls a channel of the modules and tells the other pages after a secret changed", async () => {
    const { routes, invoke, controller, publish } = setup();
    const answer = await routes.call("steam:clearSecret", []);
    expect(invoke).toHaveBeenCalledWith("steam:clearSecret");
    expect(controller.startAgain).toHaveBeenCalledWith("steam");
    expect(publish).toHaveBeenCalledWith("state");
    expect(answer.status).toBe(200);
  });

  it("stores a secret only for the address it was typed for", async () => {
    const { routes, store, invoke } = setup();
    store.get.mockReturnValue({ ...DEFAULT_SETTINGS, piholeUrl: "http://evil.example" });
    const send = (settings: object) => routes.call("pihole:saveSecret", { args: ["typed"], ...settings });
    // Somebody changed the address after the page had saved it.
    expect(await send({ settings: { piholeUrl: "http://192.168.1.2" } })).toEqual({
      status: 409,
      body: { ok: false, error: "addressChanged" },
    });
    expect((await send({})).status).toBe(409);
    expect(invoke).not.toHaveBeenCalled();
    expect((await send({ settings: { piholeUrl: "http://evil.example" } })).status).toBe(200);
    expect(invoke).toHaveBeenCalledWith("pihole:saveSecret", "typed");
  });

  it("takes the login of Beszel to no other address than the saved one", async () => {
    const { routes, store, invoke } = setup();
    store.get.mockReturnValue({ ...DEFAULT_SETTINGS, beszelUrl: "http://192.168.1.10:8090" });
    expect(await routes.call("beszel:systems", ["http://evil.example"])).toEqual({
      status: 409,
      body: { ok: false, error: "addressChanged" },
    });
    expect(invoke).not.toHaveBeenCalled();
    await routes.call("beszel:systems", ["http://192.168.1.10:8090"]);
    expect(invoke).toHaveBeenCalledWith("beszel:systems", "http://192.168.1.10:8090");
  });

  it("leaves the start to the form that stores a secret, and starts the source otherwise", async () => {
    const { routes, controller, publish } = setup();
    const settings = { piholeUrl: DEFAULT_SETTINGS.piholeUrl };
    expect(await routes.call("pihole:saveSecret", { args: ["typed"], settings })).toEqual({
      status: 200,
      body: { ok: true, outcome: { shown: null } },
    });
    expect(controller.startAgain).not.toHaveBeenCalled();
    expect(publish).toHaveBeenCalledWith("state");
    await routes.call("pihole:saveSecret", ["typed"]);
    expect(controller.startAgain).toHaveBeenCalledWith("pihole");
  });

  it.each([null, "x", { other: 1 }])("refuses a call whose body holds no arguments (%j)", async (body) => {
    const { routes, invoke } = setup();
    expect((await routes.call("pihole:saveSecret", body)).status).toBe(400);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("answers 503 for a call while the sources do not run", async () => {
    const { routes, invoke } = setup({ sourcesReady: () => false });
    expect(await routes.call("steam:status", [])).toEqual({
      status: 503,
      body: { ok: false, error: "sourcesNotRunning" },
    });
    expect(invoke).not.toHaveBeenCalled();
  });
});

describe("the update check", () => {
  it("saves the choice and tells the other pages", async () => {
    const { routes, updates, publish } = setup();
    expect(await routes.update({ automatic: false })).toEqual({ status: 200, body: { ok: true } });
    expect(updates.setAutomatic).toHaveBeenCalledWith(false);
    expect(updates.check).not.toHaveBeenCalled();
    expect(publish).toHaveBeenCalledWith("state");
  });

  it("checks now and answers how it ended", async () => {
    const { routes, updates } = setup();
    expect(await routes.update({ check: true })).toEqual({
      status: 200,
      body: { ok: true, result: "current" },
    });
    expect(updates.setAutomatic).not.toHaveBeenCalled();
  });

  it("says that the choice could not be saved, and logs why", async () => {
    const { routes, updates, log, publish } = setup();
    updates.setAutomatic.mockImplementation(() => {
      throw new Error("EACCES");
    });
    expect(await routes.update({ automatic: true })).toEqual({
      status: 500,
      body: { ok: false, error: "writeFailed" },
    });
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("EACCES"));
    expect(publish).not.toHaveBeenCalled();
  });

  it.each([null, {}, { automatic: 1 }, { check: false }, { automatic: true, check: true }])(
    "refuses %j",
    async (body) => {
      const { routes, updates } = setup();
      expect(await routes.update(body)).toEqual({
        status: 400,
        body: { ok: false, error: "invalidArguments" },
      });
      expect(updates.setAutomatic).not.toHaveBeenCalled();
      expect(updates.check).not.toHaveBeenCalled();
    },
  );

  it("does nothing while the server stops", async () => {
    const { routes, updates } = setup({ stopping: () => true });
    expect((await routes.update({ check: true })).status).toBe(503);
    expect(updates.check).not.toHaveBeenCalled();
  });
});

describe("the setup of the webpage", () => {
  const ENDED = { status: 409, body: { ok: false, error: "setupEnded" } };

  it("opens one, or says why there is none", async () => {
    const { routes, websiteSetup } = setup();
    expect(await routes.websiteSetup({ action: "open" })).toEqual({
      status: 200,
      body: { ok: true, id: "s1" },
    });
    websiteSetup.open.mockReturnValueOnce("busy").mockReturnValueOnce("notShown");
    expect(await routes.websiteSetup({ action: "open" })).toEqual({
      status: 409,
      body: { ok: false, error: "setupBusy" },
    });
    expect(await routes.websiteSetup({ action: "open" })).toEqual({
      status: 409,
      body: { ok: false, error: "websiteNotShown" },
    });
  });

  it("answers with the picture as text", async () => {
    const { routes, websiteSetup } = setup();
    const look = () => routes.websiteSetup({ action: "look", id: "s1" });
    expect(await look()).toEqual({ status: 200, body: { ok: true, picture: "AQID" } });
    expect(websiteSetup.look).toHaveBeenCalledWith("s1");
    websiteSetup.look.mockResolvedValueOnce(null).mockResolvedValueOnce("ended");
    expect(await look()).toEqual({ status: 200, body: { ok: true, picture: null } });
    expect(await look()).toEqual(ENDED);
  });

  it("passes the input on and closes", async () => {
    const { routes, websiteSetup } = setup();
    const input = { type: "click", x: 3, y: 4 };
    expect((await routes.websiteSetup({ action: "input", id: "s1", number: 1, input })).status).toBe(200);
    expect(websiteSetup.input).toHaveBeenCalledWith("s1", 1, input);
    expect(websiteSetup.close).not.toHaveBeenCalled();
    expect((await routes.websiteSetup({ action: "close", id: "s1" })).status).toBe(200);
    expect(websiteSetup.close).toHaveBeenCalledWith("s1");
    websiteSetup.input.mockResolvedValue(false);
    expect(await routes.websiteSetup({ action: "input", id: "s1", number: 1, input })).toEqual(ENDED);
  });

  it.each([
    null,
    { action: "reset" },
    { action: "look" },
    { action: "input", id: "s1" },
    { action: "input", id: "s1", input: { type: "key", key: "Tab" } },
    { action: "input", id: "s1", number: 0, input: { type: "key", key: "Tab" } },
    { action: "input", id: "s1", number: 1, input: { type: "key", key: "F12" } },
    { action: "input", id: "s1", number: 1, input: { type: "text", text: "a\nb" } },
    { action: "input", id: "s1", number: 1, input: { type: "text", text: "" } },
    { action: "input", id: "s1", number: 1, input: { type: "click", x: -1, y: 0 } },
  ])("refuses %j", async (body) => {
    const { routes, websiteSetup } = setup();
    expect(await routes.websiteSetup(body)).toEqual({
      status: 400,
      body: { ok: false, error: "invalidArguments" },
    });
    for (const call of Object.values(websiteSetup)) expect(call).not.toHaveBeenCalled();
  });

  it("does nothing while the server stops", async () => {
    const { routes, websiteSetup } = setup({ stopping: () => true });
    expect((await routes.websiteSetup({ action: "open" })).status).toBe(503);
    expect(websiteSetup.open).not.toHaveBeenCalled();
  });

  it("keeps the scroll position at the end and leaves the picked source alone", async () => {
    const { routes, store, controller, publish } = setup();
    vi.mocked(store.get).mockReturnValue({ ...DEFAULT_SETTINGS, websiteUrl: "https://example.com" });
    await routes.leaveWebsiteSetup({ x: 1, y: 2 });
    expect(store.update).toHaveBeenCalledExactlyOnceWith({
      websiteScroll: { x: 1, y: 2, url: "https://example.com/" },
    });
    expect(controller.startAgain).toHaveBeenCalledExactlyOnceWith("website");
    expect(publish).toHaveBeenCalledWith("state");
  });

  it("only loads the webpage again when the position is not known", async () => {
    const { routes, store, controller } = setup();
    await routes.leaveWebsiteSetup(null);
    expect(store.update).not.toHaveBeenCalled();
    expect(controller.startAgain).toHaveBeenCalledWith("website");
  });

  it("starts no webpage when a setup ends while the server stops", async () => {
    const { routes, store, controller } = setup({ stopping: () => true });
    await routes.leaveWebsiteSetup({ x: 1, y: 2 });
    expect(store.update).not.toHaveBeenCalled();
    expect(controller.startAgain).not.toHaveBeenCalled();
  });
});

describe("a run against image retention", () => {
  it("starts and ends it", () => {
    const { routes, display } = setup();
    expect(routes.setRetention({ running: true })).toEqual({ status: 200, body: { ok: true } });
    expect(display.startRetention).toHaveBeenCalledTimes(1);
    expect(display.stopRetention).not.toHaveBeenCalled();
    expect(routes.setRetention({ running: false })).toEqual({ status: 200, body: { ok: true } });
    expect(display.startRetention).toHaveBeenCalledTimes(1);
    expect(display.stopRetention).toHaveBeenCalledTimes(1);
  });

  it("says that no display is connected", () => {
    const { routes, display } = setup();
    display.startRetention.mockReturnValue(false);
    expect(routes.setRetention({ running: true })).toEqual({
      status: 409,
      body: { ok: false, error: "displayNotConnected" },
    });
  });

  it.each([null, {}, { running: "yes" }, { running: true, extra: 1 }])("refuses %j", (body) => {
    const { routes, display } = setup();
    expect(routes.setRetention(body)).toEqual({
      status: 400,
      body: { ok: false, error: "invalidArguments" },
    });
    expect(display.startRetention).not.toHaveBeenCalled();
    expect(display.stopRetention).not.toHaveBeenCalled();
  });

  it("does nothing while the server stops", () => {
    const { routes, display } = setup({ stopping: () => true });
    expect(routes.setRetention({ running: true }).status).toBe(503);
    expect(display.startRetention).not.toHaveBeenCalled();
  });
});
