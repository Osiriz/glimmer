/**
 * The history of the LibreHardwareMonitor card: the load and temperature of the CPU and the main GPU, the
 * memory in use and the module temperature of the RAM, and the download and upload speed of the main network
 * adapter, one point per successful poll, the newest LHM_HISTORY_POINTS of them.
 *
 * It lives in memory only and belongs to one run of the service: a new start begins with an
 * empty history (nothing is polled while another source is on the display).
 * The card carries the history of every card on the screen that can draw a graph (lhmGraphCard).
 * Whether there is room for it depends on the display size, which the host does not know: the page
 * decides.
 */

import type { LhmCardId, LhmHistory, LhmRateHistory, LhmStatusCard } from "../model";
import { lhmGraphCard } from "../view";
import { LHM_HISTORY_POINTS } from "../intervals";

/** The points of the two lines of one card, oldest first. */
interface Series {
  readonly first: (number | null)[];
  readonly second: (number | null)[];
}

/**
 * An empty series.
 * @returns the series
 */
function emptySeries(): Series {
  return { first: [], second: [] };
}

/**
 * Add a point and drop the oldest one beyond the limit.
 * @param series the points of a card
 * @param first the value of the first line, null when unknown
 * @param second the value of the second line, null when unknown
 */
function push(series: Series, first: number | null, second: number | null): void {
  series.first.push(first);
  series.second.push(second);
  if (series.first.length > LHM_HISTORY_POINTS) {
    series.first.shift();
    series.second.shift();
  }
}

/**
 * A copy of the points of a load and temperature card, so the card does not change when the log goes on.
 * @param series the points of a card
 * @returns the copy
 */
function loadHistory(series: Series): LhmHistory {
  return { load: [...series.first], temp: [...series.second] };
}

/**
 * A copy of the points of the network card, so the card does not change when the log goes on.
 * @param series the points of the card
 * @returns the copy
 */
function rateHistory(series: Series): LhmRateHistory {
  return { down: [...series.first], up: [...series.second] };
}

/** The history of one service run. */
export class LhmHistoryLog {
  private readonly cpu = emptySeries();
  private readonly gpu = emptySeries();
  private readonly ram = emptySeries();
  private readonly network = emptySeries();

  /**
   * Add the values of a fresh card (a card that is not on the screen adds an unknown point,
   * so the time axis stays the same for all of them).
   * @param status the card built from a successful poll
   */
  record(status: LhmStatusCard): void {
    push(this.cpu, status.cpu?.percent ?? null, status.cpu?.tempC ?? null);
    push(this.gpu, status.gpu?.percent ?? null, status.gpu?.tempC ?? null);
    push(this.ram, status.ram?.percent ?? null, status.ram?.tempC ?? null);
    push(this.network, status.network?.downBps ?? null, status.network?.upBps ?? null);
  }

  /**
   * The card with the history of every card that can draw a graph.
   * @param status the card
   * @param layout the cards on the screen
   * @returns the card with its histories (null for a card that cannot draw a graph)
   */
  attach(status: LhmStatusCard, layout: readonly LhmCardId[]): LhmStatusCard {
    return {
      ...status,
      history: {
        cpu: lhmGraphCard(layout, "cpu") ? loadHistory(this.cpu) : null,
        gpu: lhmGraphCard(layout, "gpu") ? loadHistory(this.gpu) : null,
        ram: lhmGraphCard(layout, "ram") ? loadHistory(this.ram) : null,
        network: lhmGraphCard(layout, "network") ? rateHistory(this.network) : null,
      },
    };
  }
}
