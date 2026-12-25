/**
 * IPC handlers of the calendar content source: adding and deleting a calendar, start/stop of the service together with
 * the template view, and the card colours. What all template sources share (stop, view position, capture, "painted"
 * relay) is in templateSourceIpc.ts. Every handler authorizes its sender and validates its arguments.
 *
 * An address or a file comes in once, is stored encrypted and is never handed out again.
 *
 * Platform-neutral: the IPC, network, encryption and data folder come in the environment (sourceEnvironment.ts), so the
 * Docker variant registers the same module.
 */

import { errorCode } from "../../../core/security";
import { t } from "../../../shared/i18n/translate";
import type { SourceEnvironment } from "../../../sourcekit/host/sourceEnvironment";
import { TemplateSourceIpc } from "../../../sourcekit/host/templateSourceIpc";
import type { TemplateSourceHandle, TemplateSourceOptions } from "../../../sourcekit/host/templateSourceIpc";
import type { CalendarAdded } from "../model";
import { addAddress, addFile } from "./add";
import type { AddDeps } from "./add";
import { CalendarService } from "./service";
import { CalendarStore } from "./store";

/**
 * The time zone of the host, asked every time: the user may travel.
 * @returns its IANA name
 */
function hostZone(): string {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/**
 * Register the calendar IPC channels.
 * @param options the window access, template host and logger
 * @param env the IPC, network, encryption and data folder of the platform
 * @returns a handle for power-event integration
 */
export function registerCalendarIpc(
  options: TemplateSourceOptions,
  env: SourceEnvironment,
): TemplateSourceHandle {
  const { log } = options;
  const shared = new TemplateSourceIpc(options, env.ipc, "calendar");
  const store = new CalendarStore(env, log);
  const service = new CalendarService({
    fetchFn: env.fetchFn,
    store,
    // The badge in the main window shows whether real, fresh events are on the card.
    onCard: (card) => shared.publishCard(card, card.body.kind === "agenda" && !card.body.stale),
    log,
    zone: hostZone,
  });
  const deps: AddDeps = {
    fetchFn: env.fetchFn,
    store,
    onFailure: (report) => log.warn(`Calendar: a calendar could not be added (${report}).`),
    now: Date.now,
    zone: hostZone,
  };

  /**
   * Word a failed file operation: its message quotes the path, so the log and the user get its code. An error without a
   * code (no encryption) has a translated message already.
   * @param run the operation
   * @param key the text for the user
   * @returns the answer of the operation
   */
  const guarded = async <T>(
    run: () => Promise<T>,
    key: "error.secretNotSaved" | "error.secretNotDeleted",
  ): Promise<T> => {
    try {
      return await run();
    } catch (error) {
      const code = errorCode(error);
      log.warn(`Calendar: the store failed (${code}).`);
      throw code === "unknown" ? error : new Error(t(key, { code }), { cause: error });
    }
  };

  // One after the other: two at once would both see the same free place and the same missing duplicate.
  let last: Promise<unknown> = Promise.resolve();
  const add = (listed: readonly string[], run: () => Promise<CalendarAdded>): Promise<CalendarAdded> => {
    const added = last.then(() =>
      guarded(async () => {
        await store.makeRoom(listed, Date.now());
        return run();
      }, "error.secretNotSaved"),
    );
    last = added.catch(() => undefined);
    return added;
  };

  shared.handle("calendar:add", (address, listed) => add(listed, () => addAddress(deps, address, listed)));
  shared.handle("calendar:import", (name, text, listed) =>
    add(listed, () => addFile(deps, name, text, listed)),
  );
  shared.handle("calendar:remove", async (id) => {
    service.forget(id);
    await guarded(() => store.remove(id), "error.secretNotDeleted");
  });

  let starts = 0;
  shared.handle("calendar:start", async (entries, hue, hue2, theme) => {
    starts += 1;
    const own = starts;
    await shared.start(null, () => {
      // The first load of the page takes a while: an older list must not come back after a newer one.
      if (own === starts) service.start(entries, { hue, hue2, theme });
    });
    // Not waited for: the card does not depend on it, and a failure is logged there.
    void store.prune(
      entries.map(({ id }) => id),
      Date.now(),
    );
  });

  shared.on("calendar:setStyle", (hue, hue2, theme) => service.setStyle({ hue, hue2, theme }));

  return shared.register(service);
}
