/**
 * The transfer chart under the preview, for the window of the app and the configuration page of the Docker variant: one
 * bar per recent transfer to the display (height = bytes on a logarithmic axis, colour = region, full frame or failed),
 * the counts and the saving around it, a tooltip for the bar under the pointer or the keyboard focus, and the Speed
 * column of the telemetry. Only the drawing is here; what a bar, a count or a text says is decided in
 * shared/display/transferHistory.ts, and where the transfers come from is the business of the caller.
 *
 * A switch under the chart lays an overlay over the preview that flashes the changed regions of a transfer (about one
 * second, half transparent, pure CSS; full frames are not shown).
 *
 * Nothing is drawn, and no timer runs, while nobody can see the chart (see {@link TransferChart.setVisible}).
 */

import { t } from "../../shared/i18n/translate";
import {
  MAX_TRANSFERS,
  ageSeconds,
  barFraction,
  describeThroughput,
  describeTransfer,
  lastSuccessful,
  overlayBoxes,
  summarizeTransfers,
  type TransferRecord,
  type TransferStart,
} from "../../shared/display/transferHistory";

/** The elements of the chart; both pages have the same markup. */
export interface TransferChartElements {
  readonly box: HTMLElement;
  readonly axis: HTMLElement;
  readonly bars: HTMLElement;
  readonly countRegion: HTMLElement;
  readonly countFull: HTMLElement;
  readonly countFailed: HTMLElement;
  readonly saved: HTMLElement;
  readonly tip: HTMLElement;
  readonly overlay: HTMLElement;
  readonly overlaySwitch: HTMLInputElement;
  /** The Speed column of the telemetry. */
  readonly rate: HTMLElement;
}

/** What the chart shows. */
export interface TransferChartSource {
  /** The remembered transfers, oldest first. */
  readonly records: () => readonly TransferRecord[];
  /** The bytes of one full frame of the display (see fullFrameBytes). */
  readonly fullFrame: () => number;
  /** Whether the display takes parts of a picture. */
  readonly partial: () => boolean;
  /** The time now, on the clock the transfers were recorded with. */
  readonly now: () => number;
}

/** The chart on the screen. */
export interface TransferChart {
  /** Redraw after a new transfer. */
  readonly render: () => void;
  /** Flash the changed regions of a transfer on the preview, if the switch is on. */
  readonly flash: (start: TransferStart) => void;
  /** Tell whether anybody can see the chart; it catches up with one redraw when it is back. */
  readonly setVisible: (visible: boolean) => void;
}

/** The horizontal lines of the logarithmic axis, besides the dashed line of a full frame. */
const AXIS_MARKS = [
  { bytes: 1000, label: "1K" },
  { bytes: 10_000, label: "10K" },
  { bytes: 100_000, label: "100K" },
] as const;
const TIP_WIDTH_PX = 184;
const TIP_ARROW_PX = 4;
/** The room kept between the tooltip and the chart, and between the tooltip and the window edge. */
const TIP_GAP_PX = 8;
const REFRESH_MS = 1000;
/** A bar is never lower than this, so a tiny transfer stays visible and hoverable. */
const MIN_BAR_PERCENT = 5;

/**
 * A distance from the bottom of the plot.
 * @param bytes the size on the axis
 * @returns a CSS percentage
 */
function bottomOf(bytes: number): string {
  return `${barFraction(bytes) * 100}%`;
}

/**
 * The transfer in a slot. The newest transfer is always in the last slot, so a young history leaves the first ones empty.
 * @param records the remembered transfers, oldest first
 * @param slot the slot (0 = oldest)
 * @returns the transfer, or undefined for an empty slot
 */
function recordAt(records: readonly TransferRecord[], slot: number): TransferRecord | undefined {
  return records[slot - (MAX_TRANSFERS - records.length)];
}

/**
 * Build the chart into its elements. It is visible at first.
 * @param elements the elements of the page
 * @param source what the chart shows
 * @returns the chart
 */
export function createTransferChart(
  elements: TransferChartElements,
  source: TransferChartSource,
): TransferChart {
  const columns: HTMLButtonElement[] = [];
  const bars: HTMLSpanElement[] = [];
  /** The dashed line of a full frame; its height follows the size of the display. */
  let fullLine: HTMLDivElement | null = null;
  /** The slot (0 = oldest) under the pointer or the focus, or null. */
  let hoveredSlot: number | null = null;

  /** Build the axis labels, the grid lines and one (still empty) column per slot. */
  function build(): void {
    for (const mark of AXIS_MARKS) {
      const label = document.createElement("span");
      label.textContent = mark.label;
      label.style.bottom = bottomOf(mark.bytes);
      elements.axis.append(label);
      const line = document.createElement("div");
      line.className = "th-grid";
      line.style.bottom = bottomOf(mark.bytes);
      elements.bars.append(line);
    }
    fullLine = document.createElement("div");
    fullLine.className = "th-grid";
    fullLine.dataset["kind"] = "full";
    elements.bars.append(fullLine);

    for (let slot = 0; slot < MAX_TRANSFERS; slot++) {
      const column = document.createElement("button");
      column.type = "button";
      column.className = "th-col";
      const bar = document.createElement("span");
      bar.className = "th-bar";
      column.append(bar);
      for (const type of ["mouseenter", "focus"] as const) column.addEventListener(type, () => hover(slot));
      for (const type of ["mouseleave", "blur"] as const) column.addEventListener(type, () => hover(null));
      elements.bars.append(column);
      columns.push(column);
      bars.push(bar);
    }
  }

  /**
   * Remember which bar is under the pointer and redraw.
   * @param slot the slot (0 = oldest) or null for none
   */
  function hover(slot: number | null): void {
    hoveredSlot = slot;
    render();
  }

  /**
   * Show the tooltip of a bar under the bar.
   * @param record the transfer
   * @param column the column of its bar
   */
  function showTip(record: TransferRecord, column: HTMLElement): void {
    const description = describeTransfer(record, ageSeconds(record.at, source.now()), source.fullFrame());
    const title = document.createElement("span");
    title.className = "th-tip-title";
    const dot = document.createElement("span");
    dot.className = "th-tip-dot";
    title.append(dot, description.title);
    const lines = [description.size, description.timing].map((text) => {
      const line = document.createElement("span");
      line.className = "th-tip-line mono";
      line.textContent = text;
      return line;
    });
    const age = document.createElement("span");
    age.className = "th-tip-age mono";
    age.textContent = description.age;
    elements.tip.replaceChildren(title, ...lines, age);
    elements.tip.dataset["kind"] = record.kind;
    elements.tip.hidden = false;

    // The tooltip is fixed (window coordinates), so it never makes the page scrollable. It goes below the
    // chart, or above it when the window ends before the tooltip would.
    const box = elements.box.getBoundingClientRect();
    const rect = column.getBoundingClientRect();
    const center = rect.left + rect.width / 2;
    const left = Math.max(
      TIP_GAP_PX,
      Math.min(window.innerWidth - TIP_WIDTH_PX - TIP_GAP_PX, center - TIP_WIDTH_PX / 2),
    );
    const height = elements.tip.offsetHeight;
    const above = box.bottom + TIP_GAP_PX + height > window.innerHeight;
    elements.tip.dataset["side"] = above ? "above" : "below";
    elements.tip.style.left = `${left}px`;
    elements.tip.style.top = `${above ? box.top - TIP_GAP_PX - height : box.bottom + TIP_GAP_PX}px`;
    elements.tip.style.setProperty("--arrow", `${center - left - TIP_ARROW_PX}px`);
  }

  /** Whether the user can see the window, which is the only time the chart is drawn (the main process tells). */
  let visible = true;

  /**
   * Flash the changed regions of a transfer that is starting on the preview, if the switch is on and the
   * window can be seen. Each box fades out by itself (CSS, one second) and removes itself; nothing runs otherwise.
   * @param start the regions about to be sent
   */
  function flashOverlay(start: TransferStart): void {
    if (!visible || !elements.overlaySwitch.checked) return;
    const boxes = overlayBoxes(start).map((box) => {
      const element = document.createElement("i");
      element.dataset["kind"] = "region";
      element.style.left = `${box.left}%`;
      element.style.top = `${box.top}%`;
      element.style.width = `${box.width}%`;
      element.style.height = `${box.height}%`;
      element.addEventListener("animationend", () => element.remove(), { once: true });
      return element;
    });
    // The previous flash is replaced, so a fast sequence of transfers never piles boxes up.
    elements.overlay.replaceChildren(...boxes);
  }

  /** Redraw the chart, unless nobody can see the window (then the redraw waits until it is back). */
  function render(): void {
    if (visible) draw();
  }

  /** Redraw the bars, the counts, the tooltip and the telemetry lines from the history. */
  function draw(): void {
    const records = source.records();
    const fullFrame = source.fullFrame();
    if (fullLine) fullLine.style.bottom = bottomOf(fullFrame);
    columns.forEach((column, slot) => {
      const record = recordAt(records, slot);
      const bar = bars[slot];
      if (!bar) return;
      column.disabled = record === undefined;
      if (!record) {
        bar.style.height = "0";
        column.removeAttribute("aria-label");
        return;
      }
      bar.dataset["kind"] = record.kind;
      bar.style.height = `max(${MIN_BAR_PERCENT}%, ${barFraction(record.bytes) * 100}%)`;
      const description = describeTransfer(record, ageSeconds(record.at, source.now()), fullFrame);
      column.setAttribute("aria-label", `${description.title}, ${description.size}, ${description.timing}`);
    });
    elements.bars.dataset["hover"] = String(hoveredSlot !== null);

    const hoveredRecord = hoveredSlot === null ? undefined : recordAt(records, hoveredSlot);
    const hoveredColumn = hoveredSlot === null ? undefined : columns[hoveredSlot];
    if (hoveredRecord && hoveredColumn) showTip(hoveredRecord, hoveredColumn);
    else elements.tip.hidden = true;

    const summary = summarizeTransfers(records, fullFrame);
    elements.countRegion.textContent = String(summary.regions);
    elements.countFull.textContent = String(summary.full);
    elements.countFailed.textContent = String(summary.failed);
    // A display that only takes whole pictures saves nothing; its files are just compressed.
    elements.saved.textContent =
      summary.savedPercent === null || !source.partial()
        ? "—"
        : t("transfer.saved", { percent: summary.savedPercent });

    elements.rate.textContent = describeThroughput(hoveredRecord ?? lastSuccessful(records));
  }

  /** The once-per-second timer that lets the ages count up; it only exists while the window can be seen. */
  let timer: number | null = null;

  /** Start the timer and catch up with one redraw when the window became visible; stop and hide the tooltip when it did not. */
  function followVisibility(): void {
    if (visible) {
      if (timer !== null) return;
      timer = window.setInterval(render, REFRESH_MS);
      draw();
    } else if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
      hoveredSlot = null;
      elements.tip.hidden = true;
    }
    if (!visible) elements.overlay.replaceChildren();
  }

  build();
  elements.overlaySwitch.addEventListener("change", () => {
    if (!elements.overlaySwitch.checked) elements.overlay.replaceChildren();
  });
  followVisibility();
  return {
    render,
    flash: flashOverlay,
    setVisible: (next) => {
      visible = next;
      followVisibility();
    },
  };
}
