/**
 * The WebSocket the platform opens for a source (SourceEnvironment.openWebSocket). Only a type, so the environment does
 * not depend on the source that uses it.
 */

/** The part of a WebSocket a source uses (Electron's `net.WebSocket` satisfies it). */
export interface GatewaySocket {
  send(data: string): void;
  close(code?: number): void;
  addEventListener(type: "message" | "close", listener: (event: unknown) => void): void;
}
