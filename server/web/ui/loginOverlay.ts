/**
 * The login window over the configuration page: when a login ended while the page was open (12 hours, a restart, a
 * logout in another tab, a changed PIN), it covers everything, so nothing can be read behind it. The page stays as it
 * is underneath, half-filled forms included, and goes on after the login.
 */

import type { LoginApi } from "../login";
import { el } from "../../../src/sourcekit/form/dom";
import { mountLoginWindow } from "./loginWindow";

/** The window. */
export interface LoginOverlay {
  /** Cover the page, unless it is covered already. */
  show(): void;
  /** Resolves when nothing covers the page (at once when nothing does). */
  gone(): Promise<void>;
}

/**
 * Make the window.
 * @param api the requests of the login
 * @param isLoggedIn asks the server whether the browser is logged in (another tab may have done it)
 * @param onDone called after the login
 * @returns the window
 */
export function createLoginOverlay(
  api: LoginApi,
  isLoggedIn: () => Promise<boolean>,
  onDone: () => void,
): LoginOverlay {
  let covered: Promise<void> | null = null;
  const show = (): void => {
    if (covered !== null) return;
    const dialog = el("dialog", { class: "login-screen", attrs: { closedby: "none" } });
    covered = new Promise((resolve) => {
      const finish = (): void => {
        if (covered === null) return;
        covered = null;
        document.removeEventListener("visibilitychange", lookAgain);
        dialog.remove();
        resolve();
        onDone();
      };
      const lookAgain = (): void => {
        if (document.hidden) return;
        void isLoggedIn().then((loggedIn) => {
          if (loggedIn) finish();
        });
      };
      document.addEventListener("visibilitychange", lookAgain);
      // Esc must not uncover the page; some browsers close a dialog at the second one in any case.
      dialog.addEventListener("cancel", (event) => event.preventDefault());
      dialog.addEventListener("close", () => {
        if (covered !== null) dialog.showModal();
      });
      document.body.append(dialog);
      dialog.showModal();
      mountLoginWindow(dialog, { api, ended: true, onDone: finish });
    });
  };
  return { show, gone: async () => covered ?? undefined };
}
