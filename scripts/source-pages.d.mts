// The types of source-pages.mjs for the tests.
export function cardPages(root: string): { name: string; dir: string }[];
/** index.html and card.css of a card page with the shared parts they ask for. */
export function cardMarkup(dir: string): string;
export function cardStyles(dir: string): string;
export function appPage(root: string): string;

/** The style sheet of the app window with the one of every source that has an editor. */
export function appStyles(root: string): string;
