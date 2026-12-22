/**
 * The entry of the page: hands the browser's `fetch` and `EventSource` to the app.
 */

import { startApp } from "./app";

startApp(
  (input, init) => fetch(input, init),
  (url) => new EventSource(url),
);
