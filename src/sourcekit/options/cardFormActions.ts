/**
 * What the form of a card source does in the app window: save, start the card, recolour it, remove the secret.
 * The page of the server does the same in `server/web/ui/sourceForm.ts`, over HTTP.
 *
 * A secret is only ever sent to the main process, which encrypts it. It is never kept in the renderer, in localStorage
 * or in the logs.
 */

import type * as z from "zod";
import { isViewOpen } from "../../renderer/activeView";
import { onAppStyleChange } from "../../renderer/appThemeForm";
import { logger } from "../../renderer/elements";
import { ipcErrorMessage } from "../../renderer/ipcErrors";
import { saveSettings } from "../../renderer/settings";
import { state } from "../../renderer/state";
import { setSecretStored } from "../../renderer/trayModes";
import type { AppStyle } from "../../shared/appearance/appTheme";
import type { MessageKey } from "../../shared/i18n/messages";
import { t } from "../../shared/i18n/translate";
import type { SourceSettings, TemplateMode } from "../../shared/settings";
import { cardColors, type ColorKeys } from "../form/cardLook";
import { askSource, storeSecret } from "./cardBridge";
import type { CardForm } from "./cardForm";
import {
  removeStoredSecret,
  setCardConnected,
  startTemplateCard,
  type TemplateCardBridge,
  wireCardSignals,
} from "./templateCard";

/** What a source with a stored secret adds. */
export interface CardSecretSpec {
  /** The calls to the main process. */
  readonly store: {
    readonly status: () => Promise<unknown>;
    readonly clearSecret: () => Promise<unknown>;
  };
  /** The answer of the main process about the stored secret. */
  readonly status: z.ZodType<{ hasKey: boolean }>;
  /** Whether the card needs it; false for a login that a server may ask for. */
  readonly required: boolean;
  /** Shown after it was removed. */
  readonly removed: MessageKey;
}

/** What differs between the sources. */
export interface CardFormActionsSpec<K extends keyof SourceSettings> {
  /** The source; the own cards have their editor instead. */
  readonly mode: Exclude<TemplateMode, "customapi">;
  /** Name of the source in log lines, e.g. "Steam". */
  readonly label: string;
  readonly form: CardForm<K>;
  readonly bridge: TemplateCardBridge;
  /** Only for a source that keeps a secret. */
  readonly secret?: CardSecretSpec;
  /** Only for a card with colours of its own. */
  readonly look?: {
    readonly colors: ColorKeys;
    /** Give the running card its colours and its theme (no new request). */
    readonly restyle: (colors: AppStyle, saved: Pick<SourceSettings, K>) => void;
  };
  /** Pass changed settings on that the running card takes without a new start, besides its colours. */
  readonly apply?: (patch: Readonly<Partial<Pick<SourceSettings, K>>>) => void;
  /** Only for a card whose content is picked in the form with controls (feeds, a server). */
  readonly content?: {
    /** The settings with it: a card on the display starts again when they change, and leaves when nothing is picked. */
    readonly keys: readonly K[];
    /** Shown when nothing is picked. */
    readonly empty: MessageKey;
  };
  /** Works out the start from the saved settings and the colours of the card, null when they are not complete. */
  readonly start: (saved: Pick<SourceSettings, K>, colors: AppStyle) => (() => Promise<unknown>) | null;
}

/** What the app does with the form (a row of `TEMPLATE_SOURCES`). */
export interface CardFormActions {
  readonly autoLoad: () => Promise<void>;
  /** Only for a source that keeps a secret. */
  readonly refreshStatus?: () => Promise<boolean>;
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
  const { mode, label, form, bridge, secret, look, content } = spec;
  /** The user asked for the card while nothing was picked: it starts with the first pick. */
  let awaited = false;

  /** @returns the colours the card shows now */
  const colors = (): AppStyle =>
    look === undefined ? form.appColors : cardColors(form.draft, look.colors, form.appColors);

  /**
   * Ask whether the secret is stored and show it in the form and the tray menu.
   * @param secretSpec the secret of the source
   * @returns whether it is; false when that could not be read
   */
  const readStatus = async (secretSpec: CardSecretSpec): Promise<boolean> => {
    try {
      const { hasKey } = secretSpec.status.parse(await secretSpec.store.status());
      form.setStored(hasKey);
      setSecretStored(mode, hasKey);
      return hasKey;
    } catch (error) {
      logger.warn(`${label} status unreadable: ${ipcErrorMessage(error)}`);
      return false;
    }
  };

  /** @returns whether the card is on the display now */
  const isRunning = (): boolean => state.screenMode === mode && isViewOpen();

  /**
   * Start the card from the saved settings.
   * @returns false when they are not complete, so there was nothing to start
   */
  const load = async (): Promise<boolean> => {
    const start = spec.start(form.settings, colors());
    if (start === null) return false;
    awaited = false;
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
    return true;
  };

  /** Start the card the user asked for, or say that there is nothing to show. */
  const loadOrTell = async (): Promise<void> => {
    if ((await load()) || content === undefined) return;
    awaited = true;
    form.say(t(content.empty));
  };

  /** Save what was entered, then start the card. */
  const submit = async (): Promise<void> => {
    form.say("");
    if (secret !== undefined) await readStatus(secret);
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
    if (secret !== undefined && result.secrets.length > 0) {
      form.secretStored();
      await readStatus(secret);
    }
    await loadOrTell();
  };

  /**
   * Remove a secret the card can do without: a card on the display starts again (it may have stopped at a refused one).
   * @param optional the secret
   */
  const removeOptional = async (optional: CardSecretSpec): Promise<void> => {
    try {
      await optional.store.clearSecret();
      form.say(t(optional.removed));
    } catch (error) {
      form.say(ipcErrorMessage(error), true);
      return;
    }
    await readStatus(optional);
    if (isRunning()) await load();
  };

  /**
   * Remove the secret the card needs: it leaves the display.
   * @param required the secret
   * @returns resolves once it is done
   */
  const removeRequired = (required: CardSecretSpec): Promise<void> =>
    removeStoredSecret({
      source: mode,
      clear: () => required.store.clearSecret(),
      setStatus: (text) => form.say(text),
      message: t(required.removed),
      refresh: () => readStatus(required),
    });

  /** The content of the card changed: a card on the display starts again with it, or leaves when nothing is left. */
  const contentChanged = async (): Promise<void> => {
    if (!isRunning() && !(awaited && state.screenMode === mode)) return;
    if (isRunning() && spec.start(form.settings, colors()) === null) {
      bridge.stop();
      state.activeView = null;
      setCardConnected(false);
    }
    await loadOrTell();
  };

  /** Give the running card the colours and settings of the form. */
  const restyle = (): void => {
    look?.restyle(colors(), form.settings);
  };

  return {
    ...(secret === undefined ? {} : { refreshStatus: () => readStatus(secret) }),
    autoLoad: async () => {
      awaited = false;
      if (secret === undefined || (await readStatus(secret)) || !secret.required) await load();
    },
    wire: () => {
      form.onSubmit = () => void submit();
      form.onChange = (patch) => {
        saveSettings();
        if (content?.keys.some((key) => key in patch) === true) {
          // That nothing is picked may no longer be true.
          form.say("");
          void contentChanged();
          return;
        }
        spec.apply?.(patch as Partial<Pick<SourceSettings, K>>);
        restyle();
      };
      form.onAsk = async (channel, args) => {
        try {
          return { ok: true, value: await askSource(channel, args) };
        } catch (error) {
          const text = ipcErrorMessage(error);
          logger.warn(`${label}: ${channel} failed: ${text}`);
          return { ok: false, text };
        }
      };
      if (secret !== undefined) {
        form.onRemoveSecret = () => (secret.required ? removeRequired(secret) : removeOptional(secret));
      }
      if (look !== undefined) {
        // The card follows the colours of the app. Its own settings stay as they are, so there is nothing to save.
        onAppStyleChange((appColors) => {
          form.showAppColors(appColors);
          if (form.read()[look.colors.follow as K] === true) restyle();
        });
      }
      wireCardSignals(mode, bridge);
    },
  };
}
