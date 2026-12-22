/**
 * The bridge every template page gets from the template preload
 * (src/templatePreload.ts). Declared once here; each template casts the card
 * to its own type (the main process validated it before sending).
 */

interface TemplateBridge {
  onCard(callback: (card: unknown) => void): void;
  rendered(): void;
}

interface Window {
  readonly templateBridge: TemplateBridge;
}
