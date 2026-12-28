import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SETUP_ANSWER_MS,
  SETUP_GONE_MS,
  SETUP_IDLE_MS,
  SetupInputSchema,
  WebsiteSetup,
} from "./websiteSetup";
import type { RemoteState, SetupInput, WebsiteRemote, WebsiteSetupOptions } from "./websiteSetup";

const ENTER: SetupInput = { type: "key", key: "Enter" };
const PICTURE = new Uint8Array([1]);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** @returns a setup over a fake webpage */
function make() {
  const remote = {
    picture: vi.fn<WebsiteRemote["picture"]>(async () => PICTURE),
    input: vi.fn<WebsiteRemote["input"]>(async () => undefined),
    scrollPosition: vi.fn<WebsiteRemote["scrollPosition"]>(async () => ({ x: 1, y: 2 })),
  };
  const shown: { remote: RemoteState } = { remote };
  const holdRotation = vi.fn();
  const leave = vi.fn<WebsiteSetupOptions["leave"]>(async () => undefined);
  let ids = 0;
  const setup = new WebsiteSetup({
    remote: () => shown.remote,
    holdRotation,
    leave,
    newId: () => `id-${++ids}`,
  });
  return { setup, remote, shown, holdRotation, leave };
}

/** @returns a setup that was opened, and its id */
function opened() {
  const parts = make();
  const answer = parts.setup.open();
  if (typeof answer !== "object") throw new Error(answer);
  return { ...parts, id: answer.id };
}

describe("WebsiteSetup", () => {
  it("shows the webpage and enters into it while the rotation waits", async () => {
    const { setup, remote, holdRotation, id } = opened();
    expect(holdRotation.mock.calls).toEqual([[true]]);
    expect(await setup.look(id)).toBe(PICTURE);
    expect(await setup.input(id, 1, ENTER)).toBe(true);
    expect(remote.input).toHaveBeenCalledWith(ENTER);
  });

  it("enters an input once that is sent again, and answers when it is entered", async () => {
    const { setup, remote, id } = opened();
    let done!: () => void;
    remote.input.mockReturnValueOnce(new Promise<void>((resolve) => (done = resolve)));
    const settled = vi.fn();
    void setup.input(id, 1, ENTER);
    void setup.input(id, 1, ENTER).then(settled);
    await vi.advanceTimersByTimeAsync(0);
    expect(remote.input).toHaveBeenCalledTimes(1);
    expect(settled).not.toHaveBeenCalled();
    done();
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toHaveBeenCalledWith(true);
    await setup.input(id, 2, ENTER);
    expect(remote.input).toHaveBeenCalledTimes(2);
    // The next setup counts from the start.
    await setup.close(id);
    setup.open();
    await setup.input("id-2", 1, ENTER);
    expect(remote.input).toHaveBeenCalledTimes(3);
  });

  it("begins only for a webpage on the display, and one at a time", () => {
    const { setup, shown, holdRotation } = make();
    shown.remote = null;
    expect(setup.open()).toBe("notShown");
    shown.remote = "loading";
    expect(setup.open()).toBe("notShown");
    expect(holdRotation).not.toHaveBeenCalled();
    shown.remote = make().remote;
    expect(setup.open()).toEqual({ id: "id-1" });
    expect(setup.open()).toBe("busy");
  });

  it("keeps the scroll position at the end and lets the next one begin", async () => {
    const { setup, leave, holdRotation, id } = opened();
    expect(await setup.close(id)).toBe(true);
    expect(leave.mock.calls).toEqual([[{ x: 1, y: 2 }]]);
    expect(holdRotation).toHaveBeenLastCalledWith(false);
    expect(await setup.close(id)).toBe(false);
    expect(await setup.look(id)).toBe("ended");
    expect(await setup.input(id, 1, ENTER)).toBe(false);
    expect(leave).toHaveBeenCalledTimes(1);
    expect(setup.open()).toEqual({ id: "id-2" });
    expect(await setup.look("id-2")).toBe(PICTURE);
    // The timer of the first one is over.
    await vi.advanceTimersByTimeAsync(SETUP_GONE_MS - 1);
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it("takes nobody in while the webpage is loaded again", async () => {
    const { setup, leave, id } = opened();
    let loaded!: () => void;
    leave.mockReturnValue(new Promise<void>((resolve) => (loaded = resolve)));
    const closing = setup.close(id);
    await vi.advanceTimersByTimeAsync(0);
    expect(setup.open()).toBe("busy");
    expect(await setup.look(id)).toBe("ended");
    // Nobody looks at it any more, and it still ends only once.
    await vi.advanceTimersByTimeAsync(SETUP_GONE_MS);
    expect(leave).toHaveBeenCalledTimes(1);
    loaded();
    await closing;
    expect(setup.open()).toEqual({ id: "id-2" });
  });

  it("refuses an id that is not its own", async () => {
    const { setup, remote } = opened();
    expect(await setup.look("other")).toBe("ended");
    expect(await setup.input("other", 1, ENTER)).toBe(false);
    expect(await setup.close("other")).toBe(false);
    expect(remote.picture).not.toHaveBeenCalled();
    expect(remote.input).not.toHaveBeenCalled();
    expect(setup.open()).toBe("busy");
  });

  it("ends when nobody looks any more", async () => {
    const { setup, leave, id } = opened();
    await vi.advanceTimersByTimeAsync(SETUP_GONE_MS - 1);
    await setup.look(id);
    await vi.advanceTimersByTimeAsync(SETUP_GONE_MS - 1);
    await setup.input(id, 1, ENTER);
    await vi.advanceTimersByTimeAsync(SETUP_GONE_MS - 1);
    expect(leave).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(leave).toHaveBeenCalledTimes(1);
    expect(setup.open()).toEqual({ id: "id-2" });
  });

  it("ends when nothing is entered for a while, although somebody looks", async () => {
    const { setup, leave, id } = opened();
    /**
     * Look every ten seconds.
     * @param ms for how long
     * @returns the last answer
     */
    const watch = async (ms: number) => {
      let last: Awaited<ReturnType<WebsiteSetup["look"]>> = null;
      for (let passed = 0; passed < ms; passed += 10_000) {
        await vi.advanceTimersByTimeAsync(10_000);
        last = await setup.look(id);
      }
      return last;
    };
    expect(await watch(SETUP_IDLE_MS - 10_000)).toBe(PICTURE);
    await setup.input(id, 1, ENTER);
    expect(await watch(SETUP_IDLE_MS - 10_000)).toBe(PICTURE);
    expect(leave).not.toHaveBeenCalled();
    expect(await watch(10_000)).toBe("ended");
    await vi.advanceTimersByTimeAsync(0);
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it("is over once something else is on the display, and keeps nothing", async () => {
    const { setup, shown, leave, holdRotation, id } = opened();
    const { remote } = shown;
    shown.remote = null;
    expect(await setup.look(id)).toBe("ended");
    expect(vi.getTimerCount()).toBe(0);
    expect(holdRotation).toHaveBeenLastCalledWith(false);
    shown.remote = remote;
    expect(setup.open()).toEqual({ id: "id-2" });
    shown.remote = null;
    await vi.advanceTimersByTimeAsync(SETUP_GONE_MS);
    expect(leave).not.toHaveBeenCalled();
    shown.remote = remote;
    expect(setup.open()).toEqual({ id: "id-3" });
  });

  it("goes on while the webpage is loaded again, and lets nobody else begin", async () => {
    const { setup, shown, remote, leave, id } = opened();
    shown.remote = "loading";
    expect(await setup.look(id)).toBeNull();
    expect(await setup.input(id, 1, ENTER)).toBe(true);
    expect(setup.open()).toBe("busy");
    shown.remote = remote;
    expect(remote.input).not.toHaveBeenCalled();
    expect(await setup.look(id)).toBe(PICTURE);
    shown.remote = "loading";
    expect(await setup.close(id)).toBe(true);
    expect(leave).not.toHaveBeenCalled();
    shown.remote = remote;
    expect(setup.open()).toEqual({ id: "id-2" });
  });

  it("does not take away a source that was picked while the setup ends", async () => {
    const { setup, shown, remote, leave, holdRotation, id } = opened();
    remote.scrollPosition.mockImplementation(async () => {
      shown.remote = "loading";
      return { x: 1, y: 2 };
    });
    expect(await setup.close(id)).toBe(true);
    expect(leave).not.toHaveBeenCalled();
    expect(holdRotation).toHaveBeenLastCalledWith(false);
  });

  it("does not wait for a webpage that hangs, and goes on after one that fails", async () => {
    const { setup, remote, leave, id } = opened();
    remote.input.mockReturnValue(new Promise(() => undefined));
    const entering = setup.input(id, 1, ENTER);
    const settled = vi.fn();
    void entering.then(settled);
    await vi.advanceTimersByTimeAsync(SETUP_ANSWER_MS - 1);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalledWith(true);
    remote.picture.mockRejectedValue(new Error("closed"));
    expect(await setup.look(id)).toBeNull();
    remote.scrollPosition.mockRejectedValue(new Error("closed"));
    await setup.close(id);
    expect(leave).toHaveBeenCalledWith(null);
  });

  it("leaves no timer behind", async () => {
    const { setup, id } = opened();
    await setup.look(id);
    expect(vi.getTimerCount()).toBe(1);
    await setup.close(id);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("lets the next one begin also when the webpage could not be loaded again", async () => {
    const { setup, leave, id } = opened();
    leave.mockRejectedValue(new Error("no address"));
    expect(await setup.close(id)).toBe(true);
    expect(setup.open()).toEqual({ id: "id-2" });
  });
});

describe("SetupInputSchema", () => {
  it.each([
    { type: "text", text: "pässword 你好 🙂" },
    { type: "text", text: "x".repeat(1000) },
    { type: "click", x: 0, y: 10_000 },
    { type: "wheel", x: 1, y: 1, dx: -10_000, dy: 10_000 },
  ])("takes %j", (input) => {
    expect(SetupInputSchema.parse(input)).toEqual(input);
  });

  it.each([
    { type: "text", text: "x".repeat(1001) },
    { type: "text", text: "a\u0000b" },
    { type: "text", text: "tab\t" },
    { type: "click", x: 10_001, y: 0 },
    { type: "click", x: 0.5, y: 0 },
    { type: "wheel", x: 1, y: 1, dx: 0, dy: 10_001 },
    { type: "key", key: "Escape" },
    { type: "click", x: 1, y: 1, button: "right" },
  ])("refuses %j", (input) => {
    expect(SetupInputSchema.safeParse(input).success).toBe(false);
  });
});
