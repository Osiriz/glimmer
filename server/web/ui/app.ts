/**
 * The page: the window of the Windows app in a browser. The shell (`index.html`) has its structure; this file fills it:
 * the connection, the preview, the dropdown of the sources and the form of the chosen one, and the settings dialog.
 * Thin DOM code that only puts the tested parts (`check.ts` of the sources, `api.ts`, `view.ts`) on the screen.
 *
 * Two pages open at once show the same thing: the server tells every page when the state, the display or the picture
 * changed (`/api/events`), and a form that nobody has typed into is drawn again from the new state.
 */

import { applyTranslations } from "../../../src/renderer/i18n";
import { wireModalDialog } from "../../../src/renderer/controls/modalDialog";
import { setLanguage, t } from "../../../src/shared/i18n/translate";
import { describeRefresh } from "../../../src/shared/content/refreshRate";
import { screenModeTitle } from "../../../src/shared/settings";
import { type FetchFn, createApi } from "../api";
import { type FormMode, SOURCE_GROUPS } from "../formModes";
import { LANGUAGE_STORAGE_KEY, pageLanguage, readLanguagePreference } from "../pageLanguage";
import type { PageState } from "../state";
import { displayNeedsAttention, displayText, problemText } from "../view";
import type { Context } from "./context";
import { byId, el } from "./dom";
import { secureLinks, wireInfo } from "./info";
import { mountPreview } from "./preview";
import { mountSettingsDialog } from "./settingsDialog";
import { type FormView, sourceForm } from "./sourceForm";
import { SOURCE_FORMS } from "./sourceForms";
import { showAppColors } from "./theme";

/** The state of the badge in the top bar for a state of the display. */
const BADGE_STATES = {
  connecting: "connecting",
  connected: "connected",
  notResponding: "error",
  missing: "error",
  locked: "error",
  notASerialPort: "error",
  error: "error",
  stopped: "idle",
} as const;

/** The short text of the badge for a state of the display (the long one is in the display card). */
const BADGE_TEXTS = {
  connecting: "connection.connecting",
  connected: "connection.connectedBadge",
  notResponding: "connection.failed",
  missing: "connection.failed",
  locked: "connection.failed",
  notASerialPort: "connection.failed",
  error: "connection.failed",
  stopped: "connection.notConnected",
} as const;

/**
 * Start the page.
 * @param send the `fetch` of the browser
 * @param openEvents opens the event stream of the server
 */
export function startApp(send: FetchFn, openEvents: (url: string) => EventSource): void {
  const preference = readLanguagePreference(window.localStorage.getItem(LANGUAGE_STORAGE_KEY));
  const language = pageLanguage(preference, navigator.languages);
  setLanguage(language);
  document.documentElement.lang = language;
  document.title = t("app.title");
  applyTranslations();
  secureLinks(document);
  for (const infoButton of document.querySelectorAll<HTMLButtonElement>(".info-btn")) {
    wireInfo(infoButton, byId(infoButton.getAttribute("aria-controls") ?? ""));
  }
  wireModalDialog(
    byId<HTMLDialogElement>("about-dialog"),
    byId<HTMLButtonElement>("about-open"),
    byId<HTMLButtonElement>("about-close"),
  );

  const api = createApi(send);
  const offline = byId("offline");
  const load = async (): Promise<PageState | null> => {
    const answer = await api.state();
    offline.hidden = answer.ok;
    if (!answer.ok) offline.textContent = t(problemText(answer.problem).key);
    return answer.ok ? answer.value : null;
  };
  const begin = (): void => {
    void load().then((first) => {
      if (first !== null) build(offline, first, api, load, openEvents);
      else setTimeout(begin, 3000);
    });
  };
  begin();
}

/**
 * Build the page from the first state.
 * @param offline the banner
 * @param first the state
 * @param api the calls
 * @param load reads the state
 * @param openEvents opens the event stream
 */
function build(
  offline: HTMLElement,
  first: PageState,
  api: ReturnType<typeof createApi>,
  load: () => Promise<PageState | null>,
  openEvents: (url: string) => EventSource,
): void {
  let state = first;
  let selected: FormMode | null = null;
  let form: FormView | null = null;
  let notice: { readonly text: string; readonly failed: boolean } | null = null;

  const ctx: Context = {
    api,
    state: () => state,
    notify: (text, failed) => {
      notice = { text, failed };
    },
    refresh: async () => {
      const next = await load();
      if (next === null) return;
      state = next;
      update();
    },
  };

  const save = async (patch: Record<string, unknown>): Promise<void> => {
    const answer = await api.saveSettings(patch);
    if (!answer.ok) {
      const problem = problemText(answer.problem);
      offline.textContent = t(problem.key, problem.params);
    }
    offline.hidden = answer.ok;
    if (answer.ok) await ctx.refresh();
  };

  const modes = (): FormMode[] =>
    state.modes.map((entry) => entry.mode).filter((mode): mode is FormMode => mode in SOURCE_FORMS);

  const preview = mountPreview();
  const settings = mountSettingsDialog({
    save: (patch) => void save(patch),
    rotatable: modes(),
    systemLanguage: pageLanguage("system", navigator.languages),
    onLanguage: () => window.location.reload(),
  });

  const sourceSelect = byId<HTMLSelectElement>("screen-mode");
  const formHost = byId("source-form");

  const drawSource = (): void => {
    const offered = modes();
    selected =
      selected !== null && offered.includes(selected)
        ? selected
        : (offered.find((m) => m === state.mode) ??
          offered.find((m) => m === state.settings.screenMode) ??
          offered[0] ??
          null);
    sourceSelect.replaceChildren(
      ...SOURCE_GROUPS.flatMap((group) => {
        const present = group.modes.filter((mode) => offered.includes(mode));
        if (present.length === 0) return [];
        const optgroup = el("optgroup", { attrs: { label: t(group.label) } });
        for (const mode of present) {
          const option = el("option", { text: screenModeTitle(mode), attrs: { value: mode } });
          option.selected = mode === selected;
          optgroup.append(option);
        }
        return [optgroup];
      }),
    );
  };

  const drawRefresh = (): void => {
    if (selected === null) return;
    const info = describeRefresh(selected, state.settings.galleryDurationSec);
    byId("refresh-label").textContent = info.label;
    byId("refresh-value").textContent = info.value;
  };

  const drawForm = (): void => {
    formHost.replaceChildren();
    form = null;
    drawRefresh();
    if (selected === null) return;
    form = sourceForm(selected, ctx, notice);
    notice = null;
    formHost.append(form.root);
  };

  sourceSelect.addEventListener("change", () => {
    selected = modes().find((mode) => mode === sourceSelect.value) ?? selected;
    drawForm();
  });

  const drawConnection = (): void => {
    const display = state.display.state;
    const badge = byId("connection-badge");
    badge.dataset["state"] = BADGE_STATES[display];
    byId("connection-text").textContent = t(BADGE_TEXTS[display]);
    byId("device-target").textContent = state.display.target;
    const status = byId("device-status");
    status.textContent = t(displayText(display));
    status.classList.toggle("form-status-error", displayNeedsAttention(display));
  };

  const update = (): void => {
    drawConnection();
    showAppColors(state.settings);
    preview.show(state);
    settings.show(state);
    if (form === null || !form.dirty()) {
      drawSource();
      drawForm();
    }
  };

  byId("refresh-preview-btn").addEventListener("click", () => {
    preview.reload();
    void ctx.refresh();
  });

  update();
  preview.reload();

  const events = openEvents("api/events");
  events.addEventListener("state", () => void ctx.refresh());
  events.addEventListener("display", () => void ctx.refresh());
  events.addEventListener("frame", () => preview.reload());
  events.addEventListener("open", () => void ctx.refresh());
  events.addEventListener("error", () => {
    offline.textContent = t("web.offline");
    offline.hidden = false;
  });
}
