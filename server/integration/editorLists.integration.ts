/** The lists in the editor of the Custom API, in a real browser: which entries, and what is shown of each. */

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Locator } from "playwright-core";
import { describe, expect, it } from "vitest";
import { t } from "../../src/shared/i18n/translate";
import { eventually } from "../src/testUtils";
import { withEditor } from "./editorSteps";
import type { OpenEditor } from "./editorSteps";
import { networkAddress, useServer } from "./testServer";

useServer();

const DEVICES = [
  { name: "Alpha", power: 120, room: "Hall" },
  { name: "Bravo", power: 40, room: "Attic" },
  { name: "Charlie", power: 300, room: "Hall" },
];
/** When each of the devices was seen, in hours before now. */
const SEEN_HOURS_AGO = [1, 30, 3];

/**
 * The devices with the time they were seen.
 * @returns the entries; the times go by the present
 */
const seenDevices = (): object[] =>
  DEVICES.map((device, index) => ({
    ...device,
    seen: new Date(Date.now() - (SEEN_HOURS_AGO[index] ?? 0) * 3_600_000).toISOString(),
  }));

/**
 * Many devices, more than the display has room for.
 * @param count how many
 * @returns the entries
 */
const manyDevices = (count: number): object[] =>
  Array.from({ length: count }, (_, index) => ({ name: `Device ${index}`, power: index }));

/**
 * @param key the name of an attribute
 * @returns its path, as it is saved
 */
const pathTo = (key: string): object[] => [{ step: "key", key }];

/**
 * @param dialog the editor
 * @returns the attributes of the open lists
 */
const attributesIn = (dialog: Locator): Locator => dialog.locator(".capi-part .capi-field");

/**
 * @param row the row of a value, a list or an attribute
 * @param name the end of the key of a control in the line of the row, such as "look"
 * @returns the control
 */
const inLine = (row: Locator, name: string): Locator =>
  row.locator(`:scope > .capi-field-row [data-focus$=" ${name}"]`);

/**
 * @param row the row of a value, a list or an attribute
 * @returns its current value
 */
const nowOf = (row: Locator): Promise<string | null> =>
  row.locator(":scope > .capi-field-row > .capi-now").textContent();

/**
 * @param row the row of a value, a list or an attribute
 * @returns what is said about it
 */
const hintOf = (row: Locator): Promise<string | null> => row.locator(":scope > .capi-hint").textContent();

/**
 * @param rows the rows of values, lists or attributes
 * @returns their names on the card
 */
async function namesOf(rows: Locator): Promise<string[]> {
  return Promise.all((await rows.all()).map((row) => inLine(row, "name").inputValue()));
}

/**
 * Pick an entry of a dropdown as a user does: the dropdown has the focus then, not the field used before.
 * @param control the dropdown
 * @param entry its value or its text
 */
async function choose(control: Locator, entry: string | { label: string }): Promise<void> {
  await control.focus();
  await control.selectOption(entry);
}

/**
 * @param dialog the editor
 * @param shown how many entries are shown
 * @param total how many there are
 */
async function expectShown(dialog: Locator, shown: number, total: number): Promise<void> {
  expect(await dialog.locator(".capi-counted").textContent()).toBe(
    t("customapi.entriesOf", { shown, total }),
  );
}

/**
 * Show another attribute of the entries.
 * @param dialog the editor
 * @param name the name of the attribute
 */
async function addAttribute(dialog: Locator, name: string): Promise<void> {
  const label = t("customapi.addField", { name });
  await dialog.locator(".capi-attributes").getByRole("button", { name: label, exact: true }).click();
}

/**
 * The change was refused because of a number that cannot be used: it is said, and the field has the focus.
 * @param editor the editor
 * @param field the field with the number
 */
async function expectStopped(editor: OpenEditor, field: Locator): Promise<void> {
  expect(await editor.message.textContent()).toBe(t("customapi.numberInvalid"));
  expect(await field.and(field.page().locator(":focus")).count()).toBe(1);
}

/**
 * Load a sample of another API in the open editor.
 * @param editor the editor
 * @param answer the answer of the API, JSON or XML
 * @param use what is done then
 */
async function withSample(editor: OpenEditor, answer: string, use: () => Promise<void>): Promise<void> {
  const http = createServer((_request, response) => void response.end(answer));
  const address = networkAddress();
  await new Promise<void>((resolve) => {
    http.listen(0, address, resolve);
  });
  const { dialog } = editor;
  try {
    const { port } = http.address() as AddressInfo;
    await dialog.locator(".capi-address input").fill(`http://${address}:${port}/other`);
    await dialog.locator(".capi-source button[type=submit]").click();
    await use();
  } finally {
    http.close();
  }
}

/**
 * Put the power of the first device on the section, with its options open.
 * @param editor the editor
 * @returns the dropdown that says how its entry is found
 */
async function addPower(editor: OpenEditor): Promise<Locator> {
  const { dialog, control, fields, toggle } = editor;
  await dialog.getByLabel(t("customapi.search"), { exact: true }).fill("power");
  await toggle("power");
  await inLine(fields.first(), "more").click();
  return control(" entry1");
}

describe("the conditions of a list", () => {
  it("keep a typed value when another comparison is picked", () =>
    withEditor({ devices: DEVICES }, async ({ dialog, control, toggle, save }) => {
      await toggle("devices");
      await control("addFilter").click();
      await choose(control("filter0 path"), { label: "power" });
      await choose(control("filter0 op"), "above");
      await control("filter0 value").fill("100");
      await expectShown(dialog, 2, 3);
      await choose(control("filter0 op"), "below");
      expect(await control("filter0 value").inputValue()).toBe("100");
      await expectShown(dialog, 1, 3);
      expect((await save()).cards).toMatchObject([
        { fields: [{ display: { filters: [{ path: pathTo("power"), op: "below", value: "100" }] } }] },
      ]);
    }));

  it("suggest the texts of the sample, and start anew with another attribute", () =>
    withEditor({ devices: DEVICES }, async ({ dialog, control, toggle }) => {
      await toggle("devices");
      await control("addFilter").click();
      await choose(control("filter0 path"), { label: "room" });
      const suggested = await dialog.locator(".capi-filter datalist option").all();
      expect(await Promise.all(suggested.map((each) => each.getAttribute("value")))).toEqual([
        "Attic",
        "Hall",
      ]);
      await control("filter0 value").fill("hall");
      await expectShown(dialog, 2, 3);
      await choose(control("filter0 path"), { label: "name" });
      expect(await control("filter0 op").inputValue()).toBe("is");
      expect(await control("filter0 value").inputValue()).toBe("");
      await expectShown(dialog, 3, 3);
      expect(await hintOf(dialog.locator(".capi-filter"))).toBe(t("customapi.filterIdle"));
    }));

  it("compare a time with a number of hours, which is more than 0", () =>
    withEditor({ devices: seenDevices() }, async ({ dialog, control, toggle }) => {
      await toggle("devices");
      await control("addFilter").click();
      await choose(control("filter0 path"), { label: "seen" });
      await choose(control("filter0 op"), "last");
      await control("filter0 value").fill("2");
      await expectShown(dialog, 1, 3);
      await control("filter0 value").fill("0");
      expect(await hintOf(dialog.locator(".capi-filter"))).toBe(t("customapi.hoursInvalid"));
      await expectShown(dialog, 1, 3);
      await control("filter0 value").fill("4");
      await expectShown(dialog, 2, 3);
    }));

  it("do not take a value over that is no number, and keep the section open until it is changed", () =>
    withEditor({ devices: DEVICES }, async (editor) => {
      const { dialog, control, toggle } = editor;
      const sections = dialog.locator(".capi-tab:not(.capi-tab-new)");
      const value = control("filter0 value");
      await toggle("devices");
      await control("addFilter").click();
      await choose(control("filter0 path"), { label: "power" });
      await value.fill("100");
      await value.fill("1x");
      expect(await value.getAttribute("aria-invalid")).toBe("true");
      expect(await hintOf(dialog.locator(".capi-filter"))).toBe(t("customapi.numberInvalid"));
      await expectShown(dialog, 2, 3);
      await dialog.locator(".capi-tab-new").click();
      expect(await sections.count()).toBe(1);
      await expectStopped(editor, value);
      // What was typed for one attribute says nothing about another one.
      await choose(control("filter0 path"), { label: "room" });
      expect(await value.inputValue()).toBe("");
      await dialog.locator(".capi-tab-new").click();
      expect(await sections.count()).toBe(2);
    }));

  it("keep what was typed in the others when one is removed, and come back with undo", () =>
    withEditor({ devices: DEVICES }, async ({ dialog, control, toggle, undo }) => {
      await toggle("devices");
      await control("addFilter").click();
      await choose(control("filter0 path"), { label: "power" });
      await control("filter0 value").fill("200");
      await control("addFilter").click();
      await choose(control("filter1 path"), { label: "room" });
      await control("filter1 value").fill("Hall");
      await expectShown(dialog, 1, 3);
      await control("filter0 remove").click();
      expect(await dialog.locator(".capi-filter").count()).toBe(1);
      expect(await control("filter0 value").inputValue()).toBe("Hall");
      await expectShown(dialog, 2, 3);
      await undo();
      expect(await control("filter0 value").inputValue()).toBe("200");
      expect(await control("filter1 value").inputValue()).toBe("Hall");
      await expectShown(dialog, 1, 3);
    }));

  it("are not removed while another one has a number that cannot be used, but that one is", () =>
    withEditor({ devices: DEVICES }, async (editor) => {
      const { dialog, control, toggle } = editor;
      await toggle("devices");
      await control("addFilter").click();
      await control("addFilter").click();
      await choose(control("filter1 path"), { label: "power" });
      await control("filter1 value").fill("1x");
      await control("filter0 remove").click();
      expect(await dialog.locator(".capi-filter").count()).toBe(2);
      await expectStopped(editor, control("filter1 value"));
      await control("filter1 remove").click();
      expect(await dialog.locator(".capi-filter").count()).toBe(1);
      expect(await dialog.locator("[data-unusable]").count()).toBe(0);
    }));
});

describe("the order of a list", () => {
  it("goes by an attribute in both directions, or is the one of the answer", () =>
    withEditor({ devices: DEVICES }, async ({ dialog, control, toggle, save }) => {
      const first = dialog.locator(".capi-name-now");
      await toggle("devices");
      expect(await control(" direction").count()).toBe(0);
      await choose(control(" sort"), { label: "power" });
      expect(await first.textContent()).toBe("Bravo");
      await choose(control(" direction"), "down");
      expect(await first.textContent()).toBe("Charlie");
      // Another attribute keeps the direction.
      await choose(control(" sort"), { label: "name" });
      expect(await control(" direction").inputValue()).toBe("down");
      expect((await save()).cards).toMatchObject([
        { fields: [{ display: { sort: { path: pathTo("name"), descending: true } } }] },
      ]);
      await choose(control(" sort"), "");
      expect(await first.textContent()).toBe("Alpha");
      expect(await control(" direction").count()).toBe(0);
      expect((await save()).cards).toMatchObject([{ fields: [{ display: { sort: null } }] }]);
    }));
});

describe("the number calculated from a list", () => {
  it("is made of an attribute, except for the count", () =>
    withEditor(
      { devices: DEVICES.map((device, index) => ({ ...device, ports: index + 1 })) },
      async ({ control, fields, toggle, save }) => {
        const list = fields.first();
        await toggle("devices");
        await choose(inLine(list, "look"), "single");
        expect(await nowOf(list)).toBe("3");
        expect(await control(" of").count()).toBe(0);
        await choose(control(" fn"), "sum");
        expect(await nowOf(list)).toBe("460");
        await choose(control(" of"), { label: "ports" });
        expect(await nowOf(list)).toBe("6");
        await choose(control(" fn"), "max");
        expect(await nowOf(list)).toBe("3");
        expect((await save()).cards).toMatchObject([
          { fields: [{ display: { show: "single", fn: "max", of: pathTo("ports") } }] },
        ]);
      },
    ));

  it("has a format, which stays with another calculation", () =>
    withEditor({ devices: DEVICES }, async ({ control, fields, toggle, save }) => {
      const list = fields.first();
      await toggle("devices");
      await choose(inLine(list, "look"), "single");
      await choose(control(" fn"), "sum");
      await control("number unit").fill("kW");
      await control("number customapi.factor").fill("0.001");
      await choose(control("number customapi.decimals"), "2");
      expect(await nowOf(list)).toMatch(/^0\.46\s*kW$/);
      await choose(control(" fn"), "max");
      expect(await nowOf(list)).toMatch(/^0\.30\s*kW$/);
      expect((await save()).cards).toMatchObject([
        { fields: [{ display: { number: { format: { unit: "kW", factor: 0.001, decimals: 2 } } } }] },
      ]);
    }));

  it("keeps its look while one of its limits cannot be used", () =>
    withEditor({ devices: DEVICES }, async (editor) => {
      const { control, fields, toggle } = editor;
      const look = inLine(fields.first(), "look");
      const limit = control("number customapi.warn");
      await toggle("devices");
      await choose(look, "single");
      await limit.fill("5x");
      await choose(look, "table");
      expect(await look.inputValue()).toBe("single");
      expect(await limit.inputValue()).toBe("5x");
      await expectStopped(editor, limit);
      await limit.fill("5");
      await choose(look, "table");
      expect(await look.inputValue()).toBe("table");
    }));
});

describe("the attributes of the entries", () => {
  it("are added at the end, and each is offered once", () =>
    withEditor({ devices: DEVICES }, async ({ dialog, toggle }) => {
      const attributes = attributesIn(dialog);
      const offered = dialog.locator(".capi-attributes button");
      await toggle("devices");
      expect(await namesOf(attributes)).toEqual(["Power", "Room"]);
      expect(await offered.count()).toBe(0);
      await inLine(attributes.first(), "remove").click();
      expect(await offered.allTextContents()).toEqual(["+ power"]);
      await addAttribute(dialog, "power");
      expect(await namesOf(attributes)).toEqual(["Room", "Power"]);
      expect(await offered.count()).toBe(0);
    }));

  it("have a name and a look of their own", () =>
    withEditor({ devices: DEVICES }, async ({ dialog, toggle, save }) => {
      const [power, room] = [attributesIn(dialog).nth(0), attributesIn(dialog).nth(1)];
      await toggle("devices");
      await inLine(power, "name").fill("Watt");
      await choose(inLine(power, "look"), "bar");
      expect(await inLine(power, "name").inputValue()).toBe("Watt");
      expect(await nowOf(power)).toBe("120");
      expect(await nowOf(room)).toBe("Hall");
      expect((await save()).cards).toMatchObject([
        {
          fields: [
            {
              display: {
                columns: [
                  { label: "Watt", path: pathTo("power"), display: { kind: "number", show: "bar" } },
                  { label: "Room", path: pathTo("room"), display: { kind: "text" } },
                ],
              },
            },
          ],
        },
      ]);
    }));

  it("are moved with the arrow keys and with the buttons, with the names typed for them", () =>
    withEditor({ devices: seenDevices() }, async ({ dialog, toggle, save }) => {
      const attributes = attributesIn(dialog);
      await toggle("devices");
      await inLine(attributes.nth(0), "name").fill("Watt");
      await inLine(attributes.nth(0), "grip").press("ArrowDown");
      expect(await namesOf(attributes)).toEqual(["Room", "Watt", "Seen"]);
      // The grip goes with its attribute, so the key can be pressed again.
      await dialog.page().keyboard.press("ArrowDown");
      expect(await namesOf(attributes)).toEqual(["Room", "Seen", "Watt"]);
      await inLine(attributes.nth(2), "more").click();
      const [up, down] = ["up", "down"].map((way) => attributes.nth(2).locator(`[data-focus$=" ${way}"]`));
      expect(await down?.isDisabled()).toBe(true);
      await up?.click();
      expect(await namesOf(attributes)).toEqual(["Room", "Watt", "Seen"]);
      expect((await save()).cards).toMatchObject([
        { fields: [{ display: { columns: [{ label: "Room" }, { label: "Watt" }, { label: "Seen" }] } }] },
      ]);
    }));

  it("are moved with the mouse", () =>
    withEditor({ devices: seenDevices() }, async ({ dialog, toggle }) => {
      const attributes = attributesIn(dialog);
      await toggle("devices");
      expect(await namesOf(attributes)).toEqual(["Power", "Room", "Seen"]);
      await inLine(attributes.nth(2), "grip").dragTo(attributes.nth(0).locator(".capi-path"));
      expect(await namesOf(attributes)).toEqual(["Seen", "Power", "Room"]);
      await inLine(attributes.nth(0), "grip").dragTo(attributes.nth(1).locator(".capi-path"));
      expect(await namesOf(attributes)).toEqual(["Power", "Seen", "Room"]);
    }));

  it("are removed by the name they have now, and come back with undo", () =>
    withEditor({ devices: DEVICES }, async ({ dialog, message, toggle, undo }) => {
      const attributes = attributesIn(dialog);
      await toggle("devices");
      await inLine(attributes.first(), "name").fill("Watt");
      await inLine(attributes.last(), "name").fill("Place");
      await inLine(attributes.first(), "remove").click();
      expect(await namesOf(attributes)).toEqual(["Place"]);
      expect(await message.textContent()).toBe(t("customapi.removed", { name: "Watt" }));
      await undo();
      expect(await namesOf(attributes)).toEqual(["Watt", "Place"]);
    }));

  it("get a number when the list is drawn as columns and has none", () => {
    const readings = [1, 2].map((id) => ({ name: `R${id}`, a: "x", b: "y", c: "z", level: id }));
    return withEditor({ readings }, async ({ dialog, fields, toggle }) => {
      const attributes = attributesIn(dialog);
      await toggle("readings");
      expect(await namesOf(attributes)).toEqual(["A", "B", "C"]);
      await choose(inLine(fields.first(), "look"), "chart");
      expect(await namesOf(attributes)).toEqual(["A", "B", "C", "Level"]);
    });
  });

  it.each(["table", "tiles", "chart"])(
    "are picked when a number becomes a %s and none is picked yet",
    (look) =>
      withEditor({ devices: [] }, async (editor) => {
        const { dialog, fields, toggle } = editor;
        const list = fields.first();
        await toggle("devices");
        await choose(inLine(list, "look"), "single");
        await withSample(editor, JSON.stringify({ devices: DEVICES }), async () => {
          await eventually(async () => expect(await nowOf(list)).toBe("3"));
          await choose(inLine(list, "look"), look);
          expect(await dialog.locator(".capi-name-now").textContent()).toBe("Alpha");
          expect(await namesOf(attributesIn(dialog))).toEqual(["Power", "Room"]);
        });
      }),
  );
});

describe("the name of an entry", () => {
  it("is any attribute, and a time is written as one or as a text", () =>
    withEditor({ devices: seenDevices() }, async ({ dialog, control, toggle, save }) => {
      const first = dialog.locator(".capi-name-now");
      await toggle("devices");
      expect(await first.textContent()).toBe("Alpha");
      expect(await control(" entryNameLook").count()).toBe(0);
      await choose(control(" entryName"), { label: "room" });
      expect(await first.textContent()).toBe("Hall");
      await choose(control(" entryName"), { label: "seen" });
      expect(await control(" entryNameLook").inputValue()).toBe("relative");
      expect(await control("entryName customapi.pattern").count()).toBe(0);
      await choose(control(" entryNameLook"), "clock");
      expect(await first.textContent()).toMatch(/\d:\d\d/);
      expect((await save()).cards).toMatchObject([
        {
          fields: [{ display: { name: { path: pathTo("seen"), display: { kind: "time", show: "clock" } } } }],
        },
      ]);
      // Only a text has an expression.
      await choose(control(" entryNameLook"), "text");
      await control("entryName customapi.pattern").fill("^(\\d{4})");
      const year = String(new Date(Date.now() - 3_600_000).getUTCFullYear());
      await eventually(async () => expect(await first.textContent()).toBe(year));
    }));
});

describe("what an entry of a list is", () => {
  it("is found in an object of objects and in lists beside each other", () =>
    withEditor(
      {
        disks: { sda: { used: 10 }, sdb: { used: 60 } },
        hours: { hour: ["08:00", "09:00", "10:00"], temp: [4, 5, 7] },
      },
      async ({ dialog, control, fields, toggle }) => {
        await toggle("disks");
        expect(await nowOf(fields.first())).toBe("2");
        expect(await dialog.locator(".capi-name-now").textContent()).toBe("sda");
        // There is only one way to read it.
        expect(await control(" form").count()).toBe(0);
        await toggle("disks");
        await toggle("hours");
        expect(await nowOf(fields.first())).toBe("3");
        expect(await namesOf(attributesIn(dialog))).toEqual(["Temp"]);
      },
    ));

  it.each([
    ["map", "<sda><used>10</used></sda><sdb><used>60</used></sdb>", 2],
    ["columns", "<hour>8</hour><hour>9</hour><hour>10</hour><t>4</t><t>5</t><t>7</t>", 3],
  ])("is a choice in XML, also when it could be a %s, and picks the attributes anew", (form, inside, count) =>
    withEditor({}, async (editor) => {
      const { dialog, control, fields, toggle } = editor;
      const answer = `<answer><things>${inside}</things><more>1</more></answer>`;
      await withSample(editor, answer, async () => {
        await dialog.locator(".capi-row", { hasText: "things" }).first().waitFor();
        await toggle("things");
        const paths = attributesIn(dialog).locator(".capi-path");
        const picked = await paths.allTextContents();
        expect(await control(" form").inputValue()).toBe(form);
        expect(await nowOf(fields.first())).toBe(String(count));
        await choose(control(" form"), "list");
        expect(await nowOf(fields.first())).toBe("1");
        expect(await paths.allTextContents()).not.toEqual(picked);
        await choose(control(" form"), form);
        expect(await nowOf(fields.first())).toBe(String(count));
        expect(await paths.allTextContents()).toEqual(picked);
      });
    }),
  );

  it("does not change while a number of the list cannot be used", () =>
    withEditor({}, async (editor) => {
      const { dialog, control, toggle } = editor;
      const answer = "<answer><things><a><used>1</used></a><b><used>2</used></b></things></answer>";
      await withSample(editor, answer, async () => {
        await dialog.locator(".capi-row", { hasText: "things" }).first().waitFor();
        await toggle("things");
        await control("addFilter").click();
        await choose(control("filter0 path"), { label: "used" });
        await control("filter0 value").fill("1x");
        await choose(control(" form"), "list");
        expect(await control(" form").inputValue()).toBe("map");
        await expectStopped(editor, control("filter0 value"));
      });
    }));
});

describe("a list that is on a section twice", () => {
  it("keeps the options of both apart when one of them moves", () =>
    withEditor({ devices: DEVICES }, async ({ control, fields, toggle, save }) => {
      const [first, second] = [fields.nth(0), fields.nth(1)];
      await toggle("devices");
      await control("duplicate").click();
      await choose(inLine(second, "look"), "single");
      await inLine(second, "name").fill("How many");
      await inLine(second, "grip").press("ArrowUp");
      expect(await namesOf(fields)).toEqual(["How many", "Devices"]);
      expect(await inLine(first, "look").inputValue()).toBe("single");
      expect(await inLine(second, "look").inputValue()).toBe("table");
      expect((await save()).cards).toMatchObject([
        {
          fields: [
            { label: "How many", display: { show: "single" } },
            { label: "Devices", display: { show: "table" } },
          ],
        },
      ]);
    }));

  it("stays while a number of the other one cannot be used, which itself can go", () =>
    withEditor({ devices: DEVICES }, async (editor) => {
      const { control, fields, toggle } = editor;
      const [first, second] = [fields.nth(0), fields.nth(1)];
      await toggle("devices");
      await control("duplicate").click();
      await choose(inLine(second, "look"), "single");
      if ((await second.locator(".capi-part").count()) === 0) await inLine(second, "more").click();
      const limit = second.locator('[data-focus$="number customapi.warn"]');
      await limit.fill("5x");
      await inLine(first, "remove").click();
      expect(await fields.count()).toBe(2);
      await expectStopped(editor, limit);
      await inLine(first, "grip").press("ArrowDown");
      expect(await inLine(first, "look").inputValue()).toBe("table");
      await expectStopped(editor, limit);
      await inLine(second, "remove").click();
      expect(await fields.count()).toBe(1);
      expect(await inLine(first, "look").inputValue()).toBe("table");
    }));
});

describe("a list without room for everything", () => {
  it("says how many entries are left out, until fewer are shown", () =>
    withEditor({ devices: manyDevices(40) }, async ({ control, fields, toggle }) => {
      const list = fields.first();
      await toggle("devices");
      expect(await nowOf(list)).toBe("40");
      const count = Number(/\d+/.exec((await hintOf(list)) ?? "")?.[0]);
      expect(count).toBeGreaterThan(0);
      expect(count).toBeLessThan(40);
      expect(await hintOf(list)).toBe(t("customapi.entriesHidden", { count }));
      await control("addFilter").click();
      await choose(control("filter0 path"), { label: "power" });
      await choose(control("filter0 op"), "below");
      await control("filter0 value").fill("3");
      expect(await hintOf(list)).toBe("");
      expect(await nowOf(list)).toBe("3");
    }));

  it("counts only the sample when the list is longer", () =>
    withEditor({ devices: manyDevices(150) }, async ({ dialog, fields, toggle }) => {
      const list = fields.first();
      await toggle("devices");
      expect(await nowOf(list)).toBe("100+");
      expect(await dialog.locator(".capi-counted").textContent()).toBe(
        t("customapi.entriesOfSample", { shown: 100, total: 100, whole: 150 }),
      );
      const count = Number(/\d+/.exec((await hintOf(list)) ?? "")?.[0]);
      expect(count).toBeLessThan(100);
      expect(await hintOf(list)).toBe(t("customapi.entriesHiddenSample", { count }));
    }));

  it("names the attributes that are left out", () => {
    const long = "a rather long text for one cell";
    const devices = ["Alpha", "Bravo"].map((name) => ({ name, a: long, b: long, c: long, d: long, e: long }));
    return withEditor({ devices }, async ({ dialog, fields, toggle }) => {
      await toggle("devices");
      await addAttribute(dialog, "d");
      await addAttribute(dialog, "e");
      await inLine(attributesIn(dialog).last(), "name").fill("Last one");
      const said = [1, 2, 3, 4].map((shown) =>
        t("customapi.columnsHidden", { names: ["A", "B", "C", "D", "Last one"].slice(shown).join(", ") }),
      );
      expect(said).toContain(await hintOf(fields.first()));
    });
  });

  it("says that an empty one has nothing to choose from", () =>
    withEditor({ devices: [] }, async ({ dialog, control, fields, toggle }) => {
      await toggle("devices");
      expect(await nowOf(fields.first())).toBe("0");
      await expectShown(dialog, 0, 0);
      expect(await dialog.locator(".capi-part > .capi-hint").textContent()).toBe(t("customapi.noEntries"));
      expect(await control("addFilter").count()).toBe(0);
      expect(await control(" sort").count()).toBe(0);
      expect(await control(" entryName").count()).toBe(0);
    }));
});

describe("a value inside a list", () => {
  it("is found by the name or by the place of its entry, and its options stay open", () =>
    withEditor({ devices: DEVICES }, async (editor) => {
      const { fields, save } = editor;
      const entry = await addPower(editor);
      const place = t("customapi.position", { number: 1 });
      expect(await entry.locator("option").allTextContents()).toEqual(["[name = Alpha]", place]);
      await choose(entry, { label: place });
      expect(await nowOf(fields.first())).toBe("120");
      expect(await inLine(fields.first(), "more").getAttribute("aria-expanded")).toBe("true");
      expect(await entry.locator("option:checked").textContent()).toBe(place);
      expect((await save()).cards).toMatchObject([
        { fields: [{ path: [...pathTo("devices"), { step: "index", index: 0 }, ...pathTo("power")] }] },
      ]);
    }));

  it("keeps its entry while one of its numbers cannot be used", () =>
    withEditor({ devices: DEVICES }, async (editor) => {
      const { control } = editor;
      const entry = await addPower(editor);
      const before = await entry.inputValue();
      await control("customapi.warn").fill("5x");
      await choose(entry, { label: t("customapi.position", { number: 1 }) });
      expect(await entry.inputValue()).toBe(before);
      await expectStopped(editor, control("customapi.warn"));
    }));
});
