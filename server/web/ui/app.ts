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
import { deviceNotes } from "../../../src/shared/display/deviceNotes";
import { describeRefresh } from "../../../src/shared/content/refreshRate";
import { screenModeTitle } from "../../../src/shared/settings";
import { type FetchFn, type Result, createApi } from "../api";
import { createLoginApi } from "../login";
import { OWN_CARDS_MAX, ownModes, ownNames } from "../../../src/sources/customapi/ownCards";
import { type PageMode, readPageMode, SOURCE_GROUPS } from "../formModes";
import { keptCardList, keptCards, openOwnCard } from "../sources/customapi/form";
import { LANGUAGE_STORAGE_KEY, pageLanguage, readLanguagePreference } from "../pageLanguage";
import type { PageState } from "../state";
import { displayNeedsAttention, displayText, formSource, problemText } from "../view";
import type { Context } from "./context";
import { el } from "../../../src/sourcekit/form/dom";
import { byId } from "./dom";
import { secureLinks, wireInfo } from "../../../src/sourcekit/form/info";
import { type LoginOverlay, createLoginOverlay } from "./loginOverlay";
import { mountPinChange } from "./pinChange";
import { mountPreview } from "./preview";
import { mountReport } from "./report";
import { mountSettingsDialog } from "./settingsDialog";
import { type FormView, sourceForm } from "./sourceForm";
import { showAppColors } from "./theme";
import { mountTransfers } from "./transfers";
import { mountUpdateCheck } from "./updateCheck";
import { mountWebsiteSetup } from "./websiteSetup";

/** The time until the page tries to reach the server again. */
const RETRY_MS = 3000;

/** The state of the badge in the top bar for a state of the display. */
const BADGE_STATES = {
  connecting: "connecting",
  connected: "connected",
  notResponding: "error",
  unsupported: "error",
  unrecognised: "error",
  missing: "error",
  locked: "error",
  notASerialPort: "error",
  noPermission: "error",
  error: "error",
  stopped: "idle",
} as const;

/** The short text of the badge for a state of the display (the long one is in the display card). */
const BADGE_TEXTS = {
  connecting: "connection.connecting",
  connected: "connection.connectedBadge",
  notResponding: "connection.failed",
  unsupported: "connection.failed",
  unrecognised: "connection.failed",
  missing: "connection.failed",
  locked: "connection.failed",
  notASerialPort: "connection.failed",
  noPermission: "connection.failed",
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

  const built: { page: ReturnType<typeof build> | null } = { page: null };
  const loginApi = createLoginApi(send);
  const login = createLoginOverlay(
    loginApi,
    async () => (await send("api/state").catch(() => null))?.ok === true,
    () => built.page?.refresh(),
  );
  // Whatever the page asks for: an answer that wants a login brings up the login window.
  const api = createApi(async (input, init) => {
    const response = await send(input, init);
    if (response.status === 401) login.show();
    return response;
  });
  byId("log-out").addEventListener("click", () => {
    void loginApi.logOut().then(() => window.location.reload());
  });
  mountReport(() => api.report());
  const offline = byId("offline");
  const load = async (): Promise<PageState | null> => {
    const answer = await api.state();
    offline.hidden = answer.ok;
    if (!answer.ok) {
      const problem = problemText(answer.problem);
      offline.textContent = t(problem.key, problem.params);
    }
    return answer.ok ? answer.value : null;
  };
  const begin = (): void => {
    void load().then((first) => {
      if (first === null) {
        setTimeout(() => void login.gone().then(begin), RETRY_MS);
        return;
      }
      const page = build(offline, first, api, load, openEvents, login);
      built.page = page;
      mountPinChange(loginApi, page.listenAgain);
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
 * @param login the window that covers the page when nobody is logged in any more
 * @returns how to read everything again, and how to open the event stream again (it belongs to a login)
 */
function build(
  offline: HTMLElement,
  first: PageState,
  api: ReturnType<typeof createApi>,
  load: () => Promise<PageState | null>,
  openEvents: (url: string) => EventSource,
  login: LoginOverlay,
): { readonly refresh: () => void; readonly listenAgain: () => void } {
  let state = first;
  let selected: PageMode | null = null;
  let form: FormView | null = null;
  /** What the last save said; it stays until another source is chosen, however often the form is drawn again. */
  let notice: { readonly text: string; readonly failed: boolean } | null = null;
  /** What the form was drawn from (see `formSource`); null draws it again in any case. */
  let drawnFrom: string | null = null;
  /** The entries of the dropdown and their names, as they were drawn. */
  let listed = "";
  /** The number of the newest read of the state: an answer that was overtaken is dropped. */
  let newestRead = 0;
  let newestRefresh: Promise<void> = Promise.resolve();

  const ctx: Context = {
    api,
    state: () => state,
    notify: (mode, text, failed) => {
      if (mode !== selected) return;
      notice = { text, failed };
      drawnFrom = null;
    },
    setUpWebsite: () => websiteSetup.open(),
    choose: (mode) => {
      selected = mode;
      notice = null;
      form = null;
    },
    refresh: () => {
      const read = ++newestRead;
      const run = async (): Promise<void> => {
        const next = await load();
        // Whoever waits goes on with the state afterwards: it has to be the new one.
        if (read !== newestRead) return newestRefresh;
        if (next === null) return;
        state = next;
        update();
      };
      newestRefresh = run();
      return newestRefresh;
    },
  };

  /**
   * Say in the settings dialog what became of a change made there.
   * @param call the running call
   */
  const finish = async (call: Promise<Result<unknown>>): Promise<void> => {
    const answer = await call;
    let failure = "";
    if (!answer.ok) {
      const problem = problemText(answer.problem);
      failure = t(problem.key, problem.params);
      offline.textContent = failure;
      // The controls go back to what is saved.
      settings.show(state);
      updates.show(state);
    }
    // The banner is behind the open dialog, so the dialog says it too.
    byId("settings-error").textContent = failure;
    offline.hidden = answer.ok;
    if (answer.ok) await ctx.refresh();
  };

  const websiteSetup = mountWebsiteSetup(
    api,
    (text) => {
      ctx.notify("website", text, true);
      update();
    },
    () => void ctx.refresh(),
  );

  const modes = (): PageMode[] =>
    state.modes.map(({ mode }) => readPageMode(mode)).filter((mode) => mode !== null);

  const transfers = mountTransfers(() => state);
  const preview = mountPreview(transfers.pictureShown);
  const settings = mountSettingsDialog({
    save: (patch) => void finish(api.saveSettings(patch)),
    setRetention: (running) => void finish(api.setRetention(running)),
    rotatable: modes,
    systemLanguage: pageLanguage("system", navigator.languages),
    onLanguage: () => window.location.reload(),
  });

  const updates = mountUpdateCheck({
    setAutomatic: (automatic) => void finish(api.setUpdateCheck(automatic)),
    check: () => api.checkForUpdate(),
    refresh: () => ctx.refresh(),
  });

  const sourceSelect = byId<HTMLSelectElement>("screen-mode");
  const formHost = byId("source-form");
  const newCard = byId<HTMLButtonElement>("own-card-new");
  newCard.addEventListener("click", () => openOwnCard(ctx));
  const showKeptCards = keptCardList(ctx);

  const drawSource = (): void => {
    const offered = modes();
    selected =
      selected !== null && offered.includes(selected)
        ? selected
        : (offered.find((m) => m === "website" && state.websiteRetrying) ??
          offered.find((m) => m === state.mode) ??
          offered.find((m) => m === state.settings.screenMode) ??
          offered[0] ??
          null);
    const { customapiCards } = state.settings;
    const names = ownNames(customapiCards);
    const own = { label: "customapi.group", modes: ownModes(customapiCards) } as const;
    sourceSelect.replaceChildren(
      ...[...SOURCE_GROUPS, own].flatMap((group) => {
        const present = group.modes.filter((mode) => offered.includes(mode));
        if (present.length === 0) return [];
        const optgroup = el("optgroup", { attrs: { label: t(group.label) } });
        for (const mode of present) {
          const option = el("option", { text: screenModeTitle(mode, names), attrs: { value: mode } });
          option.selected = mode === selected;
          optgroup.append(option);
        }
        return [optgroup];
      }),
    );
  };

  const drawRetry = (): void => {
    byId("website-retry").hidden = selected !== "website" || !state.websiteRetrying;
  };

  const drawRefresh = (): void => {
    if (selected === null) return;
    const info = describeRefresh(selected, state.settings.customapiCards, state.settings.galleryDurationSec);
    byId("refresh-label").textContent = info.label;
    byId("refresh-value").textContent = info.value;
  };

  const drawForm = (): void => {
    formHost.replaceChildren();
    drawnFrom = formSource(state);
    form = null;
    drawRefresh();
    drawRetry();
    if (selected === null) return;
    form = sourceForm(selected, ctx, notice);
    formHost.append(form.root);
  };

  sourceSelect.addEventListener("change", () => {
    notice = null;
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
    // What this display wants its user to know (decisions 3 and 4 of the display plan); only while it is connected.
    const notes = deviceNotes(state.display);
    const note = byId("device-notes");
    note.hidden = notes.length === 0 || display !== "connected";
    note.textContent = notes.map((key) => t(key)).join(" ");
  };

  /** Whether the page last said that the webpage is tried again. */
  let retrying = false;

  const update = (): void => {
    if (retrying && !state.websiteRetrying && selected === "website") {
      // It loads now, or was given up: what the last save said about it is out of date.
      notice = null;
      drawnFrom = null;
    }
    retrying = state.websiteRetrying;
    drawRetry();
    drawConnection();
    showAppColors(state.settings);
    preview.show(state);
    transfers.show(state);
    settings.show(state);
    updates.show(state);
    const kept = keptCards(state);
    showKeptCards(kept);
    newCard.disabled = state.settings.customapiCards.length + kept.length >= OWN_CARDS_MAX;
    const entries = JSON.stringify([modes(), ownNames(state.settings.customapiCards)]);
    if (entries !== listed) {
      listed = entries;
      const before = selected;
      drawSource();
      // The card of the form was deleted in another window.
      if (selected !== before) form = null;
    }
    if (form === null || (!form.dirty() && drawnFrom !== formSource(state))) {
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

  // Nobody sees the picture of a tab in the background: the newest one is loaded when the tab is shown again.
  const showPicture = (): void => {
    if (!document.hidden) preview.reload();
  };
  document.addEventListener("visibilitychange", showPicture);

  let events: EventSource | null = null;
  const listen = (): void => {
    events?.close();
    const opened = openEvents("api/events");
    events = opened;
    opened.addEventListener("state", () => void ctx.refresh());
    opened.addEventListener("display", () => void ctx.refresh());
    opened.addEventListener("frame", showPicture);
    transfers.listen(opened);
    opened.addEventListener("open", () => void ctx.refresh());
    opened.addEventListener("error", () => {
      if (events !== opened) return;
      offline.textContent = t("web.offline");
      offline.hidden = false;
      // The browser opens a lost connection again by itself, but not a stream that was answered with an HTTP error
      // (a proxy while the container restarts, or a login that ended).
      if (opened.readyState !== EventSource.CLOSED) return;
      // Asked only for the login window that a 401 brings up: the banner stays until the stream is open again.
      void api.state();
      setTimeout(() => {
        void login.gone().then(() => {
          if (events === opened) listen();
        });
      }, RETRY_MS);
    });
  };
  listen();
  return {
    refresh: () => {
      void ctx.refresh();
      showPicture();
    },
    listenAgain: listen,
  };
}
