/**
 * Level-based logger singleton for the renderer process.
 *
 * Split out of elements.ts so the logging pipeline is testable in Node without
 * a DOM: the sink to the main process is attached lazily by the renderer entry
 * point (elements.ts), not at import time here.
 */

import { Logger } from "../shared/diagnostics/logger";

/** Renderer-wide logger; sinks are attached by the UI wiring module. */
export const logger = new Logger();
