# The website

One page on [GitHub Pages](https://osiriz.github.io/glimmer/). Why it is built this way: [D111](../docs/decisions.md#d111-the-website-one-page-on-github-pages-that-runs-the-real-cards-2026-12-27).

```
npm run start:site   # http://localhost:4173/, built again with every reload
npm run build:site   # into site/dist/
```

| File                             | What it is                                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------------------------ |
| `index.html`, `styles.css`       | The page. All texts except those of the sources are in the HTML.                                 |
| `src/main.ts`                    | Connects everything: the display, the content list, the colors, the buttons.                     |
| `src/screen.ts`, `src/bridge.ts` | A display with the card pages of the app in a frame, and what hands them their cards.            |
| `src/demo.ts`, `src/solar.ts`    | The invented cards. Typed by the app.                                                            |
| `src/sources.ts`                 | The list of content sources with their texts.                                                    |
| `src/delta.ts`                   | Whole pictures against changed regions, with `PixelDiff` of the app.                             |
| `src/check.ts`                   | "Does yours work?": the display picked over WebUSB or in a list, judged by the app's own code.   |
| `src/systems.ts`                 | "Choose your system": the two cards and the guides that unfold below them.                       |
| `src/field.ts`                   | The lights in the background.                                                                    |
| `lineup.mjs`                     | The displays drawn to scale. Follows the table in the [README](../README.md#supported-displays). |
| `allow.mjs`, `setup.mjs`         | The moving guides: "How to allow the file" on Windows, and the first start with Docker.          |
| `src/guide.ts`                   | The order of their scenes.                                                                       |
| `public/`                        | Fonts (with their licenses) and pictures.                                                        |
| `shots.mjs`                      | Takes the pictures in `public/images/` again, after a change of the sensor card or the page top. |

[The workflow](../.github/workflows/pages.yml) publishes every change on `main`. Once, in the settings of the repository: **Pages › Build and deployment › Source: GitHub Actions**.
