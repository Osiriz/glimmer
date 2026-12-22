// CDP-based device test: query navigator.serial state and try to open/write.
// Usage: node cdp-serial-test.mjs <wsUrl>
"use strict";
const wsUrl = process.argv[2];
if (!wsUrl) {
  console.error("usage: node cdp-serial-test.mjs <webSocketDebuggerUrl>");
  process.exit(1);
}

const ws = new WebSocket(wsUrl);
let id = 0;
const pending = new Map();

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const msgId = ++id;
    pending.set(msgId, { resolve, reject });
    ws.send(JSON.stringify({ id: msgId, method, params }));
  });
}

ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data.toString());
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
  }
});

async function evaluate(expr) {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  return r.result.value;
}

ws.addEventListener("open", async () => {
  try {
    const hasSerial = await evaluate(`"serial" in navigator`);
    console.log("navigator.serial available:", hasSerial);

    const portInfos = await evaluate(`(async () => {
      const ports = await navigator.serial.getPorts();
      return ports.map(p => p.getInfo());
    })()`);
    console.log("granted ports:", JSON.stringify(portInfos));

    if (!portInfos || portInfos.length === 0) {
      console.log("No granted ports yet. Connect once in the app first.");
      process.exit(0);
    }

    const result = await evaluate(`(async () => {
      try {
        const ports = await navigator.serial.getPorts();
        const port = ports[0];
        await port.open({ baudRate: 115200, bufferSize: 1024 * 1024 });
        const info = port.getInfo();
        // Send SCREEN_ON command (cmd 109, all-zero coords)
        const writer = port.writable.getWriter();
        await writer.write(new Uint8Array([0,0,0,0,0,109]));
        writer.releaseLock();
        await new Promise(r => setTimeout(r, 200));
        await port.close();
        return { ok: true, info, wrote: true };
      } catch (e) {
        return { ok: false, error: String(e), name: e && e.name };
      }
    })()`);
    console.log("open/write result:", JSON.stringify(result, null, 2));
  } catch (e) {
    console.error("FAIL:", e.message);
  } finally {
    ws.close();
    process.exit(0);
  }
});