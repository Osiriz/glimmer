/**
 * What the form of a card source with a stored secret does in the app window: save, start the card, remove the secret.
 * The page of the server does the same in `server/web/ui/sourceForm.ts`, over HTTP.
 *
 * A secret is only ever sent to the main process, which encrypts it. It is never kept in the renderer, in localStorage
 * or in the logs.
 */

import type * as z from "zod";
import { isViewOpen } from "../../renderer/activeView";
import { logger } from "../../renderer/elements";
import { ipcErrorMessage } from "../../renderer/ipcErrors";
import { saveSettings } from "../../renderer/settings";
import { state } from "../../renderer/state";
import { setSecretStored } from "../../renderer/trayModes";
import type { MessageKey } from "../../shared/i18n/messages";
import { t } from "../../shared/i18n/translate";
import type { SourceSettings, TemplateMode } from "../../shared/settings";
import { storeSecret } from "./cardBridge";
import type { CardForm } from "./cardForm";
import {
  removeStoredSecret,
  startTemplateCard,
  type TemplateCardBridge,
  wireCardSignals,
} from "./templateCard";

/** What differs between the sources. */
export interface CardFormActionsSpec<K extends keyof SourceSettings> {
  /** The source; the own cards have their editor instead. */
  readonly mode: Exclude<TemplateMode & Parameters<typeof setSecretStored>[0], "customapi">;
  /** Name of the source in log lines, e.g. "Steam". */
  readonly label: string;
  readonly form: CardForm<K>;
  readonly bridge: TemplateCardBridge & {
    readonly status: () => Promise<unknown>;
    readonly clearSecret: () => Promise<unknown>;
  };
  /** The answer of the main process about the stored secret. */
  readonly status: z.ZodType<{ hasKey: boolean }>;
  /** Whether the card needs the secret, or also runs without one (a login that a server may ask for). */
  readonly secret: "required" | "optional";
  /** Shown after the secret was removed. */
  readonly secretRemoved: MessageKey;
  /** Works out the start from the saved settings, null when they are not complete. */
  readonly start: (saved: Partial<Pick<SourceSettings, K>>) => (() => Promise<unknown>) | null;
}

/** What the app does with the form (a row of `TEMPLATE_SOURCES`). */
export interface CardFormActions {
  readonly autoLoad: () => Promise<void>;
  readonly refreshStatus: () => Promise<boolean>;
  readonly wire: () => void;
}

/**
 * Tie the form of a source to its card.
 * @param spec what differs for this source
 * @returns what the app does with it
 */
export function cardFormActions<K extends keyof SourceSettings>(
  spec: CardFormActionsSpec<K>,
): CardFormActions {
  const { mode, label, form, bridge } = spec;

  /**
   * Ask whether the secret is stored and show it in the form and the tray menu.
   * @returns whether it is; false when that could not be read
   */
  const refreshStatus = async (): Promise<boolean> => {
    try {
      const { hasKey } = spec.status.parse(await bridge.status());
      form.setStored(hasKey);
      setSecretStored(mode, hasKey);
      return hasKey;
    } catch (error) {
      logger.warn(`${label} status unreadable: ${ipcErrorMessage(error)}`);
      return false;
    }
  };

  /** Start the card from the saved settings, if they are complete. */
  const load = async (): Promise<void> => {
    const start = spec.start(form.read());
    if (start === null) return;
    const setStatus = (text: string): void => form.say(text);
    const problem = await startTemplateCard({
      mode,
      label,
      bridge,
      loadButton: form.loadButton,
      setStatus,
      start,
    });
    if (problem !== null) form.say(problem, true);
  };

  /** Save what was entered, then start the card. */
  const submit = async (): Promise<void> => {
    form.say("");
    await refreshStatus();
    const result = form.check();
    if (!result.ok) {
      form.say(t("web.error.invalid"), true);
      return;
    }
    // Saved before the card starts: a failed start must not leave a secret without its address.
    form.keep(result.patch);
    saveSettings();
    try {
      for (const call of result.secrets) await storeSecret(call);
    } catch (error) {
      form.say(ipcErrorMessage(error), true);
      return;
    }
    if (result.secrets.length > 0) {
      form.clearSecret();
      await refreshStatus();
    }
    await load();
  };

  /** Remove a secret the card can do without: a card on the display starts again (it may have stopped at a refused one). */
  const removeOptional = async (): Promise<void> => {
    try {
      await bridge.clearSecret();
      form.say(t(spec.secretRemoved));
    } catch (error) {
      form.say(ipcErrorMessage(error), true);
      return;
    }
    await refreshStatus();
    if (state.screenMode === mode && isViewOpen()) await load();
  };

  /**
   * Remove the secret the card needs: it leaves the display.
   * @returns resolves once it is done
   */
  const removeRequired = (): Promise<void> =>
    removeStoredSecret({
      source: mode,
      clear: () => bridge.clearSecret(),
      setStatus: (text) => form.say(text),
      message: t(spec.secretRemoved),
      refresh: refreshStatus,
    });

  return {
    refreshStatus,
    autoLoad: async () => {
      const stored = await refreshStatus();
      if (stored || spec.secret === "optional") await load();
    },
    wire: () => {
      form.onSubmit = () => void submit();
      form.onRemoveSecret = spec.secret === "optional" ? removeOptional : removeRequired;
      wireCardSignals(mode, bridge);
    },
  };
}
