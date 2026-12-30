/**
 * "Does yours work?": the visitor picks the display in the dialog of the browser (WebUSB) or in a list. The page only reads
 * the identity of the picked device and never opens it, so this works without WinUSB and for the serial displays too.
 */

import type { PortInfoLike } from "../../src/shared/display/deviceMatcher";
import type { DisplaySize } from "../../src/shared/display/panelDriver";
import {
  HID_PANEL_IDS,
  isUnsupportedPanel,
  matchPanel,
  SERIAL_PANEL_IDS,
  USB_PANEL_VENDORS,
  type PanelMatch,
} from "../../src/shared/display/panelModels";

const DOCS = "https://github.com/Osiriz/glimmer";
/** The serial number of the display Glimmer is tested on; its USB IDs alone belong to other models too (D7). */
const TESTED_SERIAL_NUMBER = "USB35INCHIPSV2";

/** The links below an answer. */
const LINKS = {
  start: { text: "Three steps to start", url: "#start" },
  report: { text: "Tell us if yours works", url: `${DOCS}/issues/new/choose` },
  driver: { text: "How to assign WinUSB", url: `${DOCS}#does-windows-need-a-driver` },
  models: { text: "All supported models", url: `${DOCS}#supported-displays` },
} as const;

/** What the page says about a display. */
interface Answer {
  readonly state: "tested" | "experimental" | "unsupported" | "unknown";
  readonly title: string;
  readonly text: string;
  readonly links: readonly (keyof typeof LINKS)[];
  /** The diagonal, when it is known: this display lights up in the drawing. */
  readonly inches?: string;
}

/** The parts of WebUSB that are used (TypeScript has no types for it). */
interface PickedDevice {
  readonly vendorId: number;
  readonly productId: number;
  readonly serialNumber?: string | null;
  readonly productName?: string | null;
  forget?(): Promise<void>;
}
interface UsbChooser {
  requestDevice(options: {
    filters: readonly { vendorId: number; productId?: number }[];
  }): Promise<PickedDevice>;
}

// ---- The answers ------------------------------------------------------------------------------

const TESTED: Answer = {
  state: "tested",
  title: "Yes. This is the one.",
  text: 'The Turing Smart Screen 3.5" (Rev. A) is the display Glimmer is built and tested on. Windows brings the driver along.',
  links: ["start"],
  inches: "3.5",
};

/**
 * The answer for a display that is built in but was never tried.
 * @param name what it is called
 * @param inches the diagonal, when it is known
 * @returns the answer
 */
function experimental(name: string, inches?: string): Answer {
  return {
    state: "experimental",
    title: "Most likely yes.",
    text: `${name}: the protocol is well known and built in. We do not own this display, so it is experimental until somebody tells us. Your report would help a lot.`,
    links: ["start", "report"],
    ...(inches ? { inches } : {}),
  };
}

/**
 * The answer for an experimental display with a plain USB connection.
 * @param name what it is called
 * @param inches the diagonal, when it is known
 * @returns the answer
 */
function experimentalUsb(name: string, inches?: string): Answer {
  const answer = experimental(name, inches);
  return {
    ...answer,
    text: `${answer.text} On Windows it needs WinUSB, which sometimes has to be assigned by hand.`,
    links: ["start", "driver", "report"],
  };
}

/** All models have the same USB ID, and the page does not open the display to ask which one it is. */
const BEADA_PANEL = experimentalUsb("BeadaPanel (NXElec), firmware 5.00 or later");

/** Other displays of the manufacturer use the same USB ID. */
const TROFEO: Answer = {
  state: "unknown",
  title: "Maybe.",
  text: 'Thermalright uses this ID for several displays. If it is the Trofeo Vision 6.86", it is supported experimentally: built from the known protocol, never tried on the real thing.',
  links: ["start", "report"],
};

const THERMALTAKE: Answer = {
  state: "experimental",
  title: "Supported, but experimental.",
  text: 'The Thermaltake 6" LCD Panel Kit is built from the known protocol and never tried on the real thing.',
  links: ["start", "report"],
};

const COOLER_MASTER: Answer = {
  state: "experimental",
  title: "Supported, but experimental.",
  text: 'The Cooler Master Core LCD 6" is built from the known protocol and never tried on the real thing. Close the software of the manufacturer first.',
  links: ["start", "report"],
};

const AIGO: Answer = {
  state: "experimental",
  title: "Supported, but experimental.",
  text: "AIGO's case screen is built from the known protocol and never tried on the real thing.",
  links: ["start", "report"],
};

const CORSAIR: Answer = {
  state: "experimental",
  title: "Supported, but experimental.",
  text: "The LCD caps of Corsair's coolers and water blocks are built from the known protocol and never tried on the real thing. Close iCUE first.",
  links: ["start", "report"],
};

/**
 * The answer for a display Glimmer cannot use.
 * @param text the reason
 * @returns the answer
 */
const unsupported = (text: string): Answer => ({
  state: "unsupported",
  title: "Sorry, not this one.",
  text,
  links: ["models"],
});

const NOTHING_PICKED: Answer = {
  state: "unknown",
  title: "No display picked.",
  text: "Was the list empty? Then the browser sees no device with an ID that Glimmer knows. Try another cable, because some only charge, and plug it into the device you are reading this on. Or pick your model from the list.",
  links: ["models"],
};
const NOT_ALLOWED: Answer = {
  state: "unknown",
  title: "The browser did not let us look.",
  text: "Pick your model from the list instead.",
  links: ["models"],
};

/**
 * The diagonal of a Rev C display.
 * @param size its picture, when the identity tells it
 * @returns the inches, undefined when several models are possible
 */
function revCInches(size: DisplaySize | undefined): string | undefined {
  if (size?.height === 1920) return "8.8";
  return size?.height === 800 ? "5" : undefined;
}

/**
 * The answer for a display the app recognises.
 * @param panel what the app knows of it
 * @param info what the device says about itself
 * @returns the answer
 */
function answerFor(panel: PanelMatch, info: PortInfoLike): Answer {
  if (panel.unsure && panel.protocol === "revC") {
    return {
      state: "unknown",
      title: "Maybe.",
      text: "The Turing displays of Rev. C use this ID, but so do small Linux boards. If it is one of these displays, it is supported experimentally.",
      links: ["start", "report"],
    };
  }
  switch (panel.protocol) {
    case "turingUsb":
      // The maker is only named where the product ID belongs to one maker alone.
      return experimentalUsb(
        `${panel.model.maker ? `${panel.model.maker} ` : ""}${panel.model.inches}"`,
        panel.model.inches,
      );
    case "beadaPanel":
      return BEADA_PANEL;
    case "revA":
      return info.serialNumber === TESTED_SERIAL_NUMBER
        ? {
            ...TESTED,
            text: 'It reports itself like the Turing Smart Screen 3.5" (Rev. A), the display Glimmer is built and tested on. Windows brings the driver along.',
          }
        : {
            // Other devices have this USB chip too.
            ...experimental("A relative of the Turing Smart Screen with the same USB chip"),
            title: "Good chances.",
          };
    case "revB":
      return experimental('XuanFang 3.5" (Rev. B)', "3.5");
    case "revC": {
      const inches = revCInches(panel.size);
      return experimental(inches ? `Turing ${inches}" (Rev. C)` : "A Turing display of Rev. C", inches);
    }
    case "revD":
      return experimental('Kipye Qiye 3.5" (Rev. D)', "3.5");
    case "weAct":
      return experimental('WeAct Studio Display FS V1 3.5"', "3.5");
    case "trofeo":
      return TROFEO;
    case "thermaltake":
      return THERMALTAKE;
    case "coolerMaster":
      return COOLER_MASTER;
    case "aigo":
      return AIGO;
    case "corsair":
      return CORSAIR;
  }
}

/**
 * The answer for a device that was picked in the dialog.
 * @param device the device
 * @returns the answer
 */
function answerForDevice(device: PickedDevice): Answer {
  const { vendorId, productId, serialNumber, productName } = device;
  const info: PortInfoLike = {
    usbVendorId: vendorId,
    usbProductId: productId,
    ...(serialNumber ? { serialNumber } : {}),
    ...(productName ? { productName } : {}),
  };
  if (isUnsupportedPanel(info))
    return unsupported("Its USB ID belongs to a family that Glimmer knows, but this model is not supported.");
  const panel = matchPanel({ getInfo: () => info });
  return panel ? answerFor(panel, info) : unsupported("Glimmer does not know this device.");
}

const TOO_SMALL = "It is too small or too flat for readable content.";
const OTHER_PROTOCOL = "It speaks a protocol of its own, which Glimmer does not know.";

/** The list for everybody without WebUSB or without the display at hand (README, "Supported displays"). */
const MODELS: readonly (readonly [name: string, answer: Answer])[] = [
  ['Turing Smart Screen 3.5" (Rev. A)', TESTED],
  ...[
    ['UsbPCMonitor 3.5"', "3.5"],
    ['UsbPCMonitor 5"', "5"],
    ['UsbPCMonitor 7"', "7"],
    ['XuanFang 3.5" (Rev. B)', "3.5"],
    ['Turing 2.1", round (Rev. C)', "2.1"],
    ['Turing 2.8", round (Rev. C)', "2.8"],
    ['Turing 5" (Rev. C)', "5"],
    ['Turing 8.8" V1.0 (Rev. C)', "8.8"],
    ['Kipye Qiye 3.5" (Rev. D)', "3.5"],
    ['WeAct Studio Display FS V1 3.5"', "3.5"],
  ].map(([name = "", inches]) => [name, experimental(name, inches)] as const),
  ['Turing/TURZX with plain USB, 2.1" to 14.5"', experimentalUsb("Turing/TURZX with plain USB")],
  [
    'Lian Li HydroShift II, Lancool 207 Digital, Vision 9.2" or Universal Screen 8.8"',
    experimentalUsb("These Lian Li displays"),
  ],
  ["BeadaPanel (NXElec)", BEADA_PANEL],
  ['Thermalright Trofeo Vision 6.86"', TROFEO],
  ['Thermaltake 6" LCD Panel Kit (View 600 TG)', THERMALTAKE],
  ['Cooler Master Core LCD 6"', COOLER_MASTER],
  ["AIGO case screen", AIGO],
  ["Corsair LCD cap (the coolers and water blocks)", CORSAIR],
  ['Turing/TURZX 1.6", 1.8" or 12.68"', unsupported(TOO_SMALL)],
  ['WeAct Studio 0.96"', unsupported(TOO_SMALL)],
  [
    'Turing/TURZX as a second monitor ("desktop" mode)',
    unsupported("This mode needs the driver of the manufacturer."),
  ],
  ["AX206 (AIDA64) photo frame", unsupported(OTHER_PROTOCOL)],
  ["ACEMAGIC S1 or Fuldho", unsupported(OTHER_PROTOCOL)],
  ["Waveshare or GUITION", unsupported("It needs a firmware or a driver of its own.")],
];

// ---- The page ---------------------------------------------------------------------------------

/** The elements of the check. */
export interface CheckParts {
  readonly button: HTMLButtonElement;
  readonly list: HTMLSelectElement;
  readonly result: HTMLElement;
  /** Says what the button does; for browsers without WebUSB it says that instead. */
  readonly note: HTMLElement;
  /** The drawing of all displays. */
  readonly lineup: Element | null;
}

/**
 * Light up the picked display in the drawing. The tested one is lit already.
 * @param lineup the drawing
 * @param answer the answer, null for none
 */
function mark(lineup: Element | null, answer: Answer | null): void {
  const inches = answer?.state === "tested" ? undefined : answer?.inches;
  for (const shape of lineup?.querySelectorAll<SVGElement>("[data-inches]") ?? []) {
    shape.classList.toggle("yours", shape.dataset["inches"] === inches);
  }
}

/**
 * Show an answer.
 * @param parts the elements
 * @param answer the answer
 */
function say(parts: CheckParts, answer: Answer): void {
  const { result, lineup } = parts;
  const title = document.createElement("h4");
  title.textContent = answer.title;
  const text = document.createElement("p");
  text.textContent = answer.text;
  const links = document.createElement("p");
  links.className = "links";
  for (const key of answer.links) {
    const link = document.createElement("a");
    link.textContent = LINKS[key].text;
    link.href = LINKS[key].url;
    links.append(link);
  }
  result.dataset["state"] = answer.state;
  result.replaceChildren(title, text, links);
  mark(lineup, answer);
}

/**
 * Let the visitor pick a device and read its identity.
 * @param usb WebUSB
 * @returns the answer
 */
async function ask(usb: UsbChooser): Promise<Answer> {
  try {
    const device = await usb.requestDevice({
      filters: [
        ...[...SERIAL_PANEL_IDS, ...HID_PANEL_IDS].map((ids) => ({
          vendorId: ids.usbVendorId,
          productId: ids.usbProductId,
        })),
        ...USB_PANEL_VENDORS.map((vendorId) => ({ vendorId })),
      ],
    });
    const answer = answerForDevice(device);
    // The page needs the permission no longer; whether giving it back works changes nothing for the answer.
    await device.forget?.().catch(() => undefined);
    return answer;
  } catch (error) {
    return error instanceof DOMException && error.name === "NotFoundError" ? NOTHING_PICKED : NOT_ALLOWED;
  }
}

/**
 * Bring the check to life.
 * @param parts its elements
 */
export function mountCheck(parts: CheckParts): void {
  const { button, list, result, note, lineup } = parts;
  const noAnswer = [...result.childNodes];
  MODELS.forEach(([name], i) => list.add(new Option(name, String(i))));
  // A reload may bring back the old choice without its answer.
  list.value = "";
  list.addEventListener("change", () => {
    // The first entry is no model, and its empty value would count as 0.
    const model = list.value === "" ? undefined : MODELS[Number(list.value)];
    if (model) {
      say(parts, model[1]);
      return;
    }
    delete result.dataset["state"];
    result.replaceChildren(...noAnswer);
    mark(lineup, null);
  });
  const usb = "usb" in navigator ? (navigator.usb as UsbChooser) : null;
  if (!usb) {
    button.hidden = true;
    note.textContent =
      "This browser cannot look at USB devices. Chrome and Edge on a computer can, or pick your model here.";
    return;
  }
  button.addEventListener("click", () => {
    void ask(usb).then((answer) => {
      list.value = "";
      say(parts, answer);
    });
  });
}
