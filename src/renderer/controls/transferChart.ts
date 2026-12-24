/**
 * The transfer chart under the preview: one bar per recent transfer to the display (height = bytes on a
 * logarithmic axis, colour = region, full frame or failed), the counts and the saving around it, a tooltip
 * for the bar under the pointer or the keyboard focus, and the Speed column of the telemetry.
 * Only the drawing is here; what a bar, a count or a text says is decided in shared/display/transferHistory.ts.
 *
 * A switch under the chart lays an overlay over the preview that flashes the changed regions of every new
 * transfer as soon as it starts (about one second, half transparent, pure CSS; full frames are not shown).
 *
 * Nothing is drawn, and no timer runs, while the user cannot see the window (minimized, or sent to the
 * tray): the main process reports that, see WindowController. The app keeps
 * its idle cost low that way. The transfers are recorded all the same (sceneCore.ts), so the chart is
 * complete again, in one redraw, when the window is back.
 */

import { t } from "../../shared/i18n/translate";
import {
  MAX_TRANSFERS,
  ageSeconds,
  barFraction,
  describeThroughput,
  describeTransfer,
  fullFrameBytes,
  lastSuccessful,
  overlayBoxes,
  summarizeTransfers,
  type TransferRecord,
  type TransferStart,
} from "../../shared/display/transferHistory";
import {
  systemBridge,
  telemetryRate,
  transferAxis,
  transferBars,
  transferCountFailed,
  transferCountFull,
  transferCountRegion,
  transferHistoryBox,
  transferOverlay,
  transferOverlaySwitch,
  transferSaved,
  transferTip,
} from "../elements";
import { state } from "../state";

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

const columns: HTMLButtonElement[] = [];
const bars: HTMLSpanElement[] = [];
/** The dashed line of a full frame; its height follows the size of the display. */
let fullLine: HTMLDivElement | null = null;
/** The slot (0 = oldest) under the pointer or the focus, or null. */
let hoveredSlot: number | null = null;

/**
 * A distance from the bottom of the plot.
 * @param bytes the size on the axis
 * @returns a CSS percentage
 */
function bottomOf(bytes: number): string {
  return `${barFraction(bytes) * 100}%`;
}

/** Build the axis labels, the grid lines and one (still empty) column per slot. */
function build(): void {
  for (const mark of AXIS_MARKS) {
    const label = document.createElement("span");
    label.textContent = mark.label;
    label.style.bottom = bottomOf(mark.bytes);
    transferAxis.append(label);
    const line = document.createElement("div");
    line.className = "th-grid";
    line.style.bottom = bottomOf(mark.bytes);
    transferBars.append(line);
  }
  fullLine = document.createElement("div");
  fullLine.className = "th-grid";
  fullLine.dataset["kind"] = "full";
  transferBars.append(fullLine);

  for (let slot = 0; slot < MAX_TRANSFERS; slot++) {
    const column = document.createElement("button");
    column.type = "button";
    column.className = "th-col";
    const bar = document.createElement("span");
    bar.className = "th-bar";
    column.append(bar);
    for (const type of ["mouseenter", "focus"] as const) column.addEventListener(type, () => hover(slot));
    for (const type of ["mouseleave", "blur"] as const) column.addEventListener(type, () => hover(null));
    transferBars.append(column);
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
 * The transfer in a slot. The newest transfer is always in the last slot, so a young history leaves the first ones empty.
 * @param records the remembered transfers, oldest first
 * @param slot the slot (0 = oldest)
 * @returns the transfer, or undefined for an empty slot
 */
function recordAt(records: readonly TransferRecord[], slot: number): TransferRecord | undefined {
  return records[slot - (MAX_TRANSFERS - records.length)];
}

/**
 * Show the tooltip of a bar under the bar.
 * @param record the transfer
 * @param column the column of its bar
 */
function showTip(record: TransferRecord, column: HTMLElement): void {
  const description = describeTransfer(
    record,
    ageSeconds(record.at, Date.now()),
    fullFrameBytes(state.displaySize, state.capabilities),
  );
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
  transferTip.replaceChildren(title, ...lines, age);
  transferTip.dataset["kind"] = record.kind;
  transferTip.hidden = false;

  // The tooltip is fixed (window coordinates), so it never makes the page scrollable. It goes below the
  // chart, or above it when the window ends before the tooltip would.
  const box = transferHistoryBox.getBoundingClientRect();
  const rect = column.getBoundingClientRect();
  const center = rect.left + rect.width / 2;
  const left = Math.max(
    TIP_GAP_PX,
    Math.min(window.innerWidth - TIP_WIDTH_PX - TIP_GAP_PX, center - TIP_WIDTH_PX / 2),
  );
  const height = transferTip.offsetHeight;
  const above = box.bottom + TIP_GAP_PX + height > window.innerHeight;
  transferTip.dataset["side"] = above ? "above" : "below";
  transferTip.style.left = `${left}px`;
  transferTip.style.top = `${above ? box.top - TIP_GAP_PX - height : box.bottom + TIP_GAP_PX}px`;
  transferTip.style.setProperty("--arrow", `${center - left - TIP_ARROW_PX}px`);
}

/** Whether the user can see the window, which is the only time the chart is drawn (the main process tells). */
let windowVisible = true;

/**
 * Flash the changed regions of a transfer that is starting on the preview, if the switch is on and the
 * window can be seen. Each box fades out by itself (CSS, one second) and removes itself; nothing runs otherwise.
 * @param start the regions about to be sent
 */
function flashOverlay(start: TransferStart): void {
  if (!windowVisible || !transferOverlaySwitch.checked) return;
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
  transferOverlay.replaceChildren(...boxes);
}

/** Redraw the chart, unless nobody can see the window (then the redraw waits until it is back). */
function render(): void {
  if (windowVisible) draw();
}

/** Redraw the bars, the counts, the tooltip and the telemetry lines from the history. */
function draw(): void {
  const records = state.transferHistory.list();
  const fullFrame = fullFrameBytes(state.displaySize, state.capabilities);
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
    const description = describeTransfer(record, ageSeconds(record.at, Date.now()), fullFrame);
    column.setAttribute("aria-label", `${description.title}, ${description.size}, ${description.timing}`);
  });
  transferBars.dataset["hover"] = String(hoveredSlot !== null);

  const hoveredRecord = hoveredSlot === null ? undefined : recordAt(records, hoveredSlot);
  const hoveredColumn = hoveredSlot === null ? undefined : columns[hoveredSlot];
  if (hoveredRecord && hoveredColumn) showTip(hoveredRecord, hoveredColumn);
  else transferTip.hidden = true;

  const summary = summarizeTransfers(records, fullFrame);
  transferCountRegion.textContent = String(summary.regions);
  transferCountFull.textContent = String(summary.full);
  transferCountFailed.textContent = String(summary.failed);
  // A display that only takes whole pictures saves nothing; its files are just compressed.
  transferSaved.textContent =
    summary.savedPercent === null || !state.capabilities.partial
      ? "—"
      : t("transfer.saved", { percent: summary.savedPercent });

  telemetryRate.textContent = describeThroughput(hoveredRecord ?? lastSuccessful(records));
}

/** The once-per-second timer that lets the ages count up; it only exists while the window can be seen. */
let timer: number | null = null;

/** Start the timer and catch up with one redraw when the window became visible; stop and hide the tooltip when it did not. */
function followVisibility(): void {
  if (windowVisible) {
    if (timer !== null) return;
    timer = window.setInterval(render, REFRESH_MS);
    draw();
  } else if (timer !== null) {
    window.clearInterval(timer);
    timer = null;
    hoveredSlot = null;
    transferTip.hidden = true;
  }
  if (!windowVisible) transferOverlay.replaceChildren();
}

/** Build the chart and keep it in step with every new transfer, as long as the window can be seen. */
export function wireTransferChart(): void {
  build();
  state.transferHistory.subscribe(render);
  state.transferHistory.subscribeStart(flashOverlay);
  transferOverlaySwitch.addEventListener("change", () => {
    if (!transferOverlaySwitch.checked) transferOverlay.replaceChildren();
  });
  systemBridge?.onVisibilityChanged((visible) => {
    windowVisible = visible;
    followVisibility();
  });
  followVisibility();
}
