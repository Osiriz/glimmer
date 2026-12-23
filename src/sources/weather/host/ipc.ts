/**
 * IPC handlers of the Weather content source: place search and start/stop of
 * the polling service together with the template view. There are no
 * credentials. What all template sources share (stop, view position, capture,
 * "painted" relay) is in templateSourceIpc.ts. Every handler authorizes its
 * sender and validates its arguments; the place picked in the renderer is
 * checked again here.
 *
 * Platform-neutral: the IPC and network come in the environment (sourceEnvironment.ts), so the
 * Docker variant registers the same module.
 */

import type { SourceEnvironment } from "../../../sourcekit/host/sourceEnvironment";
import { TemplateSourceIpc } from "../../../sourcekit/host/templateSourceIpc";
import type { TemplateSourceHandle, TemplateSourceOptions } from "../../../sourcekit/host/templateSourceIpc";
import { findPlaces } from "./api";
import { WeatherService } from "./service";

/**
 * Register the Weather IPC channels.
 * @param options the window access, template host and logger
 * @param env the IPC and network of the platform
 * @returns a handle for power-event integration
 */
export function registerWeatherIpc(
  options: TemplateSourceOptions,
  env: SourceEnvironment,
): TemplateSourceHandle {
  const shared = new TemplateSourceIpc(options, env.ipc, "weather");
  const service = new WeatherService({
    fetchFn: env.fetchFn,
    // The badge in the main window shows whether real, fresh forecast data is on the card.
    onCard: (card) => shared.publishCard(card, card.kind === "forecast" && !card.stale),
    log: options.log,
  });

  // The search term is sent to Open-Meteo's geocoding API; it is neither logged nor kept.
  shared.handle("weather:search", (query) =>
    findPlaces(env.fetchFn, query, (report) =>
      options.log.warn(`Weather: the place search failed (${report}).`),
    ),
  );

  shared.handle("weather:start", async (latitude, longitude, timeZone, name) => {
    // The schema of the channel is the validation: the service only gets a checked place.
    await shared.start(null, () => service.start({ latitude, longitude, timeZone, name }));
  });

  return shared.register(service);
}
