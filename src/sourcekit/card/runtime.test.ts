import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRenderNotifier, hideOverflow, mountTickingCard } from "./runtime";

type Card = { kind: "live"; at: number } | { kind: "message" };
type Message = Extract<Card, { kind: "message" }>;

let onCard: ((raw: unknown) => void) | null = null;
const rendered = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  rendered.mockReset();
  onCard = null;
  vi.stubGlobal("window", {
    templateBridge: { rendered, onCard: (fn: (raw: unknown) => void) => (onCard = fn) },
    addEventListener: vi.fn(),
  });
  // Two frames = two macrotasks here, so the order of frame and timeout callbacks is under test control.
  vi.stubGlobal("requestAnimationFrame", (fn: () => void) => setTimeout(fn, 16));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("createRenderNotifier", () => {
  it("reports once per notify, not again when the timeout fires as well", async () => {
    const notify = createRenderNotifier(1000);
    notify();
    await vi.advanceTimersByTimeAsync(2000);
    expect(rendered).toHaveBeenCalledTimes(1);
  });

  it("lets only the newest notify report: an older one must not fire a capture in between", async () => {
    const notify = createRenderNotifier(1000);
    notify();
    await vi.advanceTimersByTimeAsync(10); // first notify still waiting for its frames
    notify();
    await vi.advanceTimersByTimeAsync(2000);
    expect(rendered).toHaveBeenCalledTimes(1);
  });

  it("still reports through the timeout when the page gets no animation frames", async () => {
    vi.stubGlobal("requestAnimationFrame", () => 0); // hidden page: frames never come
    const notify = createRenderNotifier(1000);
    notify();
    await vi.advanceTimersByTimeAsync(999);
    expect(rendered).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(rendered).toHaveBeenCalledTimes(1);
  });
});

// A ticking card that records what it showed.
function mount(): { shown: string[]; notify: ReturnType<typeof vi.fn> } {
  const shown: string[] = [];
  const notify = vi.fn();
  mountTickingCard<Card, Message, string>({
    tickMs: 1000,
    notify,
    isMessage: (card): card is Message => card.kind === "message",
    showMessage: () => void shown.push("message"),
    // The view changes every 5 s of wall time.
    buildView: (card, now) => `live-${card.at}-${Math.floor(now / 5000)}`,
    showView: (view) => void shown.push(view),
  });
  return { shown, notify };
}

describe("mountTickingCard", () => {
  it("stops ticking the live card once a message card replaced it", async () => {
    vi.setSystemTime(0);
    const { shown } = mount();
    onCard!({ kind: "live", at: 1 });
    onCard!({ kind: "message" });
    const before = shown.length;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(shown.slice(before)).toEqual([]);
    expect(shown.at(-1)).toBe("message");
  });

  it("keeps one ticker per live card, so a second card does not double the renders", async () => {
    vi.setSystemTime(0);
    const { shown, notify } = mount();
    onCard!({ kind: "live", at: 1 });
    onCard!({ kind: "live", at: 2 });
    shown.length = 0;
    notify.mockClear();
    await vi.advanceTimersByTimeAsync(5000);
    expect(shown).toEqual(["live-2-1"]);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("re-renders the same card after a message even though its view did not change", () => {
    vi.setSystemTime(0);
    const { shown } = mount();
    onCard!({ kind: "live", at: 1 });
    onCard!({ kind: "message" });
    onCard!({ kind: "live", at: 1 });
    expect(shown).toEqual(["live-1-0", "message", "live-1-0"]);
  });
});

const rowAt = (offsetTop: number, offsetHeight = 20) => ({ offsetTop, offsetHeight, hidden: true });

describe("hideOverflow", () => {
  const list = { clientHeight: 50 } as HTMLElement;

  it("hides everything after the first row that does not fit, also a lower one that would", () => {
    const rows = [rowAt(0), rowAt(25), rowAt(45), rowAt(46, 2)];
    expect(hideOverflow(list, rows as unknown as HTMLElement[])).toBe(false);
    expect(rows.map((row) => row.hidden)).toEqual([false, false, true, true]);
  });

  it("shows all rows again that fit", () => {
    const rows = [rowAt(0), rowAt(30)];
    expect(hideOverflow(list, rows as unknown as HTMLElement[])).toBe(true);
    expect(rows.map((row) => row.hidden)).toEqual([false, false]);
  });
});
