/**
 * The ports of the simulated displays (D50). A simulated port stands in for a granted Web Serial port: the
 * session code opens it, takes its streams, drains the writer and closes it like a real one, but every byte
 * written to it is dropped and nothing is ever read from it. The size of the panel it stands for comes from
 * the list in shared/display/simulatedDisplay.ts.
 */

import {
  SIMULATED_DISPLAYS,
  simulatedSerialNumber,
  type SimulatedDisplay,
} from "../shared/display/simulatedDisplay";

/**
 * Make the port of one simulated panel.
 * @param display the panel the port stands for
 * @returns a port that takes everything written to it and keeps nothing
 */
function createSimulatedPort(display: SimulatedDisplay): SerialPort {
  let opened = false;
  let writable: WritableStream<Uint8Array> | null = null;
  let readable: ReadableStream<Uint8Array> | null = null;
  const events = new EventTarget();
  // Closing the writer is how a drain is done (D26); an open port then hands out a new stream, like the real one.
  const newSink = (): WritableStream<Uint8Array> =>
    new WritableStream<Uint8Array>({
      close() {
        if (opened) writable = newSink();
      },
    });
  const port = {
    open: (): Promise<void> => {
      opened = true;
      writable = newSink();
      readable = new ReadableStream<Uint8Array>();
      return Promise.resolve();
    },
    close: (): Promise<void> => {
      opened = false;
      writable = null;
      readable = null;
      return Promise.resolve();
    },
    get writable() {
      return writable;
    },
    get readable() {
      return readable;
    },
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    getInfo: () => ({ usbVendorId: 0, usbProductId: 0, serialNumber: simulatedSerialNumber(display) }),
  };
  return port as unknown as SerialPort;
}

let ports: readonly SerialPort[] | null = null;

/**
 * The ports of all simulated panels, the same objects on every call.
 * @returns one port per entry of SIMULATED_DISPLAYS
 */
export function simulatedPorts(): readonly SerialPort[] {
  ports ??= SIMULATED_DISPLAYS.map(createSimulatedPort);
  return ports;
}
