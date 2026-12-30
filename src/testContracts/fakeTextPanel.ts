/**
 * One of the three HID displays that share one text protocol, for the tests, as strict as the protocol: it takes reports of
 * exactly its size, a command framed and escaped correctly with the header lines its display wants, and picture slices with
 * a correct header, and it refuses everything else — a command that is not one of its own, a wrong checksum, a wrong slice
 * header. Written from the tables of the sources, not from the driver, without importing its functions. Behind it are two
 * faces: the `HIDDevice` of the app and the USB device of the server (with the report IDs on the wire where the display
 * numbers its reports).
 */

import type { UsbDeviceLike } from "../shared/display/usb/usbBulkLink";
import type { HidDeviceLike, HidInputReportLike } from "../shared/display/usb/webHidLink";

/** The byte that starts and ends a frame. */
const START = 0x5a;
const ESCAPE = 0x5b;
/** The report IDs of the Cooler Master. */
const CM_COMMAND = 0x1e;
const CM_PICTURE = 0x1f;
const CM_ANSWER = 0x20;

/** Which display the fake is. */
export type FakeTextPanelKind = "thermaltake" | "coolerMaster" | "aigo";

/** How the panel behaves. */
export interface FakeTextPanelOptions {
  /** How many commands are not answered. */
  readonly deafFor?: number;
  /** From this command on (counting from 1), nothing is answered any more. */
  readonly deafFrom?: number;
  /** How late an answer comes, in milliseconds. */
  readonly delayMs?: number;
  /** The command that is answered with something other than `1 200`. */
  readonly refuse?: string;
  /** The answer's frame breaks the length field of its own framing (it is read anyway). */
  readonly liesAboutLength?: boolean;
  /** The answer's frame breaks the checksum of its own framing (it is read anyway). */
  readonly liesAboutChecksum?: boolean;
  /** The answer is no frame at all. */
  readonly answersGarbage?: boolean;
  /** The answer's body is no JSON. */
  readonly brokenBody?: boolean;
  /** The screen shows the pictures it is sent already: `conn` says so, and `realtimeDisplay` is refused. */
  readonly alreadyShowing?: boolean;
  /** The Cooler Master answers `1 200`, although its source went on without any answer. */
  readonly answersAnyway?: boolean;
}

/** A picture as it arrived. */
export interface FakeFrame {
  readonly jpeg: Uint8Array;
  /** The counter byte of its first slice. */
  readonly counter: number;
}

/** A command as it arrived, already checked. */
export interface FakeCommand {
  readonly name: string;
  readonly seq: number;
  readonly body: string | undefined;
}

/** What the panel received, with the (faked) moment of its arrival. */
export interface FakeEvent {
  readonly kind: "command" | "picture";
  readonly name: string;
  readonly at: number;
}

/** The rules of one display, independent of the driver's own tables. */
export interface FakeKind {
  readonly ids: { readonly vendorId: number; readonly productId: number };
  readonly productName: string;
  readonly reportBytes: number;
  readonly numbered: boolean;
  readonly dataOffset: number;
  readonly lengthFixed: readonly [number, number] | undefined;
  readonly lengthAddend: number;
  readonly counterFixed: number | undefined;
  readonly date: "none" | "seconds" | "milliseconds";
  readonly commands: readonly string[];
  readonly bodyCommands: readonly string[];
  readonly headersWithoutBody: boolean;
  readonly answers: boolean;
}

const KINDS: Readonly<Record<FakeTextPanelKind, FakeKind>> = {
  thermaltake: {
    ids: { vendorId: 0x264a, productId: 0x2347 },
    productName: "LCD Panel Kit",
    reportBytes: 1024,
    numbered: false,
    dataOffset: 24,
    lengthFixed: [0x03, 0xfd],
    lengthAddend: 0,
    counterFixed: undefined,
    date: "none",
    commands: ["POST conn 1", "POST realtimeDisplay 1", "POST brightness 1"],
    bodyCommands: ["POST realtimeDisplay 1", "POST brightness 1"],
    headersWithoutBody: true,
    answers: true,
  },
  coolerMaster: {
    ids: { vendorId: 0x2516, productId: 0x023a },
    productName: "Core LCD",
    reportBytes: 1023,
    numbered: true,
    dataOffset: 23,
    lengthFixed: undefined,
    lengthAddend: 20,
    counterFixed: undefined,
    date: "seconds",
    commands: ["POST realtimeDisplay 1"],
    bodyCommands: ["POST realtimeDisplay 1"],
    headersWithoutBody: false,
    answers: false,
  },
  aigo: {
    ids: { vendorId: 0x1d6b, productId: 0x0103 },
    productName: "Aigo USB Device",
    reportBytes: 1024,
    numbered: false,
    dataOffset: 24,
    lengthFixed: undefined,
    lengthAddend: 21,
    counterFixed: 0x34,
    date: "milliseconds",
    commands: ["POST power 1", "POST conn 1", "STATE all 1", "POST realtimeDisplay 1"],
    bodyCommands: ["POST power 1", "STATE all 1", "POST realtimeDisplay 1"],
    headersWithoutBody: false,
    answers: true,
  },
};

/**
 * The checksum of a frame, as the framing counts it: the length bytes and the text, modulo 256.
 * @param bytes the length bytes and the text
 * @returns the sum
 */
function sum8(bytes: readonly number[]): number {
  return bytes.reduce((sum, byte) => (sum + byte) & 0xff, 0);
}

/**
 * The reply of the panel, framed the same way as a command.
 * @param text the reply's text
 * @param options what the panel breaks about it
 * @returns the framed bytes
 */
function replyFrame(text: string, options: FakeTextPanelOptions): number[] {
  const bytes = [...new TextEncoder().encode(text)];
  const length = options.liesAboutLength ? bytes.length + 6 : bytes.length + 5;
  const inner = [length >> 8, length & 0xff, ...bytes, sum8([length >> 8, length & 0xff, ...bytes])];
  const escaped: number[] = [];
  for (const byte of inner) {
    if (byte === START) escaped.push(ESCAPE, 0x01);
    else if (byte === ESCAPE) escaped.push(ESCAPE, 0x02);
    else escaped.push(byte);
  }
  const framed = [START, ...escaped, START];
  if (options.liesAboutChecksum) framed[framed.length - 2] = (framed[framed.length - 2]! + 1) & 0xff;
  return framed;
}

/**
 * The status line and the ack of an answer.
 * @param seq the command's sequence number
 * @returns the answer's text
 */
const ANSWER_TEXT = (seq: number) => `1 200\r\nAckNumber=${seq + 1}\r\n\r\n`;

/**
 * A `conn` answer: the status line, the ack and the body that names the screen and its serial number.
 * @param seq the command's sequence number
 * @param alreadyShowing whether the screen shows the pictures already
 * @param broken whether the JSON body is broken
 * @returns the answer's text
 */
function connBody(seq: number, alreadyShowing: boolean, broken: boolean): string {
  const json = broken
    ? '{"sn":not-json'
    : `{"sn":"SECRET-SERIAL-0001","realtimeDisplay":${alreadyShowing ? 1 : 0}}`;
  return `${ANSWER_TEXT(seq)}${json}`;
}

/** The panel. */
export class FakeTextPanel {
  /** Every command that arrived, after its frame and its headers were checked. */
  readonly sent: FakeCommand[] = [];
  /** Every picture that arrived completely. */
  readonly frames: FakeFrame[] = [];
  /** What arrived, with the moment of its arrival: commands by name, pictures as "picture". */
  readonly events: FakeEvent[] = [];
  /** How many reports arrived at all. */
  reports = 0;
  /** The answers that were refused, for the test that counts them. */
  readonly refused: string[] = [];
  /** The rules of this display, for the tests that name them. */
  readonly kind: FakeKind;
  private options: FakeTextPanelOptions;
  private readonly hidListeners = new Set<(report: Uint8Array) => void>();
  private readonly usbListeners = new Set<(report: Uint8Array) => void>();
  private incoming: { bytes: number[]; count: number; index: number } | null = null;
  private seq = -1;
  private gone = false;

  /**
   * @param kind which display this is
   * @param options how it behaves
   */
  constructor(kind: FakeTextPanelKind, options: FakeTextPanelOptions = {}) {
    this.kind = KINDS[kind];
    this.options = options;
  }

  /**
   * Behave differently from now on.
   * @param options the new behaviour
   */
  behave(options: FakeTextPanelOptions): void {
    this.options = options;
  }

  /** Plug the display in again after it was gone. */
  plugIn(): void {
    this.gone = false;
  }

  /** @returns the report IDs that may be written, empty for an unnumbered display */
  get writeIds(): readonly number[] {
    return this.kind.numbered ? [CM_COMMAND, CM_PICTURE] : [];
  }

  /**
   * Send a report to the host: the payload to the HID face of the app, the bytes on the wire to the USB face of the
   * server (with the report ID in front where the display numbers its reports).
   * @param payload the report without its report ID
   */
  say(payload: Uint8Array): void {
    for (const listener of this.hidListeners) listener(payload);
    const wire = this.kind.numbered ? Uint8Array.from([CM_ANSWER, ...payload]) : payload;
    for (const listener of this.usbListeners) listener(wire);
  }

  /**
   * Take one report.
   * @param report the bytes, with the report ID in front where the display numbers its reports
   * @throws Error for anything that is not the protocol
   */
  receive(report: Uint8Array): void {
    if (this.gone) throw new Error("The device is gone.");
    const wireBytes = this.kind.reportBytes + (this.kind.numbered ? 1 : 0);
    if (report.length !== wireBytes) {
      throw new Error(`A report of ${report.length} bytes, expected ${wireBytes}.`);
    }
    this.reports++;
    if (this.kind.numbered) {
      const id = report[0]!;
      if (id === CM_PICTURE) {
        this.takePicture(report.subarray(1));
        return;
      }
      if (id === CM_COMMAND) {
        this.takeCommand(report.subarray(1));
        return;
      }
      throw new Error(`A report with the unknown ID ${id}.`);
    }
    if (report[0] === 0x5c) {
      this.takePicture(report);
      return;
    }
    this.takeCommand(report);
  }

  /**
   * Check a command report and answer it.
   * @param payload the report without its report ID
   */
  private takeCommand(payload: Uint8Array): void {
    const parsed = this.unframe(payload);
    const first = parsed.text.split("\r\n", 1)[0] ?? "";
    if (!this.kind.commands.includes(first)) {
      throw new Error(`The command "${first}" is not one of this display's.`);
    }
    const seq = Number(/^SeqNumber=(\d+)$/m.exec(parsed.text)?.[1]);
    if (!Number.isInteger(seq)) throw new Error("The command has no sequence number.");
    if (this.seq >= 0 && seq > this.seq && seq !== this.seq + 1) {
      throw new Error(`The sequence number ${seq} does not follow ${this.seq}.`);
    }
    this.seq = seq;
    const lines = parsed.text.split("\r\n");
    const empty = lines.findIndex((line) => line === "");
    const body = empty === -1 ? undefined : lines.slice(empty + 1).join("\r\n") || "";
    const headerLines = lines.slice(1, empty === -1 ? lines.length : empty);
    const hasBody = body !== undefined && body !== "";
    if (hasBody !== this.kind.bodyCommands.includes(first)) {
      throw new Error(`The command "${first}" ${hasBody ? "has" : "has no"} body, unlike its source.`);
    }
    const needsHeaders = hasBody || this.kind.headersWithoutBody;
    const contentType = headerLines.find((line) => line.startsWith("ContentType="));
    const contentLength = headerLines.find((line) => line.startsWith("ContentLength="));
    if (needsHeaders) {
      if (contentType !== "ContentType=json")
        throw new Error(`The ContentType line is wrong: ${JSON.stringify(contentType)}`);
      if (contentLength !== `ContentLength=${new TextEncoder().encode(hasBody ? body! : "").length}`) {
        throw new Error(`The ContentLength line is wrong: ${JSON.stringify(contentLength)}`);
      }
    } else if (contentType !== undefined || contentLength !== undefined) {
      throw new Error(`A bodyless command carries ${JSON.stringify([contentType, contentLength])}.`);
    }
    const date = headerLines.find((line) => line.startsWith("Date="));
    if (this.kind.date === "none" ? date !== undefined : date === undefined || !/^\d+$/.test(date.slice(5))) {
      throw new Error(`The Date line is wrong: ${JSON.stringify(date)}`);
    }
    const command = { name: first, seq, body: hasBody ? body : undefined };
    this.sent.push(command);
    this.events.push({ kind: "command", name: first, at: performance.now() });
    this.answer(command);
  }

  /**
   * Answer a command, as far as this display answers at all.
   * @param command what arrived
   */
  private answer(command: FakeCommand): void {
    const { deafFor = 0, deafFrom = Number.POSITIVE_INFINITY, delayMs, refuse } = this.options;
    // A screen that shows the pictures already refuses `realtimeDisplay` again; a refusal is answered even where the
    // display otherwise stays silent.
    const refused =
      refuse === command.name ||
      (this.options.alreadyShowing === true && command.name === "POST realtimeDisplay 1");
    if (refused) this.refused.push(command.name);
    else if (
      (!this.kind.answers && !this.options.answersAnyway) ||
      this.sent.length <= deafFor ||
      this.sent.length >= deafFrom
    ) {
      return;
    }
    const text = refused
      ? `1 500\r\nAckNumber=${command.seq + 1}\r\n\r\n`
      : command.name === "POST conn 1" && this.kind.date === "milliseconds"
        ? connBody(command.seq, this.options.alreadyShowing ?? false, this.options.brokenBody ?? false)
        : `${ANSWER_TEXT(command.seq)}${this.options.brokenBody ? "{broken" : ""}`;
    this.sayReply(text, delayMs);
  }

  /**
   * Send an answer as a report: the payload without its report ID to the HID face, the bytes on the wire to the USB face.
   * @param text the answer's text
   * @param delayMs how late
   */
  private sayReply(text: string, delayMs: number | undefined): void {
    let frame = replyFrame(text, this.options);
    if (this.options.answersGarbage) frame = [0x01, 0x02, 0x03];
    const payload = new Uint8Array(this.kind.reportBytes);
    payload.set(frame);
    if (delayMs === undefined) {
      this.say(payload);
      return;
    }
    setTimeout(() => this.say(payload), delayMs);
  }

  /**
   * Take the text out of a report, as the framing of the sources works, and check it strictly.
   * @param payload the report without its report ID
   * @returns the text
   */
  private unframe(payload: Uint8Array): { text: string } {
    const start = payload.indexOf(START);
    if (start === -1) throw new Error("The report holds no frame.");
    const end = payload.indexOf(START, start + 1);
    if (end === -1) throw new Error("The frame has no end.");
    const inner: number[] = [];
    for (let at = start + 1; at < end; at++) {
      const byte = payload[at]!;
      if (byte === ESCAPE) {
        const next = payload[++at];
        if (next === 0x01) {
          inner.push(START);
          continue;
        }
        if (next === 0x02) {
          inner.push(ESCAPE);
          continue;
        }
        throw new Error("A broken escape.");
      }
      inner.push(byte);
    }
    const length = (inner[0]! << 8) + inner[1]!;
    if (length !== inner.length + 2)
      throw new Error(`The length says ${length}, but the frame holds ${inner.length + 2}.`);
    if (inner[inner.length - 1] !== sum8(inner.slice(0, inner.length - 1)))
      throw new Error("The checksum is wrong.");
    const text = new TextDecoder().decode(Uint8Array.from(inner.slice(2, inner.length - 1)));
    if (new TextEncoder().encode(text).length + 5 !== length)
      throw new Error("The length does not fit the text.");
    return { text };
  }

  /**
   * Take one picture report.
   * @param payload the report without its report ID
   */
  private takePicture(payload: Uint8Array): void {
    if (payload[0] !== 0x5c) throw new Error("A picture does not start with 5C.");
    const [fixedHi, fixedLo] = this.kind.lengthFixed ?? [];
    if (fixedHi !== undefined) {
      // The Thermaltake writes the same two length bytes for every slice, also the half-full last one.
      if (payload[1] !== fixedHi || payload[2] !== fixedLo) {
        throw new Error(
          `The slice length is ${(payload[1]! << 8) + payload[2]!}, expected ${fixedHi * 256 + fixedLo!}.`,
        );
      }
    }
    const fieldLength = (payload[1]! << 8) + payload[2]!;
    const pieceLength = fixedHi === undefined ? fieldLength - this.kind.lengthAddend : 1000;
    if (pieceLength < 1 || pieceLength > 1000) throw new Error(`A slice of ${pieceLength} bytes.`);
    const counter = payload[3]!;
    if (counter > 59) throw new Error(`The picture counter is ${counter}, it counts 0 to 59.`);
    if (this.kind.counterFixed !== undefined && counter !== this.kind.counterFixed) {
      throw new Error(`The counter byte is ${counter}, expected ${this.kind.counterFixed}.`);
    }
    const count = (payload[4]! << 8) + payload[5]!;
    const index = (payload[6]! << 8) + payload[7]!;
    if (payload[8] !== 1) throw new Error("The picture format byte is not 1.");
    if (payload.subarray(9, this.kind.dataOffset).some((byte) => byte !== 0)) {
      throw new Error("The picture header is not zero-padded.");
    }
    const piece = payload.subarray(this.kind.dataOffset, this.kind.dataOffset + pieceLength);
    // Where the length names the piece, the rest of the report is zero padding.
    if (
      fixedHi === undefined &&
      payload.subarray(this.kind.dataOffset + pieceLength).some((byte) => byte !== 0)
    ) {
      throw new Error("The last slice is not zero-padded.");
    }
    if (this.incoming) {
      if (this.incoming.count !== count || this.incoming.index !== index - 1) {
        throw new Error("The slices do not follow each other.");
      }
    } else if (index !== 0) {
      throw new Error("The first slice is not numbered 0.");
    } else {
      this.incoming = { bytes: [], count, index };
    }
    this.incoming.bytes.push(...piece);
    this.incoming.index = index;
    if (index + 1 < count) return;
    let jpeg = Uint8Array.from(this.incoming.bytes);
    // A half-full last slice is zero-padded; the picture itself ends with its end marker.
    let end = jpeg.length - 1;
    while (end > 1 && !(jpeg[end - 1] === 0xff && jpeg[end] === 0xd9)) end--;
    jpeg = jpeg.subarray(0, end + 1);
    this.frames.push({ jpeg, counter });
    this.events.push({ kind: "picture", name: "picture", at: performance.now() });
    this.incoming = null;
  }

  /**
   * The panel as the app sees it, with the collections Windows would list.
   * @param collections which top-level collections to name (default: the one that can be written to)
   * @returns a `HIDDevice`
   */
  hid(
    collections?: readonly {
      readonly outputReports?: readonly { readonly reportId: number }[];
      readonly children?: readonly {
        readonly outputReports: readonly { readonly reportId: number }[];
      }[];
    }[],
  ): HidDeviceLike & {
    readonly collections: readonly {
      readonly outputReports?: readonly { readonly reportId: number }[];
      readonly children?: readonly {
        readonly outputReports: readonly { readonly reportId: number }[];
      }[];
    }[];
  } {
    const wrapped = new Map<(event: HidInputReportLike) => void, (report: Uint8Array) => void>();
    const reported: readonly {
      readonly outputReports?: readonly { readonly reportId: number }[];
      readonly children?: readonly { readonly outputReports: readonly { readonly reportId: number }[] }[];
    }[] =
      collections ??
      (this.kind.numbered
        ? [{ outputReports: [{ reportId: 0x02 }, { reportId: CM_COMMAND }, { reportId: CM_PICTURE }] }]
        : [{ outputReports: [{ reportId: 0 }] }]);
    const device = {
      opened: false,
      vendorId: this.kind.ids.vendorId,
      productId: this.kind.ids.productId,
      productName: this.kind.productName,
      collections: reported,
      open: async () => {
        if (this.gone) throw new Error("The device is gone.");
        device.opened = true;
      },
      close: async () => {
        device.opened = false;
      },
      sendReport: async (reportId: number, data: Uint8Array) => {
        if (!device.opened) throw new Error("The device is not open.");
        if (this.kind.numbered) {
          if (![CM_COMMAND, CM_PICTURE].includes(reportId))
            throw new Error(`The report ID ${reportId} is not ours.`);
          this.receive(Uint8Array.from([reportId, ...data]));
          return;
        }
        if (reportId !== 0) throw new Error(`The report ID ${reportId} is not ours.`);
        this.receive(data);
      },
      addEventListener: (_type: "inputreport", listener: (event: HidInputReportLike) => void) => {
        const forward = (report: Uint8Array) => listener({ data: new DataView(report.slice().buffer) });
        wrapped.set(listener, forward);
        this.hidListeners.add(forward);
      },
      removeEventListener: (_type: "inputreport", listener: (event: HidInputReportLike) => void) => {
        this.hidListeners.delete(wrapped.get(listener)!);
      },
    };
    return device;
  }

  /**
   * The panel as the server sees it: a HID interface with the reported endpoints, and a vendor interface.
   * @returns a USB device
   */
  usb(): UsbDeviceLike {
    const packets: Uint8Array[] = [];
    const reads: { resolve: (data: { data: DataView }) => void; reject: (error: Error) => void }[] = [];
    const serve = () => {
      while (reads.length > 0 && packets.length > 0) {
        const packet = packets.shift()!;
        reads.shift()!.resolve({ data: new DataView(packet.slice().buffer) });
      }
    };
    const listener = (report: Uint8Array) => {
      for (let i = 0; i < report.length; i += this.kind.reportBytes + 1) {
        packets.push(report.subarray(i, Math.min(i + this.kind.reportBytes + 1, report.length)));
      }
      serve();
    };
    let opened = false;
    return {
      get opened() {
        return opened;
      },
      vendorId: this.kind.ids.vendorId,
      productId: this.kind.ids.productId,
      productName: this.kind.productName,
      serialNumber: "FAKE",
      configuration: {
        interfaces: [
          {
            interfaceNumber: 0,
            alternate: {
              interfaceClass: 3,
              endpoints: [
                { endpointNumber: 1, direction: "out", packetSize: this.kind.reportBytes },
                { endpointNumber: 2, direction: "in", packetSize: this.kind.reportBytes },
              ],
            },
          },
          { interfaceNumber: 1, alternate: { interfaceClass: 255, endpoints: [] } },
        ],
      },
      open: async () => {
        if (this.gone) throw new Error("The device is gone.");
        opened = true;
        this.usbListeners.add(listener);
      },
      close: async () => {
        opened = false;
        this.usbListeners.delete(listener);
        for (const read of reads.splice(0)) read.reject(new Error("closed"));
      },
      selectConfiguration: async () => undefined,
      claimInterface: async () => undefined,
      clearHalt: async () => undefined,
      transferOut: async (_endpoint: number, data: Uint8Array) => {
        if (!opened) throw new Error("The device is not open.");
        this.receive(data);
        return { status: "ok", bytesWritten: data.length };
      },
      transferIn: () =>
        new Promise<{ data: DataView }>((resolve, reject) => {
          reads.push({ resolve, reject });
          serve();
        }),
    };
  }
}
