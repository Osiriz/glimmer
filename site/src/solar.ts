/** The invented API of the website: its answer, and what an own content source makes of it, with the code of the app. */

import type { DataValue } from "../../src/sources/customapi/answer";
import { buildBody, recordGraphs } from "../../src/sources/customapi/body";
import { CustomapiHistory } from "../../src/sources/customapi/history";
import { CUSTOMAPI_GRAPH_INTERVALS } from "../../src/sources/customapi/intervals";
import type { CustomapiCard, CustomapiSetup, NumberDisplay, Path } from "../../src/sources/customapi/model";
import { PLAIN_ENTRIES, PLAIN_FIGURE } from "../../src/sources/customapi/constants";
import type { CardStyle } from "../../src/shared/appearance/cardStyle";

const path = (...keys: string[]): Path => keys.map((key) => ({ step: "key", key }));
const number = (changes: Partial<NumberDisplay>): NumberDisplay => ({ ...PLAIN_FIGURE, ...changes });
const PERCENT = { type: "plain", unit: "%", factor: 1, decimals: 0 } as const;
const INTERVAL_S = 30;

/** What the visitor would click together in the editor of the app. */
const SETUP: CustomapiSetup = {
  title: "Solar",
  intervalS: INTERVAL_S,
  cards: [
    {
      type: "values",
      title: "Roof",
      fields: [
        {
          label: "Power",
          path: path("power"),
          display: number({
            show: "graph",
            min: 0,
            format: { type: "plain", unit: "kW", factor: 0.001, decimals: 2 },
          }),
        },
        {
          label: "Battery",
          path: path("battery"),
          display: number({
            show: "bar",
            max: 100,
            format: PERCENT,
            alert: { when: "below", warn: 30, critical: 10 },
          }),
        },
        { label: "Grid", path: path("grid"), display: { kind: "boolean", meaning: "good" } },
      ],
    },
    {
      type: "values",
      title: "Humidity",
      fields: [
        {
          label: "",
          path: path("rooms"),
          display: {
            ...PLAIN_ENTRIES,
            show: "table",
            name: { path: path("name"), display: { kind: "text" } },
            columns: [
              {
                label: "",
                path: path("humidity"),
                display: number({
                  show: "bar",
                  max: 100,
                  format: PERCENT,
                  alert: { when: "above", warn: 65, critical: 80 },
                }),
              },
            ],
          },
        },
      ],
    },
  ],
};

/** What the invented API answers (a type alias, because an interface does not fit DataValue). */
export type SolarAnswer = {
  readonly power: number;
  readonly battery: number;
  readonly grid: boolean;
  readonly rooms: { name: string; humidity: number }[];
};

/** The answer the page starts with. */
export const ANSWER: SolarAnswer = {
  power: 3020,
  battery: 82,
  grid: true,
  rooms: [
    { name: "Cellar", humidity: 68 },
    { name: "Bathroom", humidity: 57 },
    { name: "Bedroom", humidity: 45 },
  ],
};

/** The graph of one display: what the API answered in the last hour. */
export class SolarFeed {
  private readonly history = new CustomapiHistory(INTERVAL_S * 1000);
  private at: number;

  constructor() {
    this.at = Date.now();
    for (let step = CUSTOMAPI_GRAPH_INTERVALS; step > 0; step--) {
      const power = Math.round(ANSWER.power - 560 + 560 * Math.cos(step / 15) + 170 * Math.sin(step / 3.1));
      recordGraphs(this.history, SETUP, { ...ANSWER, power }, this.at - step * INTERVAL_S * 1000);
    }
  }

  /**
   * Take an answer and make the card.
   * @param answer the answer
   * @param style the colours
   * @returns the card
   */
  card(answer: DataValue, style: CardStyle): CustomapiCard {
    // Every answer counts as the next one in time, so that the graph moves on with each change.
    this.at += INTERVAL_S * 1000;
    recordGraphs(this.history, SETUP, answer, this.at);
    return { style, roundSection: 0, body: buildBody(SETUP, answer, this.history, this.at, false) };
  }
}

let feed: SolarFeed | null = null;

/**
 * The card for the display at the top, with values that move.
 * @param style the colours
 * @param _now unused
 * @param step the step
 * @returns the card
 */
export function solarCard(style: CardStyle, _now: number, step: number): CustomapiCard {
  feed ??= new SolarFeed();
  return feed.card({ ...ANSWER, power: Math.round(2900 + 420 * Math.sin(step / 4)) }, style);
}
