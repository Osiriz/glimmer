import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaplayerCard } from "../model";
import {
  HEALTHY_AFTER_MS,
  LINGER_MS,
  MediaplayerService,
  RESUME_DELAY_MS,
  RETRY_BASE_MS,
  RETRY_MAX_MS,
  UNRESPONSIVE_AFTER_FAILURES,
} from "./service";
import type { WorkerLike } from "./service";
import { trackKey } from "./wire";
import type { WireSession } from "./wire";

// A worker the test drives by hand.
class FakeWorker implements WorkerLike {
  readonly listeners: Record<string, (value: never) => void> = {};
  terminated = 0;
  on(event: string, listener: (value: never) => void): this {
    this.listeners[event] = listener;
    return this;
  }
  terminate(): void {
    this.terminated += 1;
  }
  emit(event: "message" | "error" | "exit", value: unknown = 0): void {
    this.listeners[event]?.(value as never);
  }
}

const NOW = 1_800_000_000_000;
let clock = NOW;
let workers: FakeWorker[];
let createWorker: ReturnType<typeof vi.fn>;
let cards: MediaplayerCard[];
let playing: boolean[];
const log = { info: vi.fn(), notice: vi.fn(), warn: vi.fn() };

/**
 * A wire session with sensible defaults.
 * @param overrides what differs
 * @returns the session
 */
function wire(overrides: Partial<WireSession> = {}): WireSession {
  return {
    appId: "Spotify.exe",
    title: "Midnight Horizon",
    artist: "Klangwerk",
    album: "Glass Frequencies",
    status: 4,
    position: 10,
    duration: 200,
    ...overrides,
  };
}

/**
 * Make a service on the fake environment.
 * @param platform the platform to run on
 * @returns the service
 */
function make(platform = "win32"): MediaplayerService {
  return new MediaplayerService({
    createWorker: createWorker as unknown as () => WorkerLike,
    platform,
    onCard: (card) => cards.push(card),
    onPlaying: (value) => playing.push(value),
    log,
    now: () => clock,
  });
}

/**
 * Report the sessions as the worker would.
 * @param worker the worker
 * @param sessions the sessions
 * @param current the current app
 */
function report(worker: FakeWorker, sessions: WireSession[], current = "Spotify.exe"): void {
  worker.emit("message", { type: "sessions", current, sessions });
}

/**
 * The last card.
 * @returns the card
 */
function last(): MediaplayerCard {
  return cards.at(-1)!;
}

beforeEach(() => {
  vi.useFakeTimers();
  clock = NOW;
  workers = [];
  cards = [];
  playing = [];
  log.info.mockClear();
  log.warn.mockClear();
  log.notice.mockClear();
  createWorker = vi.fn(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("start", () => {
  it("starts a worker and shows the track once it reports", () => {
    const service = make();
    service.start();
    expect(workers).toHaveLength(1);
    expect(cards).toHaveLength(0);
    report(workers[0]!, [wire()]);
    expect(last()).toMatchObject({
      kind: "player",
      title: "Midnight Horizon",
      status: "playing",
      asOfMs: NOW,
    });
  });

  it("shows the idle message when nothing plays", () => {
    make().start();
    report(workers[0]!, []);
    expect(last()).toMatchObject({ kind: "message", reason: "idle" });
  });

  it("says that the media controls do not exist away from Windows and starts no worker", () => {
    make("linux").start();
    expect(createWorker).not.toHaveBeenCalled();
    expect(last()).toMatchObject({ kind: "message", reason: "unsupported" });
  });

  it("says so when the library could not be started, and does not try again", () => {
    const service = make();
    service.start();
    workers[0]!.emit("message", { type: "fatal", code: "ERR_DLOPEN_FAILED", name: "Error" });
    expect(last()).toMatchObject({ reason: "unsupported" });
    expect(workers[0]!.terminated).toBe(1);
    service.stop();
    service.start();
    expect(createWorker).toHaveBeenCalledTimes(1);
    expect(cards).toHaveLength(2);
  });

  it("does not show the failure of the library while the mode is left, but remembers it", () => {
    const service = make();
    service.start();
    service.stop();
    workers[0]!.emit("message", { type: "fatal", code: "ERR_DLOPEN_FAILED", name: "Error" });
    expect(cards).toHaveLength(0);
    service.start();
    expect(last()).toMatchObject({ reason: "unsupported" });
  });

  it("ignores messages that do not fit", () => {
    make().start();
    workers[0]!.emit("message", { type: "bogus" });
    workers[0]!.emit("message", "garbage");
    expect(cards).toHaveLength(0);
  });

  it("builds the cover into a data URL of the right type and leaves out one that is no image", () => {
    make().start();
    const worker = workers[0]!;
    const session = wire();
    const key = trackKey(session.appId, session.title, session.artist, session.album);
    worker.emit("message", {
      type: "cover",
      appId: session.appId,
      key,
      bytes: new Uint8Array([0xff, 0xd8, 0xff, 0]),
    });
    report(worker, [session]);
    expect((last() as { cover: string }).cover).toBe("data:image/jpeg;base64,/9j/AA==");
    worker.emit("message", { type: "cover", appId: session.appId, key, bytes: new Uint8Array([1, 2, 3]) });
    report(worker, [wire({ position: 99 })]);
    expect((last() as { cover: string }).cover).toBe("");
  });

  it("encodes a cover once while the same cover stays on the track", () => {
    make().start();
    const worker = workers[0]!;
    const session = wire();
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0]);
    worker.emit("message", {
      type: "cover",
      appId: session.appId,
      key: trackKey(session.appId, session.title, session.artist, session.album),
      bytes,
    });
    const encode = vi.spyOn(Buffer, "from");
    try {
      report(worker, [session]);
      report(worker, [wire({ position: 99 })]);
      report(worker, [wire({ position: 100, status: 5 })]);
      expect(encode.mock.calls.filter(([source]) => source === bytes)).toHaveLength(1);
      expect((last() as { cover: string }).cover).toBe("data:image/jpeg;base64,/9j/AA==");
    } finally {
      encode.mockRestore();
    }
  });
});

describe("the clock", () => {
  it("is the system clock unless one is injected", () => {
    vi.setSystemTime(NOW + 777);
    const service = new MediaplayerService({
      createWorker: createWorker as unknown as () => WorkerLike,
      platform: "win32",
      onCard: (card) => cards.push(card),
      onPlaying: (value) => playing.push(value),
      log,
    });
    service.start();
    report(workers[0]!, [wire()]);
    expect(last()).toMatchObject({ asOfMs: NOW + 777 });
  });
});

describe("publishing", () => {
  it("does not publish a report that the running clock would work out itself", () => {
    make().start();
    const worker = workers[0]!;
    report(worker, [wire()]);
    clock = NOW + 10_000;
    report(worker, [wire({ position: 20 })]);
    expect(cards).toHaveLength(1);
  });

  it("publishes a seek, a pause and a new track", () => {
    make().start();
    const worker = workers[0]!;
    report(worker, [wire()]);
    clock = NOW + 1000;
    report(worker, [wire({ position: 150 })]);
    clock = NOW + 2000;
    report(worker, [wire({ position: 150, status: 5 })]);
    clock = NOW + 3000;
    report(worker, [wire({ position: 0, title: "Next" })]);
    expect(cards).toHaveLength(4);
  });

  it("publishes nothing while the mode is left, and the current card when it comes back", () => {
    const service = make();
    service.start();
    const worker = workers[0]!;
    report(worker, [wire()]);
    service.stop();
    clock = NOW + 5000;
    report(worker, [wire({ title: "Next", position: 0 })]);
    expect(cards).toHaveLength(1);
    service.start();
    expect(createWorker).toHaveBeenCalledTimes(1);
    expect(last()).toMatchObject({ title: "Next" });
  });

  it("publishes the card again after a restart of the mode even when it did not change", () => {
    const service = make();
    service.start();
    report(workers[0]!, [wire()]);
    service.stop();
    service.start();
    expect(cards).toHaveLength(2);
    expect(cards[1]).toEqual(cards[0]);
  });
});

describe("linger", () => {
  it("keeps the worker for LINGER_MS after stop and then ends it", () => {
    const service = make();
    service.start();
    service.stop();
    vi.advanceTimersByTime(LINGER_MS - 1);
    expect(workers[0]!.terminated).toBe(0);
    vi.advanceTimersByTime(1);
    expect(workers[0]!.terminated).toBe(1);
  });

  it("does not run out while the mode is shown again", () => {
    const service = make();
    service.start();
    service.stop();
    vi.advanceTimersByTime(LINGER_MS / 2);
    service.start();
    vi.advanceTimersByTime(LINGER_MS);
    expect(workers[0]!.terminated).toBe(0);
  });

  it("has nothing to keep when no worker runs", () => {
    const service = make("linux");
    service.start();
    service.stop();
    vi.advanceTimersByTime(LINGER_MS);
    expect(createWorker).not.toHaveBeenCalled();
  });

  it("also ends a pending restart of a worker that died meanwhile", () => {
    const service = make();
    service.start();
    service.stop();
    vi.advanceTimersByTime(LINGER_MS - 1);
    workers[0]!.emit("exit");
    vi.advanceTimersByTime(1);
    expect(workers[0]!.terminated).toBe(0);
    vi.advanceTimersByTime(RETRY_MAX_MS * 2);
    expect(createWorker).toHaveBeenCalledTimes(1);
  });

  it("starts a new worker after the old one was ended", () => {
    const service = make();
    service.start();
    service.stop();
    vi.advanceTimersByTime(LINGER_MS);
    service.start();
    expect(createWorker).toHaveBeenCalledTimes(2);
  });
});

describe("a worker that dies", () => {
  it("is started again after RETRY_BASE_MS, doubling up to RETRY_MAX_MS", () => {
    make().start();
    workers[0]!.emit("exit");
    expect(createWorker).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(RETRY_BASE_MS);
    expect(createWorker).toHaveBeenCalledTimes(2);
    workers[1]!.emit("error", new Error("x"));
    vi.advanceTimersByTime(RETRY_BASE_MS * 2 - 1);
    expect(createWorker).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(1);
    expect(createWorker).toHaveBeenCalledTimes(3);
    for (let index = 0; index < 10; index += 1) {
      workers.at(-1)!.emit("exit");
      vi.advanceTimersByTime(RETRY_MAX_MS);
    }
    expect(createWorker.mock.calls.length).toBe(13);
  });

  it("counts an error followed by the exit of the same worker as one failure", () => {
    make().start();
    workers[0]!.emit("error", new Error("x"));
    workers[0]!.emit("exit");
    expect(JSON.stringify(cards)).not.toContain("unresponsive");
    expect(log.warn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(RETRY_BASE_MS);
    expect(createWorker).toHaveBeenCalledTimes(2);
  });

  it("says that the media controls do not respond after repeated failures", () => {
    make().start();
    for (let index = 0; index < UNRESPONSIVE_AFTER_FAILURES; index += 1) {
      workers.at(-1)!.emit("exit");
      vi.advanceTimersByTime(RETRY_MAX_MS);
    }
    expect(last()).toMatchObject({ kind: "message", reason: "unresponsive" });
  });

  it("recovers when the next worker reports", () => {
    make().start();
    workers[0]!.emit("exit");
    vi.advanceTimersByTime(RETRY_BASE_MS);
    report(workers[1]!, [wire()]);
    expect(last()).toMatchObject({ kind: "player" });
    vi.advanceTimersByTime(HEALTHY_AFTER_MS);
    expect(log.notice).toHaveBeenCalledTimes(1);
    workers[1]!.emit("exit");
    vi.advanceTimersByTime(RETRY_BASE_MS);
    expect(createWorker).toHaveBeenCalledTimes(3);
  });

  it("does not count a worker that dies after its first message as recovered", () => {
    make().start();
    for (let index = 0; index < UNRESPONSIVE_AFTER_FAILURES; index += 1) {
      report(workers.at(-1)!, [wire()]);
      vi.advanceTimersByTime(HEALTHY_AFTER_MS - 1);
      workers.at(-1)!.emit("exit", 1);
      expect(vi.getTimerCount()).toBe(1);
      vi.advanceTimersByTime(RETRY_MAX_MS);
    }
    expect(last()).toMatchObject({ kind: "message", reason: "unresponsive" });
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.notice).not.toHaveBeenCalled();
  });

  it("is logged when the kind of the failure changes, not on every retry", () => {
    make().start();
    workers[0]!.emit("exit");
    vi.advanceTimersByTime(RETRY_BASE_MS);
    workers[1]!.emit("exit");
    expect(log.warn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(RETRY_BASE_MS * 2);
    workers[2]!.emit("error", new Error("secret title"));
    expect(log.warn).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(log.warn.mock.calls)).not.toContain("secret title");
  });

  it("is retried when the worker cannot even be created", () => {
    createWorker.mockImplementationOnce(() => {
      throw new Error("no file");
    });
    make().start();
    expect(workers).toHaveLength(0);
    vi.advanceTimersByTime(RETRY_BASE_MS);
    expect(workers).toHaveLength(1);
  });

  it("is not started again by a start while the retry is pending, and says so on a later visit", () => {
    const service = make();
    service.start();
    for (let index = 0; index < UNRESPONSIVE_AFTER_FAILURES; index += 1) {
      workers.at(-1)!.emit("exit");
      vi.advanceTimersByTime(RETRY_MAX_MS);
    }
    workers.at(-1)!.emit("exit");
    service.stop();
    service.start();
    expect(createWorker).toHaveBeenCalledTimes(UNRESPONSIVE_AFTER_FAILURES + 1);
    expect(last()).toMatchObject({ reason: "unresponsive" });
  });

  it("ignores the events of a worker that was replaced", () => {
    const service = make();
    service.start();
    const old = workers[0]!;
    service.refreshSoon();
    old.emit("exit");
    old.emit("message", { type: "fatal", code: "ERR_DLOPEN_FAILED", name: "Error" });
    vi.advanceTimersByTime(RESUME_DELAY_MS);
    expect(createWorker).toHaveBeenCalledTimes(2);
    expect(log.warn).not.toHaveBeenCalled();
  });
});

describe("refreshSoon", () => {
  it("restarts the worker shortly after the system resumed", () => {
    const service = make();
    service.start();
    report(workers[0]!, [wire()]);
    service.refreshSoon();
    expect(workers[0]!.terminated).toBe(1);
    vi.advanceTimersByTime(RESUME_DELAY_MS);
    expect(createWorker).toHaveBeenCalledTimes(2);
    report(workers[1]!, [wire()]);
    expect(cards).toHaveLength(1);
  });

  it("does not count the worker it ends as recovered", () => {
    const service = make();
    service.start();
    workers[0]!.emit("exit");
    vi.advanceTimersByTime(RETRY_BASE_MS);
    report(workers[1]!, [wire()]);
    service.refreshSoon();
    vi.advanceTimersByTime(RESUME_DELAY_MS + HEALTHY_AFTER_MS);
    expect(workers).toHaveLength(3);
    expect(log.notice).not.toHaveBeenCalled();
  });

  it("does nothing when no worker runs", () => {
    make().refreshSoon();
    vi.advanceTimersByTime(RESUME_DELAY_MS);
    expect(createWorker).not.toHaveBeenCalled();
  });

  it("does not leave the worker running when the mode is not shown", () => {
    const service = make();
    service.start();
    service.stop();
    service.refreshSoon();
    vi.advanceTimersByTime(RESUME_DELAY_MS);
    expect(createWorker).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(LINGER_MS);
    expect(workers[1]!.terminated).toBe(1);
  });
});

describe("watch", () => {
  it("starts the worker without the mode and reports that nothing plays at first", () => {
    const service = make();
    service.watch(true);
    expect(workers).toHaveLength(1);
    expect(playing).toEqual([false]);
    expect(cards).toHaveLength(0);
  });

  it("reports when media starts and when it stops", () => {
    const service = make();
    service.watch(true);
    const worker = workers[0]!;
    report(worker, [wire()]);
    expect(playing).toEqual([false, true]);
    report(worker, [wire({ status: 5 })]);
    expect(playing).toEqual([false, true, false]);
  });

  it("does not report again while the state stays the same", () => {
    const service = make();
    service.watch(true);
    const worker = workers[0]!;
    report(worker, [wire()]);
    report(worker, [wire({ position: 50 })]);
    report(worker, [wire({ status: 5 })]);
    report(worker, [wire({ status: 5, position: 60 })]);
    expect(playing).toEqual([false, true, false]);
  });

  it("reports the current state again every time it is turned on", () => {
    const service = make();
    service.watch(true);
    report(workers[0]!, [wire()]);
    service.watch(true);
    expect(playing).toEqual([false, true, true]);
    expect(createWorker).toHaveBeenCalledTimes(1);
  });

  it("keeps the worker when the mode is left and ends it when watching ends later", () => {
    const service = make();
    service.start();
    service.watch(true);
    service.stop();
    vi.advanceTimersByTime(LINGER_MS * 2);
    expect(workers[0]!.terminated).toBe(0);
    service.watch(false);
    vi.advanceTimersByTime(LINGER_MS);
    expect(workers[0]!.terminated).toBe(1);
  });

  it("keeps the worker for the shown mode when watching ends", () => {
    const service = make();
    service.start();
    service.watch(true);
    service.watch(false);
    vi.advanceTimersByTime(LINGER_MS * 2);
    expect(workers[0]!.terminated).toBe(0);
  });

  it("reports nothing after it was turned off", () => {
    const service = make();
    service.watch(true);
    const worker = workers[0]!;
    report(worker, [wire()]);
    service.watch(false);
    report(worker, [wire({ status: 5 })]);
    expect(playing).toEqual([false, true]);
  });

  it("takes over a worker that lingers from the last visit", () => {
    const service = make();
    service.start();
    service.stop();
    service.watch(true);
    vi.advanceTimersByTime(LINGER_MS * 2);
    expect(createWorker).toHaveBeenCalledTimes(1);
    expect(workers[0]!.terminated).toBe(0);
  });

  it("says stopped away from Windows and starts no worker", () => {
    make("linux").watch(true);
    expect(createWorker).not.toHaveBeenCalled();
    expect(playing).toEqual([false]);
  });

  it("treats a library that cannot start as nothing playing", () => {
    const service = make();
    service.watch(true);
    const worker = workers[0]!;
    report(worker, [wire()]);
    worker.emit("message", { type: "fatal", code: "ERR_DLOPEN_FAILED", name: "Error" });
    expect(playing).toEqual([false, true, false]);
    service.watch(true);
    expect(createWorker).toHaveBeenCalledTimes(1);
    expect(playing.at(-1)).toBe(false);
  });

  it("treats media controls that do not answer as nothing playing", () => {
    const service = make();
    service.watch(true);
    report(workers[0]!, [wire()]);
    for (let failure = 1; failure <= UNRESPONSIVE_AFTER_FAILURES; failure += 1) {
      expect(playing).toEqual([false, true]);
      workers.at(-1)!.emit("exit");
      if (failure < UNRESPONSIVE_AFTER_FAILURES) vi.advanceTimersByTime(RETRY_MAX_MS);
    }
    expect(playing).toEqual([false, true, false]);
  });

  it("is reported by a worker that was started again after the system resumed", () => {
    const service = make();
    service.watch(true);
    report(workers[0]!, [wire()]);
    service.refreshSoon();
    vi.advanceTimersByTime(RESUME_DELAY_MS);
    report(workers[1]!, [wire({ status: 5 })]);
    expect(playing).toEqual([false, true, false]);
  });
});

describe("survivors of the mutation run", () => {
  it("shows nothing before the mode was shown, even when a watching worker reports or fails", () => {
    const service = make();
    service.watch(true);
    report(workers[0]!, [wire()]);
    report(workers[0]!, []);
    expect(cards.length).toBe(0);
    for (let failure = 0; failure < UNRESPONSIVE_AFTER_FAILURES; failure += 1) {
      workers.at(-1)!.emit("exit");
      vi.advanceTimersByTime(RETRY_MAX_MS);
    }
    expect(cards.length).toBe(0);
  });

  it("publishes nothing about failures that happen while the mode is left", () => {
    const service = make();
    service.start();
    service.stop();
    workers[0]!.emit("exit");
    vi.advanceTimersByTime(RETRY_MAX_MS);
    for (let failure = 1; failure < UNRESPONSIVE_AFTER_FAILURES; failure += 1) {
      workers.at(-1)!.emit("exit");
      vi.advanceTimersByTime(RETRY_MAX_MS);
    }
    workers.at(-1)!.emit("exit");
    expect(cards.length).toBe(0);
  });

  it("says nothing about the media controls after a single failure", () => {
    make().start();
    workers[0]!.emit("exit");
    expect(cards.length).toBe(0);
  });

  it("repeats the unresponsive card on a visit when exactly the allowed number of failures happened", () => {
    const service = make();
    service.start();
    for (let failure = 1; failure < UNRESPONSIVE_AFTER_FAILURES; failure += 1) {
      workers.at(-1)!.emit("exit");
      vi.advanceTimersByTime(RETRY_BASE_MS * 2 ** (failure - 1));
    }
    workers.at(-1)!.emit("exit");
    expect(createWorker).toHaveBeenCalledTimes(UNRESPONSIVE_AFTER_FAILURES);
    const before = cards.length;
    service.stop();
    service.start();
    expect(cards.length).toBe(before + 1);
    expect(last()).toMatchObject({ reason: "unresponsive" });
  });

  it("ends the worker that was started again after a failure when the mode is left", () => {
    const service = make();
    service.start();
    workers[0]!.emit("exit");
    service.stop();
    vi.advanceTimersByTime(RETRY_BASE_MS);
    expect(workers).toHaveLength(2);
    vi.advanceTimersByTime(LINGER_MS);
    expect(workers[1]!.terminated).toBe(1);
  });

  it("starts a worker on the next visit after the lingering time ended a pending restart", () => {
    const service = make();
    service.start();
    service.stop();
    vi.advanceTimersByTime(LINGER_MS - 1);
    workers[0]!.emit("exit");
    vi.advanceTimersByTime(1);
    service.start();
    expect(createWorker).toHaveBeenCalledTimes(2);
  });

  it("does not start a second worker when watching begins while a restart is pending", () => {
    const service = make();
    service.start();
    workers[0]!.emit("exit");
    service.watch(true);
    expect(createWorker).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(RETRY_BASE_MS);
    expect(createWorker).toHaveBeenCalledTimes(2);
  });

  it("brings a pending restart forward after the system resumed", () => {
    const service = make();
    service.start();
    workers[0]!.emit("exit");
    vi.advanceTimersByTime(RETRY_BASE_MS);
    workers[1]!.emit("exit");
    // The next restart would be in RETRY_BASE_MS * 2, the resume delay is shorter.
    expect(RESUME_DELAY_MS).toBeLessThan(RETRY_BASE_MS * 2);
    service.refreshSoon();
    vi.advanceTimersByTime(RESUME_DELAY_MS);
    expect(createWorker).toHaveBeenCalledTimes(3);
  });

  it("ignores every event of an older worker after a newer one was started", () => {
    const service = make();
    service.start();
    const old = workers[0]!;
    service.refreshSoon();
    vi.advanceTimersByTime(RESUME_DELAY_MS);
    expect(workers).toHaveLength(2);
    old.emit("exit");
    old.emit("error", new Error("x"));
    old.emit("message", { type: "fatal", code: "ERR_DLOPEN_FAILED", name: "Error" });
    report(old, [wire()]);
    expect(log.warn).not.toHaveBeenCalled();
    expect(workers[1]!.terminated).toBe(0);
    expect(cards.length).toBe(0);
    vi.advanceTimersByTime(RETRY_MAX_MS);
    expect(createWorker).toHaveBeenCalledTimes(2);
  });

  it("logs the kind of a failure, one kind per way of ending", () => {
    createWorker.mockImplementationOnce(() => {
      throw new Error("no file");
    });
    make().start();
    expect(log.warn.mock.calls.at(-1)?.[0]).toContain("(start Error unknown)");
    vi.advanceTimersByTime(RETRY_BASE_MS);
    workers[0]!.emit("error", new Error("x"));
    expect(log.warn.mock.calls.at(-1)?.[0]).toContain("(error Error unknown)");
    vi.advanceTimersByTime(RETRY_MAX_MS);
    workers[1]!.emit("exit", 1);
    expect(log.warn.mock.calls.at(-1)?.[0]).toContain("(exit code 1)");
    expect(log.warn).toHaveBeenCalledTimes(3);
  });

  it("logs when the library could not be started", () => {
    make().start();
    workers[0]!.emit("message", { type: "fatal", code: "ERR_DLOPEN_FAILED", name: "Error" });
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(String(log.warn.mock.calls[0]?.[0]).trim()).not.toBe("");
  });

  it("shows an empty cover when the track has none", () => {
    make().start();
    report(workers[0]!, [wire()]);
    expect((last() as { cover: string }).cover).toBe("");
  });

  it("publishes an unchanged message card only once", () => {
    make().start();
    report(workers[0]!, []);
    report(workers[0]!, []);
    expect(cards.length).toBe(1);
  });
});

describe("a late event of a replaced worker", () => {
  it("does not count against the worker that took over", () => {
    make().start();
    workers[0]!.emit("error", new Error("x"));
    vi.advanceTimersByTime(RETRY_BASE_MS);
    workers[0]!.emit("exit");
    report(workers[1]!, [wire()]);
    vi.advanceTimersByTime(RETRY_MAX_MS);
    expect(createWorker).toHaveBeenCalledTimes(2);
    expect(last()).toMatchObject({ kind: "player" });
  });
});
