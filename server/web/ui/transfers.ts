/**
 * The transfer chart of the page: the chart of the Windows app (`renderer/controls/transferChartView.ts`), fed by the
 * state and the events of the server. Thin DOM code: what is remembered is decided in `../transfers.ts`.
 */

import { createTransferChart } from "../../../src/renderer/controls/transferChartView";
import type { TransferStart } from "../../../src/shared/display/transferHistory";
import type { PageState } from "../state";
import { PageTransfers, parseTransferStart } from "../transfers";
import { byId } from "./dom";

/** The regions flash without their picture when none arrives within this time. */
const FLASH_WAIT_MS = 800;

/** The chart on the page. */
export interface TransferCard {
  /** Take over the transfers of the state. */
  readonly show: (state: PageState) => void;
  /** Listen to the events of a connection to the server. */
  readonly listen: (events: EventSource) => void;
  /** The preview shows a new picture: the regions that wait for it flash now. */
  readonly pictureShown: () => void;
}

/**
 * Build the chart into the shell.
 * @param state the latest state of the page
 * @returns the chart
 */
export function mountTransfers(state: () => PageState): TransferCard {
  const transfers = new PageTransfers(() => Date.now());
  const chart = createTransferChart(
    {
      box: byId("transfer-history"),
      axis: byId("transfer-axis"),
      bars: byId("transfer-bars"),
      countRegion: byId("transfer-count-region"),
      countFull: byId("transfer-count-full"),
      countFailed: byId("transfer-count-failed"),
      saved: byId("transfer-saved"),
      tip: byId("transfer-tip"),
      overlay: byId("transfer-overlay"),
      overlaySwitch: byId<HTMLInputElement>("transfer-overlay-switch"),
      rate: byId("telemetry-rate"),
    },
    {
      records: () => transfers.list(),
      fullFrame: () => state().display.fullFrameBytes,
      partial: () => state().display.partial,
      now: () => transfers.now(),
    },
  );

  // The regions are known before the picture they belong to has been loaded.
  let waiting: TransferStart | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flash = (): void => {
    clearTimeout(timer);
    if (waiting !== null) chart.flash(waiting);
    waiting = null;
  };

  // Nobody sees a tab in the background.
  const followTab = (): void => chart.setVisible(!document.hidden);
  document.addEventListener("visibilitychange", followTab);
  followTab();

  return {
    show: (next) => {
      transfers.takeState(next);
      chart.render();
    },
    listen: (events) => {
      events.addEventListener("transfer", (event: MessageEvent<string>) => {
        if (transfers.add(event.data)) chart.render();
      });
      events.addEventListener("regions", (event: MessageEvent<string>) => {
        waiting = parseTransferStart(event.data);
        clearTimeout(timer);
        timer = setTimeout(flash, FLASH_WAIT_MS);
      });
    },
    pictureShown: flash,
  };
}
