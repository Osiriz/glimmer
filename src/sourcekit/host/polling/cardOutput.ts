/** Hands on the cards of one run, but only those that differ from the one before: the display is not touched for nothing. */
export class CardOutput<T> {
  private readonly onCard: (card: T) => void;
  private lastJson: string | null = null;

  /** @param onCard gets every card that differs from the previous one */
  constructor(onCard: (card: T) => void) {
    this.onCard = onCard;
  }

  /** @returns whether this run has shown nothing yet */
  get empty(): boolean {
    return this.lastJson === null;
  }

  /**
   * Show a card; the same card again changes nothing.
   * @param card the card
   */
  publish(card: T): void {
    const json = JSON.stringify(card);
    if (json === this.lastJson) return;
    this.lastJson = json;
    this.onCard(card);
  }
}
