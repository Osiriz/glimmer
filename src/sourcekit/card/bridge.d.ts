/**
 * The bridge every template page gets from the template preload
 * (src/templatePreload.ts). Declared once here; each template casts the card
 * to its own type (the main process validated it before sending).
 */

interface TemplateBridge {
  onCard(callback: (card: unknown) => void): void;
  rendered(): void;
  /** Told whether the display is round, at once and on every change; absent on the website, which has none. */
  onRound?(callback: (round: boolean) => void): void;
}

interface Window {
  readonly templateBridge: TemplateBridge;
}
