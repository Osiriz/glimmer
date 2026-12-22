/**
 * Runs the Clock source while its mode is active: it hands the look of the card (the two accent
 * colours and the minimal switch) to the template page and republishes it when the look changes.
 *
 * Resource budget (the app runs permanently):
 *  - No polling, no timer, no request: the page counts the time itself (it reads the clock of this
 *    PC once per tick) and the main process is only asked when the card is shown or recoloured.
 *  - A recolour that changes nothing is not published, so the display is not touched.
 *  - No memo across stop()/start() (D25): there is no remote service that could limit anything.
 *
 * Nothing is logged: there is nothing that could fail or that is worth a line.
 */

import { CLOCK_DEFAULT_MINIMAL, CLOCK_DEFAULT_STYLE } from "../model";
import type { ClockCard } from "../model";

/** What the service needs from its environment. */
export interface ClockServiceDeps {
  /** Called with every card that differs from the previous one. */
  readonly onCard: (card: ClockCard) => void;
}

/** The service (the card of one run). */
export class ClockService {
  private readonly deps: ClockServiceDeps;
  private look: ClockCard = { style: CLOCK_DEFAULT_STYLE, minimal: CLOCK_DEFAULT_MINIMAL };
  /** The mode is shown. */
  private active = false;
  private lastJson: string | null = null;

  /**
   * @param deps the environment (card sink)
   */
  constructor(deps: ClockServiceDeps) {
    this.deps = deps;
  }

  /**
   * Show the mode: publish the card with the given look.
   * @param look the two accent colours and whether the minimal variant is shown
   */
  start(look: ClockCard): void {
    this.active = true;
    this.look = look;
    this.lastJson = null;
    this.publish();
  }

  /** Leave the mode: nothing is published until the next start. */
  stop(): void {
    this.active = false;
    this.lastJson = null;
  }

  /**
   * Change the look; the card on screen is republished right away.
   * @param look the new colours and variant
   */
  setStyle(look: ClockCard): void {
    this.look = look;
    if (this.active) this.publish();
  }

  /** Nothing to refresh after the system resumed from sleep: the page reads the clock on its next tick. */
  refreshSoon(): void {}

  private publish(): void {
    const json = JSON.stringify(this.look);
    if (json === this.lastJson) return;
    this.lastJson = json;
    this.deps.onCard(this.look);
  }
}
