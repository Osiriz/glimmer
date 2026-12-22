/**
 * IPC handlers of the Clock content source: start of the service together with the template view
 * and the card colours. There are no credentials. What all template sources share (stop, view
 * position, capture, "painted" relay) is in templateSourceIpc.ts. Every handler authorizes its
 * sender and validates its arguments.
 *
 * Platform-neutral: the IPC comes in the environment (sourceEnvironment.ts), so the
 * Docker variant registers the same module.
 */

import { ClockService } from "./service";
import type { SourceEnvironment } from "../../../sourcekit/host/sourceEnvironment";
import { TemplateSourceIpc } from "../../../sourcekit/host/templateSourceIpc";
import type { TemplateSourceHandle, TemplateSourceOptions } from "../../../sourcekit/host/templateSourceIpc";

/**
 * Register the Clock IPC channels.
 * @param options the window access, template host and logger
 * @param env the IPC of the platform
 * @returns a handle for power-event integration
 */
export function registerClockIpc(
  options: TemplateSourceOptions,
  env: SourceEnvironment,
): TemplateSourceHandle {
  const shared = new TemplateSourceIpc(options, env.ipc, "clock");
  // The card never says "connected": there is nothing to be connected to, so the badge stays hidden.
  const service = new ClockService({ onCard: (card) => shared.publishCard(card, false) });

  shared.handle("clock:start", async (primary, secondary, minimal) => {
    await shared.start(null, () => service.start({ style: { primary, secondary }, minimal }));
  });

  shared.on("clock:setStyle", (primary, secondary, minimal) =>
    service.setStyle({ style: { primary, secondary }, minimal }),
  );

  return shared.register(service);
}
